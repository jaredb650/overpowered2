/**
 * The Kettle built into real physics: budgets, every named place in plan.ts standing where the geometry is, the route
 * graph (the floor reaches the hub, nothing walks up to the Terrace Ring), and the real player taking the Throat, a rib
 * and a brake route.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { type Action, CG, type Ctx } from '../../../core/contracts';
import { Kit } from '../../kit/kit';
import { NavGraph } from '../../nav';
import { MapSpec } from '../spec';
import {
  authorSumpKettle, SUMP_KETTLE_BOUNDS, SUMP_KETTLE_HUB, SUMP_KETTLE_LEVELS, SUMP_KETTLE_LIGHT_BOUNDS, SUMP_KETTLE_LIGHT_CELL,
  SUMP_KETTLE_STAGES,
} from './index';
import {
  BORE, BRAKE_ROUTES, brakeStair, EXFIL_PATH, GATES, LAUNCH_Z, LV, onBearing, PLAYER_SPAWNS, POTS, REMAINDER, RIB_BEARINGS, RIBS, SUMP_KETTLE_ANCHORS,
  SUMP_KETTLE_PLACES, SUMP_KETTLE_RACKS, TERRACE, throatAt, type Vec3, yawOutward, yawTo,
} from './plan';

type Game = Awaited<ReturnType<typeof import('../../../player/testkit/headless').createHeadlessGame>>;
type Rig = ReturnType<typeof import('../outpost/proof').rigOf>;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const P = (p: Vec3, dy = 0) => V(p[0], p[1] + dy, p[2]);
const DOWN = V(0, -1, 0);
const DT = 1 / 60;
const ALL: readonly Action[] = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide'];

let rig: Rig;
let physics: Ctx['physics'];
let kit: Kit;
let spec: MapSpec;
let nav: NavGraph;
let triangles = 0;

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  const proof = await import('../outpost/proof');
  const game: Game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  const any = game.ctx as unknown as Record<string, unknown>;
  any.enemies ??= {};
  any.audio ??= { play: () => {} };
  any.fx ??= { dust: () => {} };
  any.camera ??= { addTrauma: () => {} };
  physics = game.ctx.physics;

  kit = new Kit(physics);
  spec = new MapSpec();
  for (const stage of SUMP_KETTLE_STAGES) stage.run(kit, spec);
  authorSumpKettle(kit, spec);
  triangles = kit.geo.triangles();
  physics.step(DT);

  nav = new NavGraph(physics);
  const B = SUMP_KETTLE_BOUNDS;
  await nav.build(new THREE.Box3(V(B.x0, B.y0, B.z0), V(B.x1, B.y1, B.z1)), spec.jumpLinks, SUMP_KETTLE_HUB, async () => {}, { levels: SUMP_KETTLE_LEVELS });
  (physics as unknown as { flushQueries(): void }).flushQueries();
  rig = proof.rigOf(game);
}, 120000);

const hold = (a: Action, down = true) => rig.input.simulate(a, down);
const tap = (a: Action) => { hold(a); rig.step(); hold(a, false); };
const frames = (n: number) => { for (let i = 0; i < n; i++) rig.step(); };
function place(at: Vec3, yaw: number): void {
  for (const a of ALL) hold(a, false);
  rig.input.consumeLook();
  rig.player.reset();
  rig.player.teleport(P(at, 0.05), yaw);
  frames(4);
}
const here = (): Vec3 => [rig.player.position.x, rig.player.position.y, rig.player.position.z];
const flat = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** Height of the first thing under `p`, looking from `up` metres above it. */
const groundAt = (p: Vec3, up = 1.5): number => physics.raycast(P(p, up), DOWN, up + 6, CG.World)?.point.y ?? NaN;
/** True if nothing solid is between two points. */
function clear(a: Vec3, b: Vec3): boolean {
  const d = P(b).sub(P(a)), len = d.length();
  return physics.raycast(P(a), d.normalize(), len, CG.World) === null;
}
/** Runs at each point in turn, jumping whenever the next one is overhead and the feet are down. False if `seconds` run out. */
function run(points: readonly Vec3[], seconds: number, reach = 0.9, jump = true): boolean {
  let n = 0;
  hold('forward');
  for (let t = 0; t < seconds && n < points.length; t += DT) {
    const to = points[n]!, at = here();
    if (flat(at, to) < reach && Math.abs(at[1] - to[1]) < 0.6 && rig.player.grounded) { n++; continue; }
    rig.player.yaw = yawTo(at, to);
    if (jump && rig.player.grounded && to[1] > at[1] + 0.6) tap('jump');
    else rig.step();
  }
  hold('forward', false);
  return n >= points.length;
}

describe('sump_kettle map', () => {
  it('fits the light volume and the budgets', () => {
    const L = SUMP_KETTLE_LIGHT_BOUNDS, c = SUMP_KETTLE_LIGHT_CELL;
    expect([Math.ceil((L.x1 - L.x0) / c), Math.ceil((L.y1 - L.y0) / c), Math.ceil((L.z1 - L.z0) / c)]).toEqual([98, 47, 132]);
    console.info('sump_kettle', JSON.stringify({ triangles, colliders: kit.colliders, lights: kit.lights.length, navNodes: nav.nodeCount }));
    expect(triangles).toBeGreaterThan(8000);
    expect(triangles).toBeLessThan(200000);
    expect(kit.colliders).toBeLessThan(900);
    expect(kit.lights.length).toBeLessThan(140);
    expect(spec.playerSpawns.length).toBe(PLAYER_SPAWNS.length);
  });

  it('has a floor under every place a foot is put', () => {
    for (const s of PLAYER_SPAWNS) expect(groundAt([s.x, s.y, s.z]), 'spawn').toBeCloseTo(LV.throatTop, 2);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(groundAt(throatAt(t)), `throat ${t}`).toBeCloseTo(throatAt(t)[1], 1);
    for (const [name, p] of Object.entries(SUMP_KETTLE_PLACES)) {
      if (name === 'coreAim' || name === 'exfilRampSill') continue;
      expect(groundAt(p.at), name).toBeCloseTo(p.at[1], 1);
    }
    expect(groundAt(SUMP_KETTLE_RACKS.rack_throat_cache.at), 'cache').toBeCloseTo(SUMP_KETTLE_RACKS.rack_throat_cache.at[1], 1);
    expect(groundAt([SUMP_KETTLE_HUB.x, 0, SUMP_KETTLE_HUB.z]), 'hub').toBeCloseTo(0, 2);
    for (const b of [0, 45, 90, 135, 180, 225, 270, 315]) expect(groundAt(onBearing(b, 34, TERRACE.y)), `terrace ${b}`).toBeGreaterThan(TERRACE.y - 0.01);
    for (const b of [0, 90, 180, 270]) expect(groundAt(onBearing(b, TERRACE.innerR + 0.4, TERRACE.y)), `ledge edge ${b}`).toBeCloseTo(TERRACE.y, 2);
    for (const r of Object.values(BRAKE_ROUTES)) {
      expect(groundAt(onBearing(r.brakeBearing + 6, 33, r.gantryY)), 'gantry').toBeCloseTo(r.gantryY, 2);
      expect(groundAt(onBearing(r.gantryFrom + Math.sign(r.gantryTo - r.gantryFrom), 32, r.gantryY)), 'gantry start').toBeCloseTo(r.gantryY, 2);
    }
  });

  it('stands the pots, the chutes and the ribs where the plan has them', () => {
    for (const p of POTS) {
      expect(groundAt([p.at[0], p.height, p.at[2]]), p.id).toBeCloseTo(p.height, 1);
      expect(groundAt(onBearing(Math.atan2(p.at[0], -p.at[2]) * 180 / Math.PI, 22 + p.radius + 0.6, 0)), `${p.id} side`).toBeCloseTo(0, 2);
    }
    for (const id of ['chute_1', 'chute_2', 'chute_3', 'chute_4'] as const) {
      const at = SUMP_KETTLE_ANCHORS[id].at;
      const y = groundAt(at);
      expect(y, id).toBeGreaterThan(TERRACE.y);
      expect(y, id).toBeLessThanOrEqual(at[1] + 0.01);
    }
    for (const [name, r] of Object.entries(RIBS)) {
      const b = RIB_BEARINGS[name as keyof typeof RIB_BEARINGS];
      // Clear floor a stride in front of the foot, the first hold a stride behind it, the ledge four metres back.
      expect(groundAt(onBearing(b, TERRACE.innerR - 1, 0)), `${name} foot`).toBeCloseTo(0, 2);
      expect(groundAt(onBearing(b, TERRACE.innerR + 0.5, 3), 1), `${name} hold`).toBeCloseTo(2.4, 2);
      expect(groundAt(onBearing(b, TERRACE.innerR + 4.5, TERRACE.y)), `${name} head`).toBeCloseTo(TERRACE.y, 2);
      expect(r.at[1]).toBe(0);
    }
  });

  it('leaves the lines of sight the fight needs', () => {
    const eye = 1.62;
    const core = REMAINDER.core;
    // Through the door from the foot of the Throat: the whole column, foot to core.
    const foot: Vec3 = [0, eye, GATES.kettleDoor.at[2] + 1.5];
    expect(clear(foot, [0, 1, REMAINDER.radius + 0.5]), 'door to the column foot').toBe(true);
    expect(clear(foot, [0, core[1], REMAINDER.radius + 0.5]), 'door to the core').toBe(true);
    for (const id of ['lid_brake_1', 'lid_brake_2'] as const) {
      const brake = SUMP_KETTLE_ANCHORS[id].at;
      const route = id === 'lid_brake_1' ? BRAKE_ROUTES.east : BRAKE_ROUTES.west;
      expect(clear([0, eye, 26], brake), `${id} from the hub`).toBe(true);
      expect(clear(onBearing(route.brakeBearing + 6, 32, route.gantryY + eye), brake), `${id} from its gantry`).toBe(true);
      expect(clear(onBearing(180, TERRACE.innerR + 1, TERRACE.y + eye), brake), `${id} from over the door`).toBe(true);
    }
    for (const b of [0, 45, 90, 135, 180, 225, 270, 315]) {
      expect(clear(onBearing(b, 17, eye), core), 'core from floor ' + b).toBe(true);
      expect(clear(onBearing(b, 30, TERRACE.y + eye), core), 'core from terrace ' + b).toBe(true);
    }
    // The Bore: from the core straight up and out, and all the way down the Packmule's path.
    expect(clear([0, core[1], 0], [0, BORE.y1 + 12, 0]), 'bore axis').toBe(true);
    for (let i = 0; i < EXFIL_PATH.length - 1; i++) expect(clear(EXFIL_PATH[i]!, EXFIL_PATH[i + 1]!), `exfil leg ${i}`).toBe(true);
    for (const b of [0, 90, 180, 270]) {
      const hit = physics.raycast(V(0, 60, 0), P(onBearing(b, 1, 0)).normalize(), 40, CG.World);
      expect(hit?.distance, `bore wall ${b}`).toBeCloseTo(BORE.radius, 0);
    }
  });

  it('gives the route graph the floor and the ledge, and no way up between them', () => {
    const on = (p: Vec3) => nav.locate(P(p, 0.2), 2);
    expect(on([SUMP_KETTLE_HUB.x, 0, SUMP_KETTLE_HUB.z])).toBeGreaterThanOrEqual(0);
    // Nothing that walks can go up: with the player on the ledge, a walker at the hub has no path. (Asked first: a pass
    // leaves the last one's answer on every node it does not reach.)
    nav.setTarget(P(onBearing(45, 31, TERRACE.y), 0.2));
    nav.settle();
    expect(nav.trace(V(0, 0.2, 26)).ok, 'floor to ledge').toBe(false);
    expect(nav.trace(P(onBearing(160, 26, 0), 0.2)).ok, 'rib foot to ledge').toBe(false);
    nav.setTarget(SUMP_KETTLE_HUB);
    nav.settle();
    // And everything that walks can come down to the hub: from the landing, the cache, the ledge, a gantry.
    for (const [name, p] of [
      ['landing', [38, LV.throatTop, 65.5]], ['cache', SUMP_KETTLE_RACKS.rack_throat_cache.at], ['ledge', onBearing(45, 31, TERRACE.y)],
      ['ledge north', onBearing(0, 33, TERRACE.y)], ['gantry', onBearing(90, 33, LV.gantry)],
    ] as const) {
      const trace = nav.trace(P(p, 0.2));
      expect(trace.ok, name).toBe(true);
    }
    let high = 0;
    for (let i = 0; i < nav.nodeCount; i++) if (nav.py[i]! > LV.gantry + 0.5) high++;
    expect(high, 'nodes above the gantries').toBe(0);
  });

  it('seals the threshold behind the player without blocking a split leaf when open', async () => {
    const { Doors } = await import('../../../campaign/doors');
    const doors = new Doors({ ...rig.ctx, render: {
      ...rig.ctx.render, scene: new THREE.Scene(), materials: { world: () => new THREE.MeshBasicMaterial() },
    } } as unknown as Ctx);
    const door = GATES.kettleDoor;
    for (const open of [0, 1]) {
      doors.set('kettleDoor', { ...door, seconds: 1 }, open, 0, () => {});
      physics.step(DT);
      for (const x of [-2.8, 0, 2.8]) {
        const blocked = physics.sweepCapsule(V(x, 0.95, door.at[2] + 1.5), 0.45, 0.38, V(0, 0, -3), CG.World);
        expect(!!blocked, 'at ' + x).toBe(!open);
      }
    }

  });

  it('lets the player walk the Throat from the landing to the Kettle floor', () => {
    place([38, LV.throatTop, 65.5], Math.PI / 2);
    const path: Vec3[] = [];
    for (let i = 0; i <= 10; i++) path.push(throatAt(i / 10));
    path.push([0, 0, 37], [0, 0, 30]);
    expect(run(path, 30, 1.6)).toBe(true);
    expect(here()[1]).toBeCloseTo(0, 1);
  });

  it('lets the player climb a rib to the Terrace Ring', () => {
    for (const b of Object.values(RIB_BEARINGS)) {
      place(onBearing(b, TERRACE.innerR - 2, 0), yawOutward(b));
      hold('forward');
      let up = false;
      for (let t = 0; t < 14 && !up; t += DT) {
        if (rig.player.grounded) tap('jump');
        else rig.step();
        up = rig.player.grounded && rig.player.position.y > TERRACE.y - 0.1;
      }
      hold('forward', false);
      expect(up, `rib ${b}`).toBe(true);
      expect(Math.hypot(rig.player.position.x, rig.player.position.z)).toBeGreaterThan(TERRACE.innerR);
    }
  });

  it('walks a complete firing circuit through all three intake lanes', () => {
    place([0, 0, 26], 0);
    const circuit: Vec3[] = [[0, 0, 17]];
    for (let b = 165; b >= -180; b -= 15) circuit.push(onBearing(b, 17, 0));
    expect(run(circuit, 20)).toBe(true);
    for (const b of REMAINDER.intakeBearings) {
      const aim = onBearing(b, REMAINDER.intakeR, 1.1);
      for (const a of [-12, 0, 12]) {
        expect(clear(onBearing(b + a, 24, 1.62), aim), 'intake ' + b + ' from ' + a).toBe(true);
      }
    }
  });

  it('walks from either south rib to its brake without spending a jump or dash on the terrace', () => {
    for (const route of Object.values(BRAKE_ROUTES)) {
      const mirror = (b: number) => route.brakeBearing === 90 ? b : 360 - b;
      const [lo, hi] = brakeStair(route);
      const start = onBearing(mirror(RIB_BEARINGS.southEast), 33.4, TERRACE.y);
      place(start, yawTo(start, lo));
      expect(run([onBearing(mirror(148), 31, TERRACE.y), onBearing(mirror(135), 30.5, TERRACE.y),
        lo, hi, onBearing(route.brakeBearing, 32.5, LV.gantry)], 16, 0.8, false), 'stair ' + route.brakeBearing + ' at ' + here()).toBe(true);
      const [x, y, z] = here();
      const brake = route.brakeBearing === 90 ? SUMP_KETTLE_ANCHORS.lid_brake_1 : SUMP_KETTLE_ANCHORS.lid_brake_2;
      expect(clear([x, y + 1.62, z], brake.at)).toBe(true);
    }
  });

  it('reaches the deployed Packmule deck with a running jump from the boarding spur', async () => {
    const { SumpExtraction, onExtractionRamp } = await import('../../../campaign/sump/extraction');
    const rescue = new SumpExtraction(rig.ctx);
    try {
      rescue.update(DT, P(EXFIL_PATH.at(-1)!), 1, false);
      physics.step(DT);
      place([0, TERRACE.y, 32], 0);
      hold('forward');
      for (let i = 0; i < 70 && here()[2] > LAUNCH_Z + 0.55; i++) rig.step();
      expect(rig.player.grounded).toBe(true);
      tap('jump');
      for (let i = 0; i < 65 && !rig.player.grounded; i++) rig.step();
      expect(rig.player.grounded && onExtractionRamp(rig.player.position), 'landing ' + here()).toBe(true);
    } finally {
      hold('forward', false);
      rescue.dispose();
    }
  });

  it('takes a wall run on the panel: off the first perch, along the plate, onto the second', () => {
    for (const r of Object.values(BRAKE_ROUTES)) {
      const dir = Math.sign(r.panelTo - r.panelFrom);
      const from = onBearing(r.panelFrom + dir * 0.5, 34.6, 14);
      // Along the panel, leaned a little into it: what a wall run asks for.
      place(from, yawTo(from, onBearing(r.panelFrom + dir * 8, 36.8, 14)));
      hold('forward');
      let ran = 0, landed = false;
      for (let f = 0; f < 60 && !landed; f++) {
        if (f === 8) tap('jump');
        else rig.step();
        if (rig.player.wallRunning) ran++;
        landed = ran > 0 && rig.player.grounded && rig.player.position.y > 15.9;
      }
      hold('forward', false);
      expect(ran, `wall run frames, panel ${r.brakeBearing}`).toBeGreaterThan(4);
      expect(landed, `second perch, panel ${r.brakeBearing}`).toBe(true);
    }
  });

  it('lets the player take a brake route: perches, gantry, the step by the housing', () => {
    for (const r of Object.values(BRAKE_ROUTES)) {
      const dir = Math.sign(r.panelTo - r.panelFrom), sweep = Math.abs(r.panelTo - r.panelFrom);
      const start = onBearing(r.panelFrom - dir * 8, 34.2, TERRACE.y);
      place(start, yawTo(start, onBearing(r.panelFrom, 34.2, TERRACE.y)));
      const stops: Vec3[] = [0, 0.333, 0.666].map((f, i) => onBearing(r.panelFrom + dir * (sweep * f + 1.6), 34.2, 14 + i * 2));
      stops.push(onBearing(r.gantryFrom + dir * 2.5, 33.5, r.gantryY), onBearing(r.brakeBearing, 32.4, r.gantryY));
      expect(run(stops, 30, 1.2), `route to brake ${r.brakeBearing}`).toBe(true);
      // The step: two metres up, at the housing's foot. From a stand, as someone who has stopped to look at the housing.
      frames(30);
      expect(run([onBearing(r.brakeBearing, r.gantryInnerR + 0.8, r.gantryY + 2)], 6, 1), `step at ${r.brakeBearing}`).toBe(true);
    }
  });
});
