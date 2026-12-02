/**
 * The Abattoir (`abattoir`): a hyper-tight indoor CQB plant for ARBITRATION. No vehicles and no sky: every call-in that
 * needs one stays home. plan.ts draws it; build.ts raises it; this file furnishes and lights it. PVP spawns and pickups
 * are in ../pvpLayouts.ts.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { signPanel } from '../../kit/props';
import { signId } from '../../kit/signs';
import type { MapSpec } from '../spec';
import { authorStructure, BLUE, RED } from './build';
import { ABATTOIR_BOUNDS, type Block, BLOCKS, CEIL, CORE_X, HALF, KILLBOX_Z, LV, SPACES, SPAWN_Z, TRENCH } from './plan';

function block(k: Kit, spec: MapSpec, b: Block): void {
  const g = k.geo;
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2;
  const h = b.y1 - b.y0, y = b.y0;
  k.collide(cx, y + h / 2, cz, hx, h / 2, hz, b.kind === 'pallet' || b.kind === 'crate' ? 'concrete' : 'metal');
  spec.plan?.blocks.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
  switch (b.kind) {
    case 'table': {
      // Stainless: a top with a raised lip, four legs and a shelf.
      g.use('steel').tint(0.78, 0.84, 0.92).bevel(cx, y + h - 0.035, cz, hx, 0.035, hz, 0.012);
      g.bevel(cx, y + h + 0.02, cz - hz + 0.02, hx, 0.03, 0.02, 0.008);
      g.use('steel').tint(0.6, 0.66, 0.74).bevel(cx, y + 0.24, cz, hx - 0.08, 0.02, hz - 0.08, 0.008);
      g.use('steelDark').tint(0.56, 0.6, 0.68);
      for (const sx of [1, -1]) for (const sz of [1, -1]) g.box(cx + sx * (hx - 0.06), y + (h - 0.07) / 2, cz + sz * (hz - 0.06), 0.03, (h - 0.07) / 2, 0.03, FACE.sides);
      break;
    }
    case 'crate': {
      // A steel tote, ribbed, with a yellow lid edge so the vault reads from across the floor.
      g.use('panel').tint(0.42, 0.5, 0.58).bevel(cx, y + h / 2, cz, hx - 0.02, h / 2 - 0.01, hz - 0.02, 0.05);
      g.use('steelDark').tint(0.4, 0.44, 0.5);
      for (let u = -hx + 0.3; u < hx - 0.1; u += 0.5) {
        g.box(cx + u, y + h / 2, cz + hz - 0.005, 0.045, h / 2 - 0.12, 0.02, FACE.all);
        g.box(cx + u, y + h / 2, cz - hz + 0.005, 0.045, h / 2 - 0.12, 0.02, FACE.all);
      }
      g.bevel(cx, y + h - 0.05, cz, hx, 0.05, hz, 0.02);
      g.use('hazard').tint(0.85).box(cx, y + h - 0.16, cz, hx + 0.004, 0.05, hz + 0.004, FACE.sides);
      break;
    }
    case 'rack': {
      // Shelving: four uprights, three shelves and cartons on them.
      const longX = hx > hz;
      g.use('steelDark').tint(0.5, 0.55, 0.62);
      for (const sx of [1, -1]) for (const sz of [1, -1]) g.box(cx + sx * (hx - 0.04), y + h / 2, cz + sz * (hz - 0.04), 0.035, h / 2, 0.035, FACE.sides | FACE.py);
      for (const v of [0.3, 1.0, 1.7]) {
        g.use('steel').tint(0.6, 0.66, 0.74).bevel(cx, y + v, cz, hx, 0.025, hz, 0.008);
        g.use('paintWhite').tint(0.86, 0.9, 0.94);
        const len = (longX ? hx : hz) * 2;
        for (let u = -len / 2 + 0.45; u < len / 2 - 0.3; u += 0.8) {
          const s = 0.22 + k.rng() * 0.08;
          if (longX) g.bevel(cx + u, y + v + 0.025 + s, cz, 0.3, s, hz - 0.14, 0.015);
          else g.bevel(cx, y + v + 0.025 + s, cz + u, hx - 0.14, s, 0.3, 0.015);
        }
      }
      break;
    }
    case 'pallet': {
      g.use('plywood').tint(0.56, 0.44, 0.3).bevel(cx, y + 0.07, cz, hx, 0.07, hz, 0.012);
      g.use('paintWhite').tint(0.8, 0.84, 0.88).bevel(cx, y + 0.14 + (h - 0.14) / 2, cz, hx - 0.08, (h - 0.14) / 2, hz - 0.08, 0.03);
      g.use('steelDark').tint(0.26, 0.3, 0.36);
      g.box(cx, y + h * 0.55, cz, hx - 0.07, 0.03, hz - 0.07, FACE.sides);
      g.box(cx, y + h * 0.3, cz, hx - 0.07, 0.03, hz - 0.07, FACE.sides);
      break;
    }
    case 'tank': {
      // A stainless vat: banded sides, a rim, a gauge with one thin light.
      g.use('steel').tint(0.66, 0.72, 0.8).bevel(cx, y + h / 2, cz, hx - 0.03, h / 2, hz - 0.03, 0.14);
      g.use('steelDark').tint(0.44, 0.48, 0.56);
      for (const v of [0.25, h * 0.5, h - 0.25]) g.bevel(cx, y + v, cz, hx, 0.06, hz, 0.03);
      g.use('steel').tint(0.5, 0.55, 0.62).bevel(cx, y + 0.07, cz, hx + 0.05, 0.07, hz + 0.05, 0.03);
      if (hx > 1) {
        g.use('steelDark').tint(0.2).bevel(cx - hx - 0.02, y + 1.5, cz, 0.03, 0.26, 0.2, 0.01);
        g.use('emissiveOrange').box(cx - hx - 0.055, y + 1.5, cz, 0.004, 0.03, 0.14, FACE.nx);
      }
      break;
    }
    default: {
      // Plant: a housing on a plinth, cooling fins down both long sides, a hazard band and a status line.
      const pump = b.kind === 'pump';
      g.use('concreteDark').tint(0.5).bevel(cx, y + 0.12, cz, hx, 0.12, hz, 0.04);
      g.use('panel').tint(pump ? 0.3 : 0.62, pump ? 0.36 : 0.72, pump ? 0.42 : 0.84).bevel(cx, y + 0.24 + (h - 0.24) / 2, cz, hx - 0.08, (h - 0.24) / 2, hz - 0.08, 0.08);
      g.use('steelDark').tint(0.36, 0.4, 0.46);
      for (let u = -hz + 0.35; u < hz - 0.2; u += 0.3) {
        for (const s of [1, -1]) g.box(cx + s * (hx - 0.05), y + h * 0.55, cz + u, 0.05, h * 0.28, 0.03, FACE.all);
      }
      g.use('hazard').tint(0.8).box(cx, y + 0.5, cz, hx - 0.07, 0.09, hz - 0.07, FACE.sides);
      g.use(pump ? 'emissiveOrange' : 'emissiveCyan').box(cx, y + h - 0.3, cz, hx - 0.07, 0.02, hz - 0.07, FACE.sides);
      break;
    }
  }
  g.tint(1);
}

/** Painted lines and drains: the floor says where the work was done. */
function floorMarks(k: Kit): void {
  const g = k.geo;
  const line = (x0: number, z0: number, x1: number, z1: number, mat: 'paintYellow' | 'paintRed' | 'paintWhite' | 'grate' | 'hazard', tint = 0.8) => {
    g.use(mat).tint(tint).box((x0 + x1) / 2, 0.012, (z0 + z1) / 2, (x1 - x0) / 2, 0.001, (z1 - z0) / 2, FACE.py);
  };
  // Killbox: a walkway box round the floor, two drains, and the centre line under the bridge.
  const a = CORE_X - 1.2, c = KILLBOX_Z - 1.2;
  line(-a, -c, a, -c + 0.12, 'paintYellow');
  line(-a, c - 0.12, a, c, 'paintYellow');
  line(-a, -c, -a + 0.12, c, 'paintYellow');
  line(a - 0.12, -c, a, c, 'paintYellow');
  line(-10, -6.9, 10, -6.5, 'grate', 0.7);
  line(-10, 6.5, 10, 6.9, 'grate', 0.7);
  line(-CORE_X, -0.08, CORE_X, 0.08, 'paintWhite', 0.7);
  // The halves: a red bar inside every northern threshold of the floor, a blue one inside every southern.
  g.use(RED).tint(1).box(8, 0.014, -KILLBOX_Z + 0.5, 1.4, 0.001, 0.05, FACE.py);
  g.use(BLUE).box(8, 0.014, KILLBOX_Z - 0.5, 1.4, 0.001, 0.05, FACE.py);
  // Loading bay: bay lines and hazard hatching at the shutters. Coldroom: one blue-white keep-clear box.
  for (const x of [-12, -6, 0, 6, 12]) line(x - 0.06, SPAWN_Z + 3.4, x + 0.06, HALF.z - 0.4, 'paintYellow');
  line(-15, HALF.z - 1.1, 15, HALF.z - 0.6, 'hazard', 0.75);
  line(-15, -HALF.z + 0.6, 15, -HALF.z + 0.72, 'paintWhite', 0.8);
  line(-15, -SPAWN_Z - 0.72, 15, -SPAWN_Z - 0.6, 'paintWhite', 0.8);
  // Trench walkways.
  line(TRENCH.x1 + 0.6, -HALF.z + 1, TRENCH.x1 + 0.72, HALF.z - 1, 'paintYellow', 0.6);
  g.tint(1);
}

/** Roller shutters on the loading bay's back wall, and the coldroom's hook rails. */
function spawnRooms(k: Kit): void {
  const g = k.geo;
  for (const x of [-9, 0, 9]) {
    // Shutter: slats in a steel frame with a hazard foot. It does not open: the lorries are not coming.
    g.use('steelDark').tint(0.4, 0.44, 0.5).bevel(x, 1.75, HALF.z - 0.06, 2.3, 1.75, 0.06, 0.02);
    g.use('steel').tint(0.56, 0.6, 0.66);
    for (let v = 0.25; v < 3.3; v += 0.22) g.box(x, v, HALF.z - 0.13, 2.1, 0.09, 0.012, FACE.nz | FACE.py);
    g.use('hazard').tint(0.8).box(x, 0.14, HALF.z - 0.15, 2.1, 0.1, 0.004, FACE.nz);
    g.use(BLUE).box(x, 3.62, HALF.z - 0.13, 1.6, 0.02, 0.01, FACE.nz);
  }
  // Coldroom: two rails of hooks under the ceiling and the evaporator on the back wall.
  for (const z of [-27.5, -24]) {
    g.use('steelDark').tint(0.5).box(0, CEIL.low - 0.5, z, 15, 0.04, 0.04, FACE.all);
    g.use('steel').tint(0.6, 0.66, 0.74);
    for (let x = -14; x <= 14; x += 1.4) {
      g.box(x, CEIL.low - 0.85, z, 0.012, 0.32, 0.012, FACE.sides);
      g.bevel(x, CEIL.low - 1.2, z, 0.04, 0.05, 0.015, 0.008);
    }
  }
  for (const x of [-11, 11]) {
    g.use('panel').tint(0.7, 0.8, 0.9).bevel(x, 3.5, -HALF.z + 0.4, 2.2, 0.5, 0.4, 0.06);
    g.use('steelDark').tint(0.3);
    for (let u = -1.9; u <= 1.9; u += 0.24) g.box(x + u, 3.5, -HALF.z + 0.81, 0.03, 0.36, 0.01, FACE.pz);
    g.use(RED).box(x, 2.94, -HALF.z + 0.6, 1.8, 0.015, 0.01, FACE.pz | FACE.ny);
  }
  g.tint(1);
  signPanel(k, 0, 3.7, -HALF.z + 0.14, 0, 3.4, 0.7, signId('NO ENTRY'));
  signPanel(k, 0, 4.05, HALF.z - 0.14, Math.PI, 3.2, 0.5, signId('LOADING'));
  signPanel(k, -8, 3.9, -KILLBOX_Z + 0.14, 0, 3.6, 0.6, signId('BREAKAGES ARE ITEMISED'), false);
  signPanel(k, 8, 3.9, KILLBOX_Z - 0.14, Math.PI, 3.6, 0.6, signId('COMPLIANCE IS MANDATORY'), false);
  signPanel(k, -CORE_X - 1.14, 3.7, 0, -Math.PI / 2, 2.6, 0.6, signId('COOLANT'), false);
  signPanel(k, CORE_X + 1.14, 3.7, 0, Math.PI / 2, 2.6, 0.6, signId('CRUSH ZONE'), false);
}

/** Cold fluorescent strips everywhere; sodium work-lamps down the trench and over the loading bay. */
function lights(k: Kit): void {
  const low = CEIL.low - 0.04, high = CEIL.high - 0.9;
  // Killbox: six strips hung below the gantry.
  for (const x of [-10, 0, 10]) for (const z of [-8, 8]) {
    k.geo.use('steelDark').tint(0.5);
    for (const u of [-1.2, 1.2]) k.geo.box(x + u, high + 0.45, z, 0.012, 0.45, 0.012, FACE.sides);
    k.geo.tint(1);
    k.lampBar(x, high - 0.1, z, 0, 3, 'white', 60, 17);
  }
  // Spawn rooms and the bands.
  for (const x of [-9, 0, 9]) {
    k.lampBar(x, low, -25.5, 0, 2.6, 'white', 44, 13);
    k.lampBar(x, low, 25.5, 0, 2.6, 'orange', 30, 13);
  }
  for (const x of [-8, 8]) {
    k.lampBar(x, low, -17.5, 0, 2.4, 'white', 26, 10);
    k.lampBar(x, low, 17.5, 0, 2.4, 'white', 26, 10);
  }
  // Freezer wing: cyan-white down the corridor, one dim strip a locker.
  for (const z of [-24, -15, -5, 5, 15, 24]) k.lampBar(-22.5, low, z, Math.PI / 2, 2.2, 'white', 30, 12);
  for (const z of [-19, 0, 19]) k.lampBar(-32.5, low, z, Math.PI / 2, 1.6, 'cyan', 16, 8);
  // Trench: sodium, low on the wall over the channel.
  for (const z of [-25, -15, -6, 6, 15, 25]) k.lampBar((TRENCH.x0 + TRENCH.x1) / 2, low, z, Math.PI / 2, 2, 'orange', 30, 13);
  for (const z of [-20, 0, 20]) k.lampBar(33, low, z, Math.PI / 2, 1.6, 'white', 16, 9);
}

export const ABATTOIR_STAGES = [
  {
    label: 'Pouring the kill floor',
    run: (k: Kit, spec: MapSpec) => {
      spec.reactor = null;
      spec.plan = {
        fills: SPACES.map(s => ({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, rgb: s.rgb, label: s.name })),
        walls: [], blocks: [], decks: [], gates: [], doors: [],
      };
      authorStructure(k, spec);
    },
  },
  {
    label: 'Hosing down the tables',
    run: (k: Kit, spec: MapSpec) => {
      for (const b of BLOCKS) block(k, spec, b);
      floorMarks(k);
      spawnRooms(k);
      lights(k);
    },
  },
] as const;

/** Enemy entrances for any mode that is not PVP: the ends of both flanks and the back of both spawn rooms. */
const GROUND: readonly (readonly [number, number, string])[] = [
  [-22, -28, 'transit-freezer'], [-22, 28, 'transit-freezer'], [32, -27, 'transit-trench'], [32, 27, 'transit-trench'],
  [-13, -28, 'refinery-coldroom'], [13, -28, 'refinery-coldroom'], [-13, 28, 'refinery-loading'], [13, 28, 'refinery-loading'],
];

export function authorAbattoir(_k: Kit, spec: MapSpec): void {
  for (const s of SPACES) spec.zone(s.id, s.name, s.x0, -4, s.z0, s.x1, CEIL.high + 1, s.z1);
  spec.zone('refinery-plant', 'THE ABATTOIR', ABATTOIR_BOUNDS.x0, ABATTOIR_BOUNDS.y0, ABATTOIR_BOUNDS.z0, ABATTOIR_BOUNDS.x1, ABATTOIR_BOUNDS.y1, ABATTOIR_BOUNDS.z1);

  spec.playerSpawns.push({ position: new THREE.Vector3(-3, 0.1, 6), yaw: 0 });
  spec.playerSpawns.push({ position: new THREE.Vector3(3, 0.1, 6), yaw: 0 });
  const ground: SpawnPoint[] = GROUND.map(([x, z, zone]) => ({ position: new THREE.Vector3(x, 0.1, z), zone, kind: 'ground' }));
  spec.spawns = ground;
  for (const [x, z, zone] of GROUND) spec.gate(zone, x, 0.1, z);

  spec.pickup(0, 0, 10);
  spec.pickup(0, 0, -10);
  spec.pickup(0, LV.bridge, 0);
  spec.pickup(-22.5, 0, 0);
  spec.pickup(19, 0, 0);
  spec.pickup(-32.5, 0, -19);
  spec.pickup(-32.5, 0, 19);
  spec.pickup(25, LV.trench, 9);
  spec.pickup(25, LV.trench, -9);

  const eye = 1.62;
  const look = (name: string, x: number, y: number, z: number, lx: number, ly: number, lz: number) => spec.view(name, x, y + eye, z, lx, ly, lz);
  look('killbox', -14, 0, 12, 10, 2.4, -8);
  look('killboxNorth', 12, 0, -12, -10, 2.6, 6);
  look('bridge', -14, LV.bridge, 0, 14, LV.bridge + 0.8, 0);
  look('bridgeDown', 2, LV.bridge, 1, 12, 0.4, -10);
  look('stairs', -8, 0, 10, -12.5, 3, 1);
  look('coldroom', 14, 0, -22.5, -12, 1.6, -28);
  look('loading', 14, 0, 22.5, -12, 1.6, 28);
  look('chill', -14, 0, -17.5, 14, 1.4, -17.5);
  look('freezer', -22, 0, -28, -22, 1.4, -6);
  look('freezerMid', -19, 0, 8, -26, 1.4, -8);
  look('locker', -34, 0, -22, -30, 1.4, -12);
  look('trench', 27.6, LV.trench, 17.5, 24, -0.6, -10);
  look('trenchWalk', 19, 0, 10, 19, 1.4, -11);
  look('window', -19, 0, -8.5, 0, 1.6, -6);
  spec.view('cutaway', 0, 30, 34, 0, 0, 2);
}

export {
  ABATTOIR_ATMOSPHERE, ABATTOIR_BOUNDS, ABATTOIR_HUB, ABATTOIR_LEVELS, ABATTOIR_LIGHT_BOUNDS, ABATTOIR_LIGHT_CELL,
} from './plan';
