/**
 * "The Sandbox" (`map: 'proving_ground'`) — Galactic Council 1100 x 1180 m night proving ground.
 *
 * Eight disjoint testing areas around a central Hub plaza:
 *   - North: Bombing Range (target rings, Mock Town lot, curved convoy road, 4 air-defence pads, blast berm)
 *   - North-mid: Airfield (500 x 44 m E-W runway, hangar, 3 jet spots), Helipad (4 x 22 m pads), Observation Bunker
 *   - South-mid: Driving Course (oval, S/M/L ramps, gap jump + ditch, 42 m bowl, car hulks, hills, motor pool),
 *                Hub Plaza (spawn, parked Nomad Quad, 4 terminal kiosks), Parkour (8 tuning-exact sections)
 *   - South: Mid Berm with road gap, Shooting Range (range house + blank readout screen, 6 lanes, booths & hex pads,
 *            10..400 m boards, 75/250 m rails, 2 emplacement pads, 18 m solid backstop berm)
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { placeNeonSign } from '../../kit/neonSign';
import { groundPatch, LAYER, layGround, road, subtractRects } from '../faultline/parts';
import type { MapSpec } from '../spec';
import { buildAirfield, buildBombingRange, buildHelipad, buildObservationBunker } from './north';
import { perimeterFenceRun, survivalGate, teleportPad, terminalKiosk } from './parts';
import {
  PROVING_AREA_SIGNS,
  PROVING_ATMOSPHERE,
  PROVING_BOUNDS,
  PROVING_FOG_DENSITY,
  PROVING_GROUND_HOLES,
  PROVING_GROUND_RECT,
  PROVING_HUB,
  PROVING_HUB_PT,
  PROVING_LEVELS,
  PROVING_LIGHT_BOUNDS,
  PROVING_LIGHT_CELL,
  PROVING_MINIMAP_EXTENT,
  PROVING_NAV_BOUNDS,
  PROVING_NAV_CELL,
  PROVING_PALETTE,
  PROVING_PLAYER_SPAWN,
  PROVING_PLAYER_YAW,
  PROVING_ROADS,
  PROVING_SURVIVAL_GATES,
  PROVING_TELEPORT_PAD_LIST,
  PROVING_TERMINAL_LIST,
  PROVING_ZONES,
  wx,
  wz,
} from './plan';
import { buildDrivingCourse, buildHub, buildMidBerm, buildParkour, buildShootingRange } from './south';

export {
  PROVING_ATMOSPHERE,
  PROVING_BOUNDS,
  PROVING_FOG_DENSITY,
  PROVING_HUB,
  PROVING_HUB_PT,
  PROVING_LEVELS,
  PROVING_LIGHT_BOUNDS,
  PROVING_LIGHT_CELL,
  PROVING_MINIMAP_EXTENT,
  PROVING_NAV_BOUNDS,
  PROVING_NAV_CELL,
};
export * from './plan';

const STAGES_BUILT = new WeakSet<MapSpec>();
const GROUND_THICK = 2.0;

/** Sculpted distant dark horizon mountain silhouette beyond the +250 m airspace perimeter. */
function horizonRidge(k: Kit, x: number, z: number, hx: number, hz: number, h: number, yaw: number): void {
  const g = k.geo;
  k.push(x, -0.6, z, yaw);
  g.use('concreteDark').tint(0.11, 0.14, 0.19);
  g.quad(-hx, 0, hz, hx, 0, hz, hx * 0.6, h, hz * 0.15, -hx * 0.6, h, hz * 0.15);
  g.tint(0.16, 0.20, 0.27);
  g.quad(hx, 0, -hz, -hx, 0, -hz, -hx * 0.6, h, hz * 0.15, hx * 0.6, h, hz * 0.15);
  g.tint(0.10, 0.13, 0.18);
  g.tri(-hx, 0, -hz, -hx, 0, hz, -hx * 0.6, h, hz * 0.15);
  g.tri(hx, 0, hz, hx, 0, -hz, hx * 0.6, h, hz * 0.15);
  g.tint(1);
  k.pop();
}

function stageGroundAndHorizon(k: Kit, spec: MapSpec): void {
  // Expand Geo's spatial chunking grid across the full 1100 x 1180 m proving ground
  k.geo.setChunkBounds(-560, 1200);

  spec.reactor = null;
  spec.killY = -18;
  spec.plan = {
    fills: PROVING_ZONES.map(z => ({
      x0: z.rect.x0,
      z0: z.rect.z0,
      x1: z.rect.x1,
      z1: z.rect.z1,
      rgb: [0.16, 0.21, 0.28] as const,
      label: z.name,
    })),
    walls: [],
    blocks: [],
    decks: [],
    gates: PROVING_SURVIVAL_GATES.map(g => ({
      x: g.edge[0],
      z: g.edge[2],
      yaw: g.yaw,
      w: 16,
      bay: true,
    })),
    doors: [],
  };

  // Main walkable/drivable ground at y = 0 with exact cutouts for the recessed Driving Course ditch & 42 m bowl
  const groundRects = subtractRects(PROVING_GROUND_RECT, PROVING_GROUND_HOLES);
  layGround(k, groundRects, 'dirt', PROVING_PALETTE.soilBase, 0, GROUND_THICK, 56, 'dirt');

  // Outer visual horizon skirt (+250 m airspace + 150 m visual fadeout) so jets never see a void edge
  const G = PROVING_GROUND_RECT;
  const FAR = 960;
  groundPatch(k, 'dirt', PROVING_PALETTE.soilOuter, -FAR, -FAR, FAR, G.z0, -0.15, 160);
  groundPatch(k, 'dirt', PROVING_PALETTE.soilOuter, -FAR, G.z1, FAR, FAR, -0.15, 160);
  groundPatch(k, 'dirt', PROVING_PALETTE.soilOuter, -FAR, G.z0, G.x0, G.z1, -0.15, 160);
  groundPatch(k, 'dirt', PROVING_PALETTE.soilOuter, G.x1, G.z0, FAR, G.z1, -0.15, 160);

  // Subtle distant night mountain silhouettes ringing the outer airspace horizon
  const ridges: readonly [number, number, number, number, number, number][] = [
    [-760, -780, 220, 110, 74, 0.35],
    [0, -860, 320, 110, 62, 0.04],
    [760, -780, 220, 110, 78, -0.35],
    [840, 0, 130, 320, 68, 0.06],
    [760, 820, 240, 110, 70, 0.32],
    [0, 880, 320, 110, 58, -0.05],
    [-760, 820, 240, 110, 72, -0.32],
    [-840, 0, 130, 320, 66, -0.06],
  ];
  for (const [rx, rz, hx, hz, h, yaw] of ridges) horizonRidge(k, rx, rz, hx, hz, h, yaw);

  // Broad cool moonlight sky-bounce ambient nodes across the proving ground so dark corners stay readable
  for (const ax of [-360, 0, 360]) {
    for (const az of [-360, 0, 360]) {
      k.light(ax, 38, az, 0x4b74b8, 54, 150);
    }
  }
}

function stageRoadsAndInfrastructure(k: Kit, spec: MapSpec): void {
  // 1. Connecting paved roads between areas (exact 6 polylines from the approved drawing)
  for (const r of PROVING_ROADS) {
    road(k, r.pts, r.width, LAYER.road, {
      mat: 'asphalt',
      tint: PROVING_PALETTE.asphalt,
      edge: [0.80, 0.84, 0.90],
      dash: PROVING_PALETTE.paintYellow,
    });
  }

  // 2. All 10 unwired terminal kiosks with lit neon name plates
  for (const t of PROVING_TERMINAL_LIST) {
    terminalKiosk(k, t);
  }

  // 3. All 7 unwired teleport pads
  for (const p of PROVING_TELEPORT_PAD_LIST) {
    teleportPad(k, p);
  }

  // 4. All 8 edge survival gates
  for (const gate of PROVING_SURVIVAL_GATES) {
    survivalGate(k, gate);
  }

  // 5. Perimeter security fence along all 4 edges of the 1100 x 1180 m ground with 22 m openings at each survival gate
  const G = PROVING_GROUND_RECT;
  const gap = 11.5;
  // North edge (z = G.z0): gates at wx(300), wx(800)
  perimeterFenceRun(k, G.x0, G.z0, wx(300) - gap, G.z0);
  perimeterFenceRun(k, wx(300) + gap, G.z0, wx(800) - gap, G.z0);
  perimeterFenceRun(k, wx(800) + gap, G.z0, G.x1, G.z0);
  // South edge (z = G.z1): gates at wx(220), wx(760)
  perimeterFenceRun(k, G.x0, G.z1, wx(220) - gap, G.z1);
  perimeterFenceRun(k, wx(220) + gap, G.z1, wx(760) - gap, G.z1);
  perimeterFenceRun(k, wx(760) + gap, G.z1, G.x1, G.z1);
  // West edge (x = G.x0): gates at wz(250), wz(900)
  perimeterFenceRun(k, G.x0, G.z0, G.x0, wz(250) - gap);
  perimeterFenceRun(k, G.x0, wz(250) + gap, G.x0, wz(900) - gap);
  perimeterFenceRun(k, G.x0, wz(900) + gap, G.x0, G.z1);
  // East edge (x = G.x1): gates at wz(250), wz(1000)
  perimeterFenceRun(k, G.x1, G.z0, G.x1, wz(250) - gap);
  perimeterFenceRun(k, G.x1, wz(250) + gap, G.x1, wz(1000) - gap);
  perimeterFenceRun(k, G.x1, wz(1000) + gap, G.x1, G.z1);

  // 6. All 8 big neon area signs (single batched 'neon' atlas draw call!)
  for (const s of PROVING_AREA_SIGNS) {
    placeNeonSign(k, {
      title: s.title,
      subtitle: s.subtitle,
      color: s.color,
      x: s.x,
      z: s.z,
      bottomY: s.bottomY,
      width: s.width,
      height: s.height,
      yaw: s.yaw,
      mount: s.mount,
      doubleSided: s.doubleSided,
      glowRadius: 34,
    });
  }

  // 7. Flush color-coded emissive zone corner brackets so all 8 zones read cleanly from 150-250 m night altitude (0 extra draw calls)
  const g = k.geo;
  const ZONE_BEACON: Readonly<Record<string, readonly ['emissiveCyan' | 'emissiveOrange' | 'emissiveWhite' | 'emissiveMagenta' | 'emissiveRed', readonly [number, number, number]]>> = {
    hub: ['emissiveCyan', [0.30, 0.94, 1.0]],
    bombing_range: ['emissiveOrange', [1.0, 0.68, 0.24]],
    airfield: ['emissiveCyan', [0.42, 0.78, 1.0]],
    helipad: ['emissiveCyan', [0.36, 0.86, 1.0]],
    observation_bunker: ['emissiveCyan', [0.52, 0.88, 1.0]],
    driving_course: ['emissiveWhite', [0.24, 1.0, 0.54]],
    parkour: ['emissiveMagenta', [0.80, 0.42, 1.0]],
    shooting_range: ['emissiveRed', [1.0, 0.28, 0.26]],
  };
  const arm = 7.5;
  const thick = 0.65;
  for (const z of PROVING_ZONES) {
    const style = ZONE_BEACON[z.id];
    if (!style) continue;
    const [mat, rgb] = style;
    const r = z.rect;
    g.use(mat).tint(rgb[0], rgb[1], rgb[2]);
    for (const [cx, sx] of [[r.x0 + 1.2, 1], [r.x1 - 1.2, -1]] as const) {
      for (const [cz, sz] of [[r.z0 + 1.2, 1], [r.z1 - 1.2, -1]] as const) {
        g.box(cx + sx * (arm / 2), LAYER.mark + 0.012, cz, arm / 2, 0.004, thick / 2, FACE.py);
        g.box(cx, LAYER.mark + 0.012, cz + sz * (arm / 2), thick / 2, 0.004, arm / 2, FACE.py);
      }
    }
  }
  g.tint(1);

  void spec;
}

function finalizeSpec(spec: MapSpec): void {
  // 8 strictly disjoint map zones
  for (const z of PROVING_ZONES) {
    spec.zone(z.id, z.name, z.rect.x0, z.y0, z.rect.z0, z.rect.x1, z.y1, z.rect.z1);
  }

  // Player spawns: Hub primary spawn facing north + secondary viewpoints
  spec.playerSpawns.push(
    { position: new THREE.Vector3(PROVING_PLAYER_SPAWN[0], 0.1, PROVING_PLAYER_SPAWN[2]), yaw: PROVING_PLAYER_YAW },
    { position: new THREE.Vector3(wx(256), 0.1, wz(601)), yaw: 0 },
    { position: new THREE.Vector3(wx(369), 0.1, wz(786)), yaw: Math.PI / 2 },
    { position: new THREE.Vector3(wx(772), 0.1, wz(740)), yaw: -Math.PI / 2 },
    { position: new THREE.Vector3(wx(522), 0.1, wz(868)), yaw: Math.PI },
  );

  // 8 survival gates exported as ground wave spawn points + high-altitude air spawns for flying wave enemies
  const groundSpawns: SpawnPoint[] = PROVING_SURVIVAL_GATES.map(gate => ({
    position: new THREE.Vector3(gate.spawn[0], 0.1, gate.spawn[2]),
    zone: gate.zone,
    kind: 'ground',
  }));
  const airSpawns: SpawnPoint[] = [
    { position: new THREE.Vector3(wx(300), 75, wz(-60)), zone: 'bombing_range', kind: 'air' },
    { position: new THREE.Vector3(wx(800), 75, wz(-60)), zone: 'bombing_range', kind: 'air' },
    { position: new THREE.Vector3(wx(-60), 75, wz(590)), zone: 'airfield', kind: 'air' },
    { position: new THREE.Vector3(wx(1160), 75, wz(590)), zone: 'parkour', kind: 'air' },
  ];
  spec.spawns = [...groundSpawns, ...airSpawns];
  for (const s of groundSpawns) spec.gate(s.zone, s.position.x, s.position.y, s.position.z);

  // Named camera views for automated screenshots & inspection
  const eye = 1.65;
  spec.view('overview', 0, 820, 560, 0, 0, -20);
  spec.view('hub', wx(520), eye, wz(722), wx(530), 12, wz(628));
  spec.view('bombing', wx(550), eye + 1.2, wz(426), wx(550), 2, wz(210));
  spec.view('airfield', wx(350), eye + 1.2, wz(548), wx(180), 8, wz(515));
  spec.view('helipad', wx(721), eye + 1.0, wz(594), wx(721), 4, wz(510));
  spec.view('bunker', wx(932), eye, wz(463), wx(750), 2, wz(230));
  spec.view('driving', wx(360), eye + 1.2, wz(852), wx(210), 4, wz(810));
  spec.view('parkour', wx(748), eye + 1.0, wz(714), wx(940), 6, wz(740));
  spec.view('range', wx(512), eye + 0.5, wz(962), wx(760), 4, wz(1025));
  // Far-distance night sign legibility views (>= 165 m from each sign!)
  spec.view('sign_hub_far', wx(530), eye + 2.0, wz(808), wx(530), 18, wz(628)); // 180 m south of THE SANDBOX sign
  spec.view('sign_driving_far', wx(586), eye + 2.0, wz(762), wx(406), 15, wz(762)); // 180 m east of DRIVING COURSE sign
  spec.view('sign_range_far', wx(590), eye + 2.0, wz(654), wx(590), 15, wz(834)); // 180 m north of SHOOTING RANGE sign
}

export const PROVING_STAGES = [
  {
    label: 'Grading the proving ground',
    run: (k: Kit, spec: MapSpec) => {
      STAGES_BUILT.add(spec);
      stageGroundAndHorizon(k, spec);
    },
  },
  { label: 'Marking the Bombing Range', run: buildBombingRange },
  { label: 'Paving the Airfield & Hangar', run: buildAirfield },
  { label: 'Lighting the Helipad & Bunker', run: (k: Kit, spec: MapSpec) => { buildHelipad(k, spec); buildObservationBunker(k, spec); } },
  { label: 'Building the Hub & Parkour', run: (k: Kit, spec: MapSpec) => { buildHub(k, spec); buildParkour(k, spec); } },
  { label: 'Sculpting the Driving Course', run: buildDrivingCourse },
  { label: 'Armoring the Shooting Range', run: (k: Kit, spec: MapSpec) => { buildMidBerm(k, spec); buildShootingRange(k, spec); } },
  { label: 'Installing roads, kiosks & neon signs', run: stageRoadsAndInfrastructure },
] as const;

export function authorProvingGround(k: Kit, spec: MapSpec): void {
  if (!STAGES_BUILT.has(spec)) {
    for (const s of PROVING_STAGES) s.run(k, spec);
  }
  finalizeSpec(spec);
}
