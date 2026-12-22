/**
 * The Rim, built into real physics and a real nav graph: engine budgets, and every place the plan names checked against
 * what was built. A floor under each anchor, slot and spawn; the gated route on the graph from the Pad to the gate lock;
 * every gate's opening clear; the tank roads clear; the trench lethal; the leap's arc free.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../core/contracts';
import { sumpRimMission } from '../../../campaign/sump/missions/rim';
import { checkDoors, inside, startAt, walkTo } from '../sumpWorks/walkTest';
import { Kit } from '../../kit/kit';
import { NavGraph } from '../../nav';
import { Objects } from '../../objects';
import { MapSpec } from '../spec';
import { moundSkin } from './parts';
import {
  authorSumpRim, COVER_LINES, DEPTH, EAST_RIM, GATES, HEAPS, LV, PIT, PLAYER_SPAWNS, rampY, ROADS, ROUTE, SLURRY_TRENCH, SPITTER_PERCHES,
  SUMP_RIM_ANCHORS, SUMP_RIM_BOUNDS, SUMP_RIM_FELL_OUT_Y, SUMP_RIM_HUB, SUMP_RIM_LEVELS, SUMP_RIM_LIGHT_BOUNDS, SUMP_RIM_LIGHT_CELL,
  SUMP_RIM_PLACES, SUMP_RIM_RACKS, SUMP_RIM_STAGES, TIAMAT_LEAP, TRIGGERS, type Vec3,
} from './index';

type Game = Awaited<ReturnType<typeof import('../../../player/testkit/headless').createHeadlessGame>>;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const DOWN = V(0, -1, 0);

let game: Game;
let physics: Ctx['physics'];
let kit: Kit;
let spec: MapSpec;
let nav: NavGraph;
let triangles = 0;

/** Height of the first thing under (x, z), looking down from `from`. */
const floorAt = (x: number, z: number, from: number): number => {
  const hit = physics.raycast(V(x, from, z), DOWN, 80, CG.World);
  return hit ? hit.point.y : NaN;
};
/** Where a ray stops, as a short string, or null: a whole collider in a failure message is no use to anyone. */
const ray = (from: THREE.Vector3, dir: THREE.Vector3, dist: number): string | null => {
  const hit = physics.raycast(from, dir.clone().normalize(), dist, CG.World);
  return hit ? `${hit.point.x.toFixed(2)},${hit.point.y.toFixed(2)},${hit.point.z.toFixed(2)}` : null;
};
const onGraph = (p: Vec3, reach = 1.6): boolean => nav.nearest(V(p[0], p[1], p[2]), reach, V(0, 0, 0));

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  game = await createHeadlessGame(() => {});
  const ctxAny = game.ctx as unknown as Record<string, unknown>;
  ctxAny.weapons ??= { occupy: () => {} };
  ctxAny.enemies ??= {};
  ctxAny.audio ??= { play: () => {} };
  ctxAny.fx ??= { dust: () => {} };
  ctxAny.camera ??= { addTrauma: () => {} };
  physics = game.ctx.physics;
  const stubMat = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  const render = game.ctx.render as unknown as { scene: THREE.Scene; materials: { world: () => THREE.Material; patch: <T>(m: T) => T } };
  render.scene ??= new THREE.Scene();
  render.materials = { world: () => stubMat, patch: <T>(m: T) => m };

  kit = new Kit(physics);
  spec = new MapSpec();
  for (const stage of SUMP_RIM_STAGES) stage.run(kit, spec);
  authorSumpRim(kit, spec);
  triangles = kit.geo.triangles();
  physics.step(1 / 60);

  nav = new NavGraph(physics);
  const b = SUMP_RIM_BOUNDS;
  await nav.build(new THREE.Box3(V(b.x0, b.y0, b.z0), V(b.x1, b.y1, b.z1)), spec.jumpLinks, SUMP_RIM_HUB, async () => {}, { mutual: true, levels: SUMP_RIM_LEVELS });
  const objects = new Objects(game.ctx, spec, kit, () => stubMat);
  objects.walls.attach(nav);
  (physics as unknown as { flushQueries(): void }).flushQueries();
}, 120000);

describe('sump_rim: the Rim as built', () => {
  it('stays inside the light volume, the nav sampler and the render and physics budgets', () => {
    const l = SUMP_RIM_LIGHT_BOUNDS;
    const dims = [l.x1 - l.x0, l.y1 - l.y0, l.z1 - l.z0].map(s => Math.ceil(s / SUMP_RIM_LIGHT_CELL));
    expect(dims).toEqual([166, 44, 191]);
    for (const lvl of SUMP_RIM_LEVELS) expect(lvl).toBeGreaterThan(-19);
    expect(triangles).toBeGreaterThan(40000);
    expect(triangles).toBeLessThan(400000);
    expect(kit.colliders).toBeLessThan(950);
    expect(kit.lights.length).toBeLessThan(140);
    expect(nav.nodeCount).toBeGreaterThan(6000);
    expect(spec.killY).toBe(SUMP_RIM_FELL_OUT_Y);
    expect(spec.playerSpawns.length).toBe(PLAYER_SPAWNS.length);
    console.info('sump_rim', JSON.stringify({ lightDims: dims, triangles, colliders: kit.colliders, lights: kit.lights.length, navNodes: nav.nodeCount, structures: spec.structures.length }));
  });

  it('leaves the drain open to look into: nothing is laid over its burst leaves', () => {
    const over = (x: number, z: number) => [...kit.geo.buckets.values()].flatMap(b => {
      const hits: string[] = [];
      for (let i = 0; i < b.ni; i += 3) {
        const [p, q, r] = [0, 1, 2].map(n => b.idx[i + n]! * 3) as [number, number, number];
        if (Math.abs(b.p[p + 1]!) > 0.06 || Math.abs(b.p[q + 1]!) > 0.06 || Math.abs(b.p[r + 1]!) > 0.06) continue;
        const side = (m: number, n: number) => (b.p[n]! - b.p[m]!) * (z - b.p[m + 2]!) - (b.p[n + 2]! - b.p[m + 2]!) * (x - b.p[m]!);
        const s = [side(p, q), side(q, r), side(r, p)];
        if (s.every(v => v > 0) || s.every(v => v < 0)) hits.push(b.mat);
      }
      return hits;
    });
    expect(over(-36.9, 38.4)).toEqual([]);
    expect(over(-35.1, 41.6)).toEqual([]);
    // The check can see a road: the one TALLY 1 drives on.
    expect(over(10.3, 47)).toContain('asphalt');
  });

  it('builds the stages once, whichever way the map is authored', async () => {
    const { createHeadlessGame } = await import('../../../player/testkit/headless');
    const other = await createHeadlessGame(() => {});
    const k2 = new Kit(other.ctx.physics), s2 = new MapSpec();
    authorSumpRim(k2, s2);
    expect(k2.geo.triangles()).toBe(triangles);
    expect(s2.zones.length).toBe(spec.zones.length);
  });

  it('puts a floor at its own height under every anchor, rack, slot and spawn', () => {
    // The mast and the burnt Docket are things, not floors: the anchor is their foot.
    const things = ['flyin_waypoints', 'overwatch_mast', 'burnt_docket'];
    for (const [id, a] of Object.entries(SUMP_RIM_ANCHORS)) {
      if (!things.includes(id)) expect(floorAt(a.at[0], a.at[2], a.at[1] + 2), id).toBeCloseTo(a.at[1], 1);
    }
    const mast = SUMP_RIM_ANCHORS.overwatch_mast.at;
    expect(floorAt(mast[0], mast[2], 40)).toBeCloseTo(DEPTH.mastTop, 0);
    for (const [id, a] of Object.entries(SUMP_RIM_RACKS)) expect(floorAt(a.at[0], a.at[2], a.at[1] + 1.2), id).toBeCloseTo(a.at[1], 1);
    for (const [id, line] of Object.entries(COVER_LINES)) {
      for (const s of line.slots) expect(floorAt(s[0], s[2], s[1] + 1.8), `${id} ${s[0]},${s[2]}`).toBeCloseTo(s[1], 1);
    }
    for (const s of PLAYER_SPAWNS) expect(floorAt(s.x, s.z, s.y + 2)).toBeCloseTo(s.y, 2);
    for (const p of SPITTER_PERCHES) expect(floorAt(p.at[0], p.at[2], p.at[1] + 1.5), p.note).toBeCloseTo(p.at[1], 1);
    for (const [id, p] of Object.entries(SUMP_RIM_PLACES)) {
      if (id === 'warrantHover' || id === 'tiamatWreckLands') continue;
      expect(floorAt(p.at[0], p.at[2], p.at[1] + 2), id).toBeCloseTo(p.at[1], 1);
    }
    // The wreck lands on the pit floor, under the kill plane.
    const land = SUMP_RIM_PLACES.tiamatWreckLands.at;
    expect(floorAt(land[0], land[2], -20)).toBeCloseTo(DEPTH.pitFloor, 1);
    expect(DEPTH.pitFloor).toBeLessThan(SUMP_RIM_FELL_OUT_Y);
  });

  it('keeps the whole gated route, and the squad, on one nav graph', () => {
    for (const leg of ROUTE) for (const p of leg.path) expect(onGraph(p), `${leg.section} ${p.join(',')}`).toBe(true);
    for (const [id, line] of Object.entries(COVER_LINES)) for (const s of line.slots) expect(onGraph(s), `${id} ${s.join(',')}`).toBe(true);
    for (const s of PLAYER_SPAWNS) expect(onGraph([s.x, s.y, s.z])).toBe(true);
    for (const g of spec.gates) expect(onGraph([g.position.x, g.position.y, g.position.z]), g.zone).toBe(true);
    // Nothing walks the East Rim from the lane, or the lane from the East Rim.
    expect(onGraph(SUMP_RIM_ANCHORS.tiamat_east_anchor.at, 3)).toBe(false);
    // Nothing walks the pit floor or the terraces.
    for (let i = 0; i < nav.nodeCount; i++) expect(nav.py[i]!).toBeGreaterThan(LV.gate - 0.2);
  });

  it('runs the Haul Ramp at the plan\'s heights, 12 m wide, from the Lip to the gate lock', () => {
    for (const x of [19, 12, 0, -12, -21, -30, -44, -55, -64, -80]) {
      for (const z of [-12.6, -8, -3.6]) expect(floorAt(x, z, rampY(x) + 2), `${x},${z}`).toBeCloseTo(rampY(x), 1);
    }
    // The open side has a wall on it, and the pit is beyond that.
    expect(floorAt(0, -13.7, rampY(0) + 3)).toBeGreaterThan(rampY(0) + 0.9);
    expect(floorAt(0, -15.5, 2)).toBeCloseTo(DEPTH.pitFloor, 1);
    // The Lid is the highest thing on the pit floor, and it is where the plan says.
    expect(floorAt(PIT.lid[0], PIT.lid[2], -10)).toBeGreaterThan(DEPTH.pitFloor + 1.5);
    expect(floorAt(PIT.lid[0] + PIT.lidRadius + 8, PIT.lid[2], -10)).toBeCloseTo(DEPTH.pitFloor, 1);
  });

  it('leaves every gate\'s opening clear for the mission\'s leaf', () => {
    for (const [id, g] of Object.entries(GATES)) {
      const through = V(-Math.sin(g.yaw), 0, -Math.cos(g.yaw)), across = V(Math.cos(g.yaw), 0, -Math.sin(g.yaw));
      for (const f of [-0.42, 0, 0.42]) {
        for (const h of [0.4, g.height - 0.4]) {
          const from = V(g.at[0], g.at[1] + h, g.at[2]).addScaledVector(across, g.width * f).addScaledVector(through, -1.6);
          expect(ray(from, through, 3.2), `${id} ${f} ${h}`).toBeNull();
        }
      }
      // And it is an opening in something: a pier or a wall stands just past each end of it.
      for (const s of [-1, 1]) {
        const from = V(g.at[0], g.at[1] + 1.2, g.at[2]).addScaledVector(across, s * (g.width / 2 - 0.3));
        expect(ray(from, across.clone().multiplyScalar(s), 2.2), `${id} end ${s}`).not.toBeNull();
      }
    }
  });

  it('keeps the tank and Docket roads clear, and flat', () => {
    for (const [id, road] of Object.entries(ROADS)) {
      const tank = id.startsWith('tally');
      for (let i = 0; i + 1 < road.stops.length; i++) {
        const a = road.stops[i]!.at, b = road.stops[i + 1]!.at;
        const len = Math.hypot(b[0] - a[0], b[2] - a[2]), nx = -(b[2] - a[2]) / len, nz = (b[0] - a[0]) / len;
        for (let u = 0; u <= len; u += 1) {
          for (const side of [-1.7, 0, 1.7]) {
            const x = a[0] + ((b[0] - a[0]) * u) / len + nx * side, z = a[2] + ((b[2] - a[2]) * u) / len + nz * side;
            if (z > 126) continue;
            const y = floorAt(x, z, 2.8);
            expect(y, `${id} ${x.toFixed(1)},${z.toFixed(1)}`).toBeGreaterThan(-0.05);
            expect(y, `${id} ${x.toFixed(1)},${z.toFixed(1)}`).toBeLessThan(tank ? 0.05 : LV.pad + 0.05);
          }
        }
      }
    }
  });

  it('makes the heaps cover, the walkable one walkable, and the trench a trench', () => {
    for (const h of HEAPS) {
      const cx = (h.x0 + h.x1) / 2, cz = h.y1 === LV.heap ? 45.2 : (h.z0 + h.z1) / 2;
      expect(floorAt(cx, cz, h.y1 + 2), h.id).toBeCloseTo(h.y1, 1);
      // A round fired along the ground from the south stops on it.
      expect(ray(V(cx, 1.2, h.z1 + 3), V(0, 0, -1), 6), h.id).not.toBeNull();
    }
    // The dozer track is on the graph all the way up.
    expect(onGraph([-20, 1.5, 48], 1.2)).toBe(true);
    expect(onGraph([-25.5, LV.heap, 48], 1.2)).toBe(true);
    expect(onGraph([-22, LV.heap, 45.2], 1.2)).toBe(true);
    // A man on the trench floor at a parapet slot sees over the forward lip, and through the wire, to a husk's chest
    // and to a crawler on the ground at the near edge of the Spoil.
    for (const s of COVER_LINES.lineParapet.slots) {
      for (const h of [1.1, 0.5]) {
        const eye = V(s[0], s[1] + 1.5, s[2]), target = V(s[0], h, 51);
        const dir = target.clone().sub(eye), dist = dir.length();
        expect(ray(eye, dir, dist - 0.2), `slot ${s[0]} to ${h}`).toBeNull();
      }
    }
    // The wire stops the player and nothing else.
    const wireHit = physics.raycast(V(-10, 0.2, 58.5), V(0, 0, -1), 5, CG.Barrier);
    expect(wireHit).not.toBeNull();
  });

  it('keeps the two fights apart: a lethal trench, a sheer bank, and a clear arc for the one leap', () => {
    expect(spec.lava.some(b => b.containsPoint(V(SLURRY_TRENCH.denyX, SLURRY_TRENCH.surfaceY - 1, 60)))).toBe(true);
    // Nothing to stand on at the surface.
    expect(floorAt(SLURRY_TRENCH.denyX, 60, 2)).toBeLessThan(SLURRY_TRENCH.surfaceY - 2);
    // The far bank is a wall from the slurry to the deck.
    const hit = physics.raycast(V(SLURRY_TRENCH.denyX, 3, 60), V(1, 0, 0), 12, CG.World);
    expect(hit).not.toBeNull();
    expect(hit!.point.x).toBeGreaterThan(SLURRY_TRENCH.x1 - 3);
    expect(floorAt(EAST_RIM.x0 + 1.5, 60, 12)).toBeCloseTo(EAST_RIM.y, 1);
    // The leap: a parabola through `apexY`, sampled, with room for a 3.7 m body under and over it.
    const { from, to, apexY } = TIAMAT_LEAP;
    let prev = V(from[0], from[1] + 2, from[2]);
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, base = from[1] + (to[1] - from[1]) * t;
      const peak = apexY - (from[1] + to[1]) / 2;
      const p = V(from[0] + (to[0] - from[0]) * t, base + 4 * peak * t * (1 - t) + 2, from[2] + (to[2] - from[2]) * t);
      const dir = p.clone().sub(prev), dist = dir.length();
      expect(ray(prev, dir, dist), `leap ${i}`).toBeNull();
      prev = p;
    }
  });
  it('keeps the actual mission checkpoints and attack marks clear', () => {
    const check = (id: string, [x, y, z]: Vec3) => {
      // The host seats each squad at the closest floor node within four metres.
      const at = V(x, y, z);
      expect(nav.nearest(at, 4, at), id).toBe(true);
      expect(physics.overlapCapsule(at.add(V(0, 1, 0)), 0.4, 0.42, CG.World | CG.Barrier), id).toBe(false);
      expect.soft(floorAt(x, z, y + 1.6), id).toBeCloseTo(y, 0);
      expect.soft(onGraph([x, y, z]), id).toBe(true);
    };
    for (const beat of sumpRimMission.beats) {
      if (beat.checkpoint) check(beat.id, sumpRimMission.marks[beat.checkpoint.at]!.at);
      for (const s of beat.start ?? []) if (s.do === 'squad') check(s.at, sumpRimMission.marks[s.at]!.at);
    }
    for (const p of spec.gates) check(p.position.toArray().join(','), [p.position.x, p.position.y - 0.1, p.position.z]);
  });

  it('keeps the player behind the wire between gates, and opens both gates to the player', () => {
    for (const x of [-54, -21, -6, 19]) {
      expect(physics.raycast(V(x, 1.2, 59), V(0, 0, -1), 4, CG.Barrier), String(x)).not.toBeNull();
    }
    checkDoors(game, sumpRimMission);
  });

  it('runs down from the pad, up out of Line One and through the cut to the gate lock', () => {
    const walk = (x: number, z: number) => walkTo(game, x, z);
    startAt(game, [-14, LV.pad, 108]);
    walk(-8, 99);
    walk(-8, 60);
    expect(inside(TRIGGERS.lineEnter, game.player.position)).toBe(true);
    walk(-2, 61.6);
    walk(10, 61.6);
    walk(10, 45);
    expect(inside(TRIGGERS.spoilEnter, game.player.position)).toBe(true);
    walk(12, 29);
    walk(12, 10);
    expect(inside(TRIGGERS.lipEnter, game.player.position)).toBe(true);
    walk(19, 3);
    walk(19, -8);
    expect(inside(TRIGGERS.rampEnter, game.player.position)).toBe(true);
    walk(-63, -8);
    expect(inside(TRIGGERS.gateApron, game.player.position)).toBe(true);
    walk(-80, -8);
    expect(inside(TRIGGERS.handoff, game.player.position)).toBe(true);
  });

  it('leaves the checkpoint by the west stair and crosses the drain under the grab', () => {
    startAt(game, sumpRimMission.marks.lineCenter!.at);
    walkTo(game, -24, 61.6);
    walkTo(game, -36, 61.6);
    walkTo(game, -36, 30);
    expect(inside(TRIGGERS.spoilBerm, game.player.position)).toBe(true);
  });

  it('climbs both elevated flanks and crosses above the middle aisle', () => {
    startAt(game, [-16, 0, 48]);
    walkTo(game, -24, 48);
    walkTo(game, -23.8, 34);
    expect(game.player.position.y).toBeCloseTo(LV.crusher, 1);
    walkTo(game, -31, 34);
    walkTo(game, -31, 45);
    expect(game.player.position.y).toBeCloseTo(LV.ground, 1);
    startAt(game, [-16, 0, 46.8]);
    walkTo(game, -2, 46.8);
    expect(game.player.position.y).toBeCloseTo(LV.firingStep, 1);
  });
});

it('the crust and the cracks on every heap lie on the heap as built, corners included', () => {
  for (const h of HEAPS) {
    const skin = moundSkin(kit, h.x0, h.z0);
    for (let i = 0; i < 60; i++) {
      // + 0.3: a ray straight along the edge two faces share slips between them.
      const a = ((i + 0.3) / 60) * Math.PI * 2, [x, y, z, ox, oz] = skin(a, 0.1 + 0.8 * ((i * 0.618) % 1));
      const hit = physics.raycast(V(x + ox * 0.8, y, z + oz * 0.8), V(-ox, 0, -oz), 1.6, CG.World);
      // Within 0.2 m, the bend of a rough face between its corners, and well under how deep a lump is bedded. Something else may
      // stand against a heap, so only a gap behind the point counts.
      expect(hit?.distance ?? Infinity, `${h.id} at ${a.toFixed(2)}`).toBeLessThan(1);
    }
  }
});
