/**
 * ARBITRATION infantry maps. Builds each of the four new maps with real Rapier physics, the real Kit and a real NavGraph (no
 * browser, no World), builds the five older maps the same way without a graph, and checks every PVP layout against the
 * geometry it stands on: bounds, floors, spacing, facing, objectives, pickups, pads and who can see whom from a spawn.
 *
 * `PVP_MAP_DUMP=<map> npx vitest run <this file> --silent=false` prints that map's nav graph as text, one picture a floor.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CG } from '../../../core/contracts';
import { Physics } from '../../../physics/Physics';
import { Kit } from '../../kit/kit';
import { NavGraph } from '../../nav';
import { ABATTOIR_ATMOSPHERE, ABATTOIR_BOUNDS, ABATTOIR_HUB, ABATTOIR_LEVELS, ABATTOIR_LIGHT_BOUNDS, ABATTOIR_LIGHT_CELL, ABATTOIR_STAGES, authorAbattoir } from '../abattoir';
import { BANK_BOUNDS, BANK_STAGES, authorBank } from '../bank';
import { authorMap, MAP_STAGES, type MapStage } from '../crucible';
import { authorKillHouse, KILLHOUSE_EXTENT, KILLHOUSE_STAGES } from '../killhouse';
import { authorOffice, OFFICE_BOUNDS, OFFICE_STAGES } from '../office';
import {
  PVP_INFANTRY_LAYOUTS, PVP_NEVER_A_PICKUP, PVP_PICKUP_RESPAWN, PVP_TIER_WEAPONS, type PvpMapLayout, type PvpSpawn, pvpLayoutFor,
} from '../pvpLayouts';
import { authorRooftop, ROOFTOP_BOUNDS, ROOFTOP_STAGES } from '../rooftop';
import { authorSandglass, SANDGLASS_ATMOSPHERE, SANDGLASS_BOUNDS, SANDGLASS_HUB, SANDGLASS_LEVELS, SANDGLASS_LIGHT_BOUNDS, SANDGLASS_LIGHT_CELL, SANDGLASS_STAGES } from '../sandglass';
import { DOOR_GAP, LV as SANDGLASS_LV, THIN_WALLS } from '../sandglass/plan';
import {
  authorSkylinePvp, SKYLINE_PVP_ATMOSPHERE, SKYLINE_PVP_BOUNDS, SKYLINE_PVP_HUB, SKYLINE_PVP_KILL_Y, SKYLINE_PVP_LEVELS,
  SKYLINE_PVP_LIGHT_BOUNDS, SKYLINE_PVP_LIGHT_CELL, SKYLINE_PVP_PADS, SKYLINE_PVP_STAGES,
} from '../skyline_pvp';
import { MapSpec } from '../spec';
import {
  authorSpindle, SPINDLE_ATMOSPHERE, SPINDLE_BOUNDS, SPINDLE_HUB, SPINDLE_KILL_Y, SPINDLE_LEVELS, SPINDLE_LIGHT_BOUNDS,
  SPINDLE_LIGHT_CELL, SPINDLE_PADS, SPINDLE_STAGES,
} from '../spindle';
import { LV as SPINDLE_LV, RUN_WALLS } from '../spindle/plan';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const EYE = 1.62;

interface Bounds { readonly x0: number; readonly y0: number; readonly z0: number; readonly x1: number; readonly y1: number; readonly z1: number }

interface Built {
  physics: Physics;
  kit: Kit;
  spec: MapSpec;
  /** Null for the older maps: their graphs are checked by their own tests. */
  nav: NavGraph | null;
}

interface MapUnderTest {
  id: string;
  title: string;
  stages: readonly MapStage[];
  author(k: Kit, s: MapSpec): void;
  bounds: Bounds;
  /** New maps only. */
  made?: { hub: THREE.Vector3; levels: readonly number[]; lightBounds: Bounds; lightCell: number; atmosphere: 'night' | 'dawn' | 'overcast' };
  /** May a spawn of one team see a spawn of the other? 'none' on all nine today; 'measured' only prints the count. */
  spawnSight: 'none' | 'measured';
}

const E = KILLHOUSE_EXTENT;
const MAPS: readonly MapUnderTest[] = [
  {
    id: 'sandglass', title: 'Docket 2', stages: SANDGLASS_STAGES, author: authorSandglass, bounds: SANDGLASS_BOUNDS, spawnSight: 'none',
    made: { hub: SANDGLASS_HUB, levels: SANDGLASS_LEVELS, lightBounds: SANDGLASS_LIGHT_BOUNDS, lightCell: SANDGLASS_LIGHT_CELL, atmosphere: SANDGLASS_ATMOSPHERE },
  },
  {
    id: 'abattoir', title: 'The Abattoir', stages: ABATTOIR_STAGES, author: authorAbattoir, bounds: ABATTOIR_BOUNDS, spawnSight: 'none',
    made: { hub: ABATTOIR_HUB, levels: ABATTOIR_LEVELS, lightBounds: ABATTOIR_LIGHT_BOUNDS, lightCell: ABATTOIR_LIGHT_CELL, atmosphere: ABATTOIR_ATMOSPHERE },
  },
  {
    id: 'spindle', title: 'The Spindle', stages: SPINDLE_STAGES, author: authorSpindle, bounds: SPINDLE_BOUNDS, spawnSight: 'none',
    made: { hub: SPINDLE_HUB, levels: SPINDLE_LEVELS, lightBounds: SPINDLE_LIGHT_BOUNDS, lightCell: SPINDLE_LIGHT_CELL, atmosphere: SPINDLE_ATMOSPHERE },
  },
  {
    id: 'skyline_pvp', title: 'Tithe Towers', stages: SKYLINE_PVP_STAGES, author: authorSkylinePvp, bounds: SKYLINE_PVP_BOUNDS, spawnSight: 'none',
    made: { hub: SKYLINE_PVP_HUB, levels: SKYLINE_PVP_LEVELS, lightBounds: SKYLINE_PVP_LIGHT_BOUNDS, lightCell: SKYLINE_PVP_LIGHT_CELL, atmosphere: SKYLINE_PVP_ATMOSPHERE },
  },
  // The five older maps, with the bounds maps.ts gives them.
  { id: 'killhouse', title: 'Kill House', stages: KILLHOUSE_STAGES, author: authorKillHouse, bounds: { x0: -E, y0: -4, z0: -E, x1: E, y1: 40, z1: E }, spawnSight: 'none' },
  { id: 'office', title: 'The Office', stages: OFFICE_STAGES, author: authorOffice, bounds: { x0: OFFICE_BOUNDS.x0, y0: -4, z0: OFFICE_BOUNDS.z0, x1: OFFICE_BOUNDS.x1, y1: 40, z1: OFFICE_BOUNDS.z1 }, spawnSight: 'none' },
  { id: 'bank', title: 'The Bank', stages: BANK_STAGES, author: authorBank, bounds: BANK_BOUNDS, spawnSight: 'none' },
  { id: 'rooftop', title: 'Rooftop Skyline', stages: ROOFTOP_STAGES, author: authorRooftop, bounds: ROOFTOP_BOUNDS, spawnSight: 'none' },
  { id: 'crucible', title: 'The Crucible', stages: MAP_STAGES, author: authorMap, bounds: { x0: -172, y0: -18, z0: -172, x1: 172, y1: 110, z1: 172 }, spawnSight: 'none' },
];

const built = new Map<string, Built>();

async function build(m: MapUnderTest): Promise<Built> {
  const physics = await Physics.create();
  const kit = new Kit(physics);
  const spec = new MapSpec();
  for (const stage of m.stages) stage.run(kit, spec);
  m.author(kit, spec);
  physics.flushQueries();
  let nav: NavGraph | null = null;
  if (m.made) {
    nav = new NavGraph(physics);
    const b = m.bounds;
    await nav.build(new THREE.Box3(V(b.x0, b.y0, b.z0), V(b.x1, b.y1, b.z1)), spec.jumpLinks, m.made.hub, async () => {}, { mutual: true, levels: [...m.made.levels] });
    dump(m, nav);
  }
  return { physics, kit, spec, nav };
}

function dump(m: MapUnderTest, nav: NavGraph): void {
  if (process.env.PVP_MAP_DUMP !== m.id || !m.made) return;
  const b = m.bounds;
  for (const y of m.made.levels) {
    const rows: string[] = [];
    for (let z = Math.floor(b.z0) + 0.5; z < b.z1; z += 2) {
      let line = '';
      for (let x = Math.floor(b.x0) + 0.5; x < b.x1; x += 1) {
        const out = V(0, 0, 0);
        const hit = nav.nearest(V(x, y + 0.1, z), 1.2, out) && Math.abs(out.y - y) < 0.9 && Math.hypot(out.x - x, out.z - z) < 0.8;
        line += hit ? (Math.abs(out.y - y) < 0.06 ? '#' : '/') : '.';
      }
      rows.push(line);
    }
    console.info(`\n${m.id} y=${y}\n${rows.join('\n')}`);
  }
}

beforeAll(async () => {
  for (const m of MAPS) built.set(m.id, await build(m));
}, 240_000);

const inside = (b: Bounds, x: number, y: number, z: number): boolean => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1;

/** Is there a floor under (x, y, z) within 15 cm, with room to stand? Returns what is wrong, or null. */
function standable(b: Built, x: number, y: number, z: number): string | null {
  const hit = b.physics.raycast(V(x, y + 1.2, z), V(0, -1, 0), 1.7, CG.World);
  if (!hit) return 'no floor';
  if (Math.abs(hit.point.y - y) > 0.15) return `floor at ${hit.point.y.toFixed(2)}, not ${y}`;
  const body = new b.physics.R.Capsule(0.35, 0.4);
  const groups = ((0xffff << 16) | CG.World) >>> 0;
  if (b.physics.world.intersectionWithShape({ x, y: y + 1.1, z }, { x: 0, y: 0, z: 0, w: 1 }, body, undefined, groups)) return 'no room to stand';
  return null;
}

/** On the graph, so it has a walked, dropped, jumped or padded route to the hub and back. */
function onNav(b: Built, x: number, y: number, z: number, r = 1.5): boolean {
  if (!b.nav) return true;
  const out = V(0, 0, 0);
  return b.nav.nearest(V(x, y + 0.1, z), 3, out) && Math.hypot(out.x - x, out.z - z) < r && Math.abs(out.y - y) < 0.6;
}

const sees = (b: Built, p: PvpSpawn, q: PvpSpawn): boolean => {
  const from = V(p.x, p.y + EYE, p.z), to = V(q.x, q.y + EYE, q.z);
  const dist = from.distanceTo(to);
  return !b.physics.raycast(from, to.sub(from).normalize(), dist, CG.World);
};

interface Named { what: string; x: number; y: number; z: number }

/** Everything in a layout that must be a floor inside the bounds. A pad's target is where it lands, half a meter up. */
function points(l: PvpMapLayout): Named[] {
  return [
    ...l.spawnsA.map((s, i) => ({ what: `spawnsA[${i}]`, ...s })),
    ...l.spawnsB.map((s, i) => ({ what: `spawnsB[${i}]`, ...s })),
    ...l.spawnsFfa.map((s, i) => ({ what: `spawnsFfa[${i}]`, ...s })),
    ...(l.flagSpawns ?? []).map(f => ({ what: `flag ${f.team}`, ...f })),
    ...(l.bombSites ?? []).map(s => ({ what: `bombsite ${s.id}`, ...s })),
    ...l.weaponPickups.map((p, i) => ({ what: `weaponPickups[${i}] ${p.weapon}`, ...p })),
    ...l.capsules.map((c, i) => ({ what: `capsules[${i}] ${c.kind}`, ...c })),
    ...(l.jumpPads ?? []).flatMap(p => [
      { what: `pad ${p.id} from`, x: p.from[0], y: p.from[1], z: p.from[2] },
      { what: `pad ${p.id} to`, x: p.to[0], y: p.to[1] - 0.5, z: p.to[2] },
    ]),
    ...(l.orbitalDropZones ?? []).map((d, i) => ({ what: `orbitalDropZones[${i}]`, ...d })),
  ];
}

describe('The four new maps build', () => {
  for (const m of MAPS.filter(q => q.made)) {
    const made = m.made!;
    it(`${m.title} (\`${m.id}\`) has real geometry, a connected graph and fits the engine`, () => {
      const b = built.get(m.id)!;
      const stats = { triangles: b.kit.geo.triangles(), colliders: b.kit.colliders, lights: b.kit.lights.length, navNodes: b.nav!.nodeCount };
      console.info(m.id, JSON.stringify(stats));
      expect(stats.colliders).toBeGreaterThan(100);
      expect(stats.colliders).toBeLessThan(900);
      expect(stats.triangles).toBeGreaterThan(25_000);
      expect(stats.triangles).toBeLessThan(300_000);
      expect(stats.lights).toBeGreaterThanOrEqual(16);
      expect(stats.lights).toBeLessThan(150);
      expect(stats.navNodes).toBeGreaterThan(2500);

      // LightVolume MAX_DIMS = [200, 48, 200]; NavGraph samples y in -19..118.
      const lb = made.lightBounds;
      expect(Math.ceil((lb.x1 - lb.x0) / made.lightCell)).toBeLessThanOrEqual(200);
      expect(Math.ceil((lb.y1 - lb.y0) / made.lightCell)).toBeLessThanOrEqual(48);
      expect(Math.ceil((lb.z1 - lb.z0) / made.lightCell)).toBeLessThanOrEqual(200);
      for (const y of made.levels) {
        expect(y).toBeGreaterThan(-19);
        expect(y).toBeLessThan(118);
        expect(y).toBeGreaterThan(m.bounds.y0);
      }
      expect(Math.max(Math.abs(m.bounds.x0), m.bounds.x1, Math.abs(m.bounds.z0), m.bounds.z1)).toBeLessThanOrEqual(180);

      expect(b.spec.reactor).toBeNull();
      expect(b.spec.plan).not.toBeNull();
      expect(b.spec.zones.length).toBeGreaterThanOrEqual(6);
      expect(b.spec.playerSpawns.length).toBeGreaterThanOrEqual(2);
      expect(b.spec.pickupSpots.length).toBeGreaterThanOrEqual(8);
      expect(Object.keys(b.spec.views).length).toBeGreaterThanOrEqual(10);
      expect(inside(m.bounds, made.hub.x, made.hub.y, made.hub.z)).toBe(true);
      expect(onNav(b, made.hub.x, made.hub.y, made.hub.z)).toBe(true);
      for (const s of b.spec.playerSpawns) expect(onNav(b, s.position.x, s.position.y - 0.1, s.position.z), `player spawn ${s.position.toArray()}`).toBe(true);
      for (const p of b.spec.pickupSpots) expect(onNav(b, p.x, p.y, p.z), `pickup ${p.toArray()}`).toBe(true);
      for (const s of b.spec.spawns ?? []) {
        expect(inside(m.bounds, s.position.x, s.position.y, s.position.z), `spawn ${s.position.toArray()}`).toBe(true);
        if (s.kind === 'ground') expect(onNav(b, s.position.x, s.position.y - 0.1, s.position.z), `ground spawn ${s.position.toArray()}`).toBe(true);
      }
      // Every floor the map lists is walked on.
      for (const y of made.levels) {
        let found = false;
        const out = V(0, 0, 0);
        for (let x = m.bounds.x0 + 2; x < m.bounds.x1 && !found; x += 3) {
          for (let z = m.bounds.z0 + 2; z < m.bounds.z1 && !found; z += 3) found = b.nav!.nearest(V(x, y + 0.1, z), 2, out) && Math.abs(out.y - y) < 0.06;
        }
        expect(found, `no walkable floor at y = ${y}`).toBe(true);
      }
    });
  }

  it('Docket 2 is a dawn map of three lanes, with a 2 m gap in the mid doors and 0.4 m armour to shoot through', () => {
    const b = built.get('sandglass')!;
    expect(SANDGLASS_ATMOSPHERE).toBe('dawn');
    expect(SANDGLASS_BOUNDS.x1 - SANDGLASS_BOUNDS.x0).toBe(112);
    expect(SANDGLASS_BOUNDS.z1 - SANDGLASS_BOUNDS.z0).toBe(92);
    // The gap: a ray along the door line from the middle meets a leaf a metre either side.
    for (const s of [1, -1]) {
      const hit = b.physics.raycast(V(0, SANDGLASS_LV.low + 1, -2), V(s, 0, 0), 8, CG.World);
      expect(hit).not.toBeNull();
      expect(Math.abs(hit!.point.x)).toBeGreaterThan(DOOR_GAP / 2 - 0.1);
      expect(Math.abs(hit!.point.x)).toBeLessThan(DOOR_GAP / 2 + 0.1);
    }
    // And someone at the top of mid sees through it to the far side of the doors.
    expect(b.physics.raycast(V(0, EYE, 26), V(0, -0.062, -1).normalize(), 36, CG.World)).toBeNull();
    expect(THIN_WALLS.filter(w => w.look === 'armour').every(w => w.thick === 0.4)).toBe(true);
    // The three lanes each reach both courts on the graph: Long, Mid and the Tunnels.
    for (const [x, y, z] of [[46, 0, 0], [0, SANDGLASS_LV.low, -8], [-45, 0, 6], [36, SANDGLASS_LV.high, -33], [-38, 0, -20], [37, SANDGLASS_LV.low, 22], [-26, SANDGLASS_LV.low, 8], [11, 0, 4]] as const) {
      expect(onNav(b, x, y, z), `lane point ${x},${y},${z}`).toBe(true);
    }
    // No vehicles: the map declares no roads.
    expect(b.spec.roads.length).toBe(0);
  });

  it('The Abattoir is roofed, mirrored north to south, and no door of a spawn room looks at the other', () => {
    const b = built.get('abattoir')!;
    expect(ABATTOIR_BOUNDS.x1 - ABATTOIR_BOUNDS.x0).toBe(76);
    expect(ABATTOIR_BOUNDS.z1 - ABATTOIR_BOUNDS.z0).toBe(64);
    // A roof over every part of it.
    for (const [x, z] of [[0, 0], [0, 25], [0, -25], [-22, 0], [25, 0], [-32, 20], [10, -17]] as const) {
      expect(b.physics.raycast(V(x, 1.5, z), V(0, 1, 0), 12, CG.World), `open sky at ${x},${z}`).not.toBeNull();
    }
    // Mirror: what stands at (x, z) stands at (x, -z).
    let differ = 0;
    for (let x = -35.5; x < 36; x += 1) {
      for (let z = 0.5; z < 30; z += 1) {
        const n = standable(b, x, 0, -z) === null, s = standable(b, x, 0, z) === null;
        if (n !== s) differ++;
      }
    }
    expect(differ).toBe(0);
    // The bridge, both stairs, both flanks and the trench are all on the graph.
    for (const [x, y, z] of [[0, 4.2, 0], [-12, 2.1, 6.6], [-12, 2.1, -6.6], [-22.5, 0, 0], [19, 0, 0], [25, -1.6, 8], [25, -1.6, -8], [-32.5, 0, 19], [30, 0, 0]] as const) {
      expect(onNav(b, x, y, z, 2), `abattoir point ${x},${y},${z}`).toBe(true);
    }
    expect(b.spec.breakables.filter(q => q.kind === 'pane').length).toBeGreaterThanOrEqual(8);
  });

  it('The Spindle stacks three decks and the rafters, with unbroken run walls of 14 to 22 m and twelve pads', () => {
    const b = built.get('spindle')!;
    expect(SPINDLE_LEVELS).toEqual([0, 12, 24, 34]);
    expect(SPINDLE_BOUNDS.x1 - SPINDLE_BOUNDS.x0).toBe(96);
    expect(b.spec.killY).toBe(SPINDLE_KILL_Y);
    expect(SPINDLE_LV.rafters - -10).toBeGreaterThanOrEqual(44);
    for (const w of RUN_WALLS) {
      const run = Math.max(w.r1 - w.r0, w.t1 - w.t0);
      expect(run, w.id).toBeGreaterThanOrEqual(14);
      expect(run, w.id).toBeLessThanOrEqual(22);
    }
    expect(SPINDLE_PADS.length).toBe(12);
    expect(b.spec.pads.length).toBe(SPINDLE_PADS.length);
    // The pit is open and fatal: nothing to land on between the deck and the kill plane.
    expect(b.physics.raycast(V(7, 2, 7), V(0, -1, 0), 2 - SPINDLE_KILL_Y, CG.World)).toBeNull();
    // The drop platform is seen from each deck: lower, mid, upper and the rafters. From below it is its own edge that is seen.
    const target = V(0, 12 + 1, 5.6);
    for (const [x, y, z] of [[0, 0, 36], [0, 12, 36], [0, 24, 19], [14.7, 34, 6]] as const) {
      const from = V(x, y + EYE, z), dist = from.distanceTo(target);
      const hit = b.physics.raycast(from, target.clone().sub(from).normalize(), dist, CG.World);
      const onPlatform = !!hit && Math.hypot(hit.point.x, hit.point.z) < 9.4 && hit.point.y > 11.2 && hit.point.y < 12.2;
      expect(!hit || onPlatform, `platform hidden from ${x},${y},${z}`).toBe(true);
    }
  });

  it('Tithe Towers is two towers a half turn apart over a fatal drop, crossed by a bridge and two faces', () => {
    const b = built.get('skyline_pvp')!;
    expect(SKYLINE_PVP_BOUNDS.x1 - SKYLINE_PVP_BOUNDS.x0).toBe(120);
    expect(SKYLINE_PVP_BOUNDS.z1 - SKYLINE_PVP_BOUNDS.z0).toBe(84);
    expect(SKYLINE_PVP_BOUNDS.y0).toBe(-24);
    expect(Math.max(...SKYLINE_PVP_LEVELS)).toBe(24);
    expect(b.spec.killY).toBe(SKYLINE_PVP_KILL_Y);
    expect(SKYLINE_PVP_KILL_Y).toBeGreaterThan(SKYLINE_PVP_BOUNDS.y0);
    expect(b.spec.pads.length).toBe(SKYLINE_PVP_PADS.length);
    // The half turn: what stands at (x, z) stands at (-x, -z), on every floor.
    let differ = 0;
    for (const y of SKYLINE_PVP_LEVELS) {
      for (let x = -55.5; x < 56; x += 1.5) for (let z = -40.5; z < 0; z += 1.5) if ((standable(b, x, y, z) === null) !== (standable(b, -x, y, -z) === null)) differ++;
    }
    expect(differ).toBe(0);
    // The gap is a gap: nothing under the middle of it but the bridge.
    for (const x of [-30, -15, 15, 30]) expect(b.physics.raycast(V(x, 2, 0), V(0, -1, 0), 2 - SKYLINE_PVP_KILL_Y, CG.World)).toBeNull();
    // The passage, its roof, both gondolas, both helipads and both nests.
    for (const [x, y, z] of [[2.5, 0, -3], [0, 4.4, 0], [-48.9, 0, 0], [48.9, 0, 0], [-34, 12, -30], [34, 12, 30], [38, 24, -32.5], [-38, 24, 32.5]] as const) {
      expect(onNav(b, x, y, z, 2), `towers point ${x},${y},${z}`).toBe(true);
    }
    // Each annex face is one collider from end to end at running height.
    for (const s of [1, -1]) {
      for (let z = -12; z <= 12; z += 1) {
        const hit = b.physics.raycast(V(s * -47, 1.2, z), V(-s, 0, 0), 6, CG.World);
        expect(hit, `no face at z = ${z}`).not.toBeNull();
        expect(Math.abs(hit!.point.x)).toBeCloseTo(50.4, 1);
      }
    }
  });
});

describe('PVP layouts', () => {
  it('cover the four new maps and the five older ones, and nothing else', () => {
    expect(Object.keys(PVP_INFANTRY_LAYOUTS).sort()).toEqual(['abattoir', 'bank', 'crucible', 'killhouse', 'office', 'rooftop', 'sandglass', 'skyline_pvp', 'spindle']);
    expect(MAPS.map(m => m.id).sort()).toEqual(Object.keys(PVP_INFANTRY_LAYOUTS).sort());
    expect(pvpLayoutFor('spindle')).toBe(PVP_INFANTRY_LAYOUTS.spindle);
    expect(pvpLayoutFor('faultline')).toBeNull();
  });

  for (const m of MAPS) {
    describe(`${m.title} (\`${m.id}\`)`, () => {
      const l = PVP_INFANTRY_LAYOUTS[m.id]!;

      it('is an infantry layout with enough spawns, spaced and facing somewhere', () => {
        const b = built.get(m.id)!;
        expect(l.mapId).toBe(m.id);
        expect(['tactical', 'parkour']).toContain(l.archetype);
        expect(l.vehiclesEnabled).toBe(false);
        expect(l.recommendedModes.length).toBeGreaterThanOrEqual(3);
        expect(new Set(l.recommendedModes).size).toBe(l.recommendedModes.length);
        expect(l.recommendedModes).not.toContain('conquest');
        expect(l.maxPlayers).toBeGreaterThanOrEqual(8);
        expect(l.maxPlayers).toBeLessThanOrEqual(32);
        expect(l.spawnsA.length).toBeGreaterThanOrEqual(8);
        expect(l.spawnsB.length).toBeGreaterThanOrEqual(8);
        expect(l.spawnsA.length).toBe(l.spawnsB.length);
        expect(l.spawnsFfa.length).toBeGreaterThanOrEqual(12);
        // A team can field half the lobby without two players in one spot.
        expect(l.spawnsA.length).toBeGreaterThanOrEqual(Math.min(10, l.maxPlayers / 2));

        for (const [name, list] of [['spawnsA', l.spawnsA], ['spawnsB', l.spawnsB], ['spawnsFfa', l.spawnsFfa]] as const) {
          for (let i = 0; i < list.length; i++) {
            const s = list[i]!;
            expect(Number.isFinite(s.yaw), `${name}[${i}] yaw`).toBe(true);
            expect(Math.abs(s.yaw), `${name}[${i}] yaw`).toBeLessThanOrEqual(Math.PI * 2);
            // Facing: nobody spawns with their nose on a wall.
            const dir = V(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
            const wall = b.physics.raycast(V(s.x, s.y + EYE, s.z), dir, 1.4, CG.World);
            expect(wall, `${name}[${i}] at ${s.x},${s.y},${s.z} faces a wall ${wall ? wall.distance.toFixed(2) : ''} m away`).toBeNull();
            for (let j = i + 1; j < list.length; j++) {
              const t = list[j]!;
              expect(Math.hypot(s.x - t.x, s.y - t.y, s.z - t.z), `${name}[${i}] and [${j}]`).toBeGreaterThanOrEqual(4);
            }
          }
        }
        // The teams start apart.
        let nearest = Infinity;
        for (const a of l.spawnsA) for (const q of l.spawnsB) nearest = Math.min(nearest, Math.hypot(a.x - q.x, a.y - q.y, a.z - q.z));
        expect(nearest).toBeGreaterThan(30);
      });

      it('puts every spawn, objective, pickup, capsule, pad and drop zone on a floor inside the bounds', () => {
        const b = built.get(m.id)!;
        const wrong: string[] = [];
        for (const p of points(l)) {
          if (!inside(m.bounds, p.x, p.y, p.z)) { wrong.push(`${p.what} at ${p.x},${p.y},${p.z}: outside the bounds`); continue; }
          const why = standable(b, p.x, p.y, p.z);
          if (why) wrong.push(`${p.what} at ${p.x},${p.y},${p.z}: ${why}`);
          else if (!onNav(b, p.x, p.y, p.z)) wrong.push(`${p.what} at ${p.x},${p.y},${p.z}: off the graph`);
        }
        expect(wrong).toEqual([]);
      });

      it('has valid objectives', () => {
        const b = built.get(m.id)!;
        expect(l.controlPoints).toBeDefined();
        const cps = l.controlPoints!;
        expect(cps.map(c => c.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
        for (let i = 0; i < cps.length; i++) {
          const c = cps[i]!;
          expect(c.name.length).toBeGreaterThan(2);
          expect(c.radius).toBeGreaterThanOrEqual(3);
          expect(inside(m.bounds, c.x, c.y, c.z), `control point ${c.id}`).toBe(true);
          // A zone is a place to stand: its middle, or (round a column) a ring inside it.
          const spots = [[0, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map(n => [Math.cos(n * Math.PI / 4) * c.radius * 0.6, Math.sin(n * Math.PI / 4) * c.radius * 0.6])];
          const good = spots.filter(([dx, dz]) => standable(b, c.x + dx!, c.y, c.z + dz!) === null && onNav(b, c.x + dx!, c.y, c.z + dz!)).length;
          expect(good, `control point ${c.id} ${c.name} has ${good} of 9 spots to stand on`).toBeGreaterThanOrEqual(5);
          if (i > 0) expect(Math.hypot(c.x - cps[i - 1]!.x, c.y - cps[i - 1]!.y, c.z - cps[i - 1]!.z), `points ${cps[i - 1]!.id} and ${c.id}`).toBeGreaterThan(8);
        }
        // The chain runs from team A's end to team B's.
        const from = (list: readonly PvpSpawn[], c: { x: number; z: number }) => Math.min(...list.map(s => Math.hypot(s.x - c.x, s.z - c.z)));
        expect(from(l.spawnsA, cps[0]!)).toBeLessThan(from(l.spawnsB, cps[0]!));
        expect(from(l.spawnsB, cps[4]!)).toBeLessThan(from(l.spawnsA, cps[4]!));
        // The middle is no nearer one team than the other by more than a third.
        const ma = from(l.spawnsA, cps[2]!), mb = from(l.spawnsB, cps[2]!);
        expect(Math.min(ma, mb) / Math.max(ma, mb), 'the middle point favours a team').toBeGreaterThan(0.6);

        if (l.flagSpawns) {
          expect(l.flagSpawns.map(f => f.team).sort()).toEqual(['A', 'B']);
          const fa = l.flagSpawns.find(f => f.team === 'A')!, fb = l.flagSpawns.find(f => f.team === 'B')!;
          expect(from(l.spawnsA, fa)).toBeLessThan(from(l.spawnsB, fa));
          expect(from(l.spawnsB, fb)).toBeLessThan(from(l.spawnsA, fb));
          expect(Math.hypot(fa.x - fb.x, fa.z - fb.z)).toBeGreaterThan(40);
        }
        if (l.bombSites) {
          expect(l.bombSites.map(s => s.id)).toEqual(['A', 'B']);
          const [sa, sb] = l.bombSites as [typeof l.bombSites[0], typeof l.bombSites[0]];
          expect(Math.hypot(sa.x - sb.x, sa.z - sb.z)).toBeGreaterThan(20);
          for (const s of l.bombSites) expect(s.radius).toBeGreaterThanOrEqual(4);
        }
        if (l.recommendedModes.includes('ctf')) expect(l.flagSpawns).toBeDefined();
        if (l.recommendedModes.includes('demolish')) expect(l.bombSites).toBeDefined();
      });

      it('never puts a Flail or any spawn gun on a pad, and has no Time Warp', () => {
        expect(l.weaponPickups.length).toBeGreaterThanOrEqual(6);
        for (const p of l.weaponPickups) {
          expect(p.weapon).not.toBe('flail');
          expect(PVP_NEVER_A_PICKUP, `${p.weapon} is a spawn gun`).not.toContain(p.weapon);
          expect([1, 2]).toContain(p.tier);
          expect(PVP_TIER_WEAPONS[p.tier], `${p.weapon} is not tier ${p.tier}`).toContain(p.weapon);
          expect(p.respawn).toBe(PVP_PICKUP_RESPAWN[p.tier]);
        }
        expect(l.capsules.length).toBeGreaterThanOrEqual(8);
        for (const c of l.capsules) {
          expect(['health', 'armor', 'ammo', 'overcharge', 'speed']).toContain(c.kind);
          expect(c.respawn).toBeGreaterThan(0);
        }
        // Every kind is on the map at least once.
        for (const kind of ['health', 'armor', 'ammo', 'overcharge', 'speed']) expect(l.capsules.some(c => c.kind === kind), kind).toBe(true);
        expect(JSON.stringify(l)).not.toMatch(/timeWarp|time_warp|slowmo|flail/i);

        // Tier 3 comes down from orbit and nowhere else.
        expect(l.orbitalDropZones).toBeDefined();
        expect(l.orbitalDropZones!.length).toBeGreaterThanOrEqual(1);
        for (const d of l.orbitalDropZones!) {
          expect(d.weapons.length).toBeGreaterThanOrEqual(1);
          for (const w of d.weapons) expect(PVP_TIER_WEAPONS[3]).toContain(w);
          expect(d.respawn).toBe(120);
          expect(d.warning).toBe(15);
        }
        // Nothing lies on top of anything else.
        const pads = [...l.weaponPickups, ...l.capsules, ...l.orbitalDropZones!];
        for (let i = 0; i < pads.length; i++) {
          for (let j = i + 1; j < pads.length; j++) {
            expect(Math.hypot(pads[i]!.x - pads[j]!.x, pads[i]!.y - pads[j]!.y, pads[i]!.z - pads[j]!.z), `pads ${i} and ${j}`).toBeGreaterThanOrEqual(2.5);
          }
        }
      });

      it(m.spawnSight === 'none' ? 'lets no spawn of one team see a spawn of the other' : 'reports how many spawns of one team see a spawn of the other', () => {
        const b = built.get(m.id)!;
        const seen: string[] = [];
        for (let i = 0; i < l.spawnsA.length; i++) {
          for (let j = 0; j < l.spawnsB.length; j++) if (sees(b, l.spawnsA[i]!, l.spawnsB[j]!)) seen.push(`A[${i}] sees B[${j}]`);
        }
        if (m.spawnSight === 'none') expect(seen).toEqual([]);
        else console.info(`${m.id}: ${seen.length} of ${l.spawnsA.length * l.spawnsB.length} spawn pairs in sight ${seen.join(', ')}`);
        // On every map most of them are hidden: a spawn is not a firing line.
        expect(seen.length).toBeLessThanOrEqual(l.spawnsA.length * l.spawnsB.length * 0.15);
      });
    });
  }

  it('lists the jump pads the parkour maps build, to the centimetre', () => {
    for (const [id, pads] of [['spindle', SPINDLE_PADS], ['skyline_pvp', SKYLINE_PVP_PADS]] as const) {
      const l = PVP_INFANTRY_LAYOUTS[id]!, b = built.get(id)!;
      expect(l.jumpPads).toBeDefined();
      expect(l.jumpPads!.length).toBe(pads.length);
      expect(b.spec.pads.length).toBe(pads.length);
      for (let i = 0; i < pads.length; i++) {
        const listed = l.jumpPads![i]!, real = b.spec.pads[i]!;
        expect(listed.id).toBe(pads[i]!.id);
        expect(real.pos.distanceTo(V(...listed.from)), `${id} pad ${listed.id} from`).toBeLessThan(0.01);
        expect(real.target.distanceTo(V(...listed.to)), `${id} pad ${listed.id} to`).toBeLessThan(0.01);
        expect(real.arc).toBe(listed.arc);
        // A pad throws up or across, never into a ceiling: straight up from the pad is clear to the height it lands at.
        const rise = listed.to[1] - listed.from[1];
        expect(rise).toBeGreaterThan(8);
        expect(b.physics.raycast(V(listed.from[0], listed.from[1] + 0.5, listed.from[2]), V(0, 1, 0), rise - 2, CG.World), `${id} pad ${listed.id} has a roof over it`).toBeNull();
      }
    }
    // The Spindle goes up by pads: lower to mid, mid to upper, lower to the platform and upper to the rafters.
    const rises = SPINDLE_PADS.map(p => `${p.from[1]}>${p.to[1] - 0.5}`);
    for (const want of ['0>12', '12>24', '24>34']) expect(rises).toContain(want);
  });

  it('drops the Spindle\'s Tier 3 pod on the platform at y 12 and Tithe Towers\' on the bridge', () => {
    for (const d of PVP_INFANTRY_LAYOUTS.spindle!.orbitalDropZones!) {
      expect(d.y).toBe(12);
      expect(Math.hypot(d.x, d.z)).toBeLessThan(9);
    }
    const t = PVP_INFANTRY_LAYOUTS.skyline_pvp!.orbitalDropZones![0]!;
    expect([t.x, t.y, t.z]).toEqual([0, 4.4, 0]);
    // Under open sky, as a pod from orbit needs: all but the Abattoir, which is roofed and brings its pod up a hatch.
    for (const m of MAPS) {
      const b = built.get(m.id)!;
      for (const d of PVP_INFANTRY_LAYOUTS[m.id]!.orbitalDropZones!) {
        // 20 m up is under every map's lid and over every roof a pod could meet. The Bank's pod comes through its skylight.
        const roof = b.physics.raycast(V(d.x, d.y + 2.2, d.z), V(0, 1, 0), 20, CG.World);
        if (m.id === 'abattoir') expect(roof).not.toBeNull();
        else if (m.id !== 'bank') expect(roof, `${m.id} drop zone at ${d.x},${d.y},${d.z} is roofed`).toBeNull();
      }
    }
  });
});
