/** Finishing pass on Holdfast. Dock traffic is marked in cyan, the town and
 * the salt line in amber. The same signs have to work in both directions. */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { floorStencil, stencil, type StencilName } from '../../kit/stencil';
import { wallLamp } from '../../kit/props';
import { coffee, drain, firePoint, papers } from '../outpost/fittings';
import { Site } from '../outpost/site';
import type { MapSpec } from '../spec';
import { AISLE, BREACH, LEVEL, LZ, QUAY_CRANE, type Rgb, SLIP, SLIP_RAMPS, SQUARE, TRENCH, WANTED_PLACES } from './plan';

const AMBER: Rgb = [1, 0.64, 0.12], AQUA: Rgb = [0.16, 0.93, 1], IVORY: Rgb = [0.96, 0.92, 0.78];
const EAST = -Math.PI / 2, WEST = Math.PI / 2;

const INK: Rgb = [0.042, 0.18, 0.19], SUN: Rgb = [0.97, 0.64, 0.16];

/** Bolted enamel signs share the faded paint atlas with freight markings.
 * Only turns get arrows. Dock services use yellow safety plates. */
function enamel(k: Kit, x: number, y: number, z: number, yaw: number, w: number,
  name: StencilName, arrow: number, posts = false, warning = false): void {
  const g = k.geo, h = w * 0.228;
  k.push(x, 0, z, yaw);
  if (posts) for (const s of [-1, 1]) {
    g.use('steelDark').box(w * 0.36 * s, y / 2, -0.113, 0.057, y / 2, 0.059);
    g.use('rust').box(w * 0.36 * s, 0.23, -0.113, 0.115, 0.23, 0.097);
  }
  g.use('steelDark').bevel(0, y, -0.045, w / 2, h / 2, 0.045, 0.036);
  g.use('paintWhite').tint(...(warning ? SUN : INK)).box(0, y, 0, w / 2 - 0.025, h / 2 - 0.023, 0.007, FACE.pz);
  const paint = warning ? INK : IVORY;
  for (const s of [-1, 1]) {
    g.tint(...paint).box(0, y + s * h * 0.398, 0.012, w / 2 - 0.074, 0.012, 0.003, FACE.pz);
    for (const u of [-1, 1]) {
      g.tint(0.47).cyl(s * (w / 2 - 0.075), y + u * h * 0.274, 0,
        s * (w / 2 - 0.075), y + u * h * 0.274, 0.026, 0.025, 0.025, 6);
    }
  }
  g.tint(1);
  if (arrow) {
    const side = Math.sign(arrow);
    g.push(side * w * 0.352, y, 0.015, 0, -arrow);
    stencil(k, 'ARROW', 0, 0, 0, h * 0.71, paint);
    g.pop();
  }
  stencil(k, name, -Math.sign(arrow) * w * 0.093, y, 0.021, h * (arrow ? 0.49 : 0.57), paint);
  k.pop();
}

function notices(k: Kit): void {
  for (const { at: [x, y, z], yaw } of WANTED_PLACES) {
    k.push(x, y, z, yaw);
    const g = k.geo;
    for (const s of [-1, 1]) g.use('steelDark').box(s * 0.56, -0.8, -0.1, 0.055, 0.96, 0.06);
    g.use('plywood').box(0, 0, -0.06, 0.67, 0.91, 0.047);
    g.use('steelDark').box(0, 0.95, 0, 0.71, 0.055, 0.17);
    g.use('emissiveWhite').box(0, 0.9, 0.11, 0.42, 0.02, 0.033);
    k.light(0, 0.34, 0.92, 0xffe7b6, 6, 4);
    k.pop();
  }
}

/** The lit landing circle is also the squad's compass on foot. */
function landing(s: Site): void {
  const { k, spec } = s, g = k.geo;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, x = LZ.x + Math.cos(a) * LZ.radius, z = LZ.z + Math.sin(a) * LZ.radius;
    g.use('steelDark').box(x, 0.18, z, 0.17, 0.034, 0.12);
    g.use(i % 6 ? 'emissiveOrange' : 'emissiveCyan').box(x, 0.24, z, 0.12, 0.042, 0.07);
    if (i % 6 === 0) k.light(x, 1, z, 'cyan', 9, 7);
  }
  floorStencil(k, '1', 39, 101.6, 0, 2.2, IVORY);
  floorStencil(k, '4', 41, 101.6, 0, 2.2, IVORY);
  // Plank duckboards, ribs, lamps and abandoned field cases in the zig-zag.
  for (let i = 1; i < TRENCH.length; i++) {
    const [x, z] = TRENCH[i - 1]!, [u, v] = TRENCH[i]!;
    k.along(x, 0, z, u, 0, v, len => {
      for (let n = -8; n <= 8; n++) {
        g.use('plywood').tint(0.52 + Math.cos(n) * 0.12).box(len / 2 + n * 0.36, 0.025, 0, 0.157, 0.02, 0.85 + Math.cos(n * 3) * 0.05, FACE.noBottom);
      }
      g.tint(1);
      for (const side of [-1, 1]) {
        for (let j = -2; j <= 2; j++) g.use('plywood').box(len / 2 + j * 1.16, 0.64, side * 1.23, 0.08, 0.64, 0.088);
        for (const y of [0.24, 0.92]) g.use('steelDark').box(len / 2, y, side * 1.17, 2.5, 0.066, 0.047);
      }
      wallLamp(k, len / 2, 0.65, -1.2, 0, 'orange', 8, 6);
    });
  }
  for (const [x, z] of [[33, 83.3], [55, 80], [42, 72], [81, 74.5], [75.7, 54.5], [98.2, 53.5]]) {
    spec.breakable('fieldCase', x, 0, z, 0.25);
    spec.breakable('carton', x + 1.08, 0, z - 0.27, -0.42);
    papers(s, x - 0.6, 0.01, z + 0.42);
  }
  // Visible over the shoulder of the squad at night, even after the wall falls.
  for (const side of [-1, 1]) {
    const x = BREACH.x + side * 2.55;
    for (const z of [53, 54.5, 56]) g.use('emissiveOrange').box(x, 0.049, z, 0.1, 0.025, 0.18);
    k.light(x, 1.1, 52, 'orange', 15, 8);
    for (let i = 0; i < 8; i++) {
      const z = 51.3 + 2.1 * i;
      g.use('paintWhite').tint(...AMBER).box(70 + side * 2.4, 0.04, z, 0.09, 0.003, 0.73, FACE.py);
    }
    g.tint(1);
  }
  floorStencil(k, 'CHEVRON', BREACH.x, 54.3, 0, 2.9, AMBER, 0.042);
  floorStencil(k, 'GATE', 70, 61, 0, 1.46, IVORY, 0.04);
  floorStencil(k, 'ARROW', 70, 57.4, 0, 3, AMBER, 0.04);
}

/** Compass rose in the old pavement. Stone wedges, a brass rim and
 * four longer cardinal points. The north point leads into Crane Street. */
function compass(k: Kit): void {
  const g = k.geo;
  k.push(70, 0.034, 29);
  for (let i = 0; i < 48; i++) {
    k.push(0, 0, 0, i * Math.PI / 24);
    const side = Math.tan(Math.PI / 48);
    g.use('paintWhite').tint(i % 2 ? 0.72 : 0.92, 0.62, 0.31);
    g.quad(-side * 4.8, 0, -4.8, side * 4.8, 0, -4.8, side * 5.1, 0, -5.1, -side * 5.1, 0, -5.1);
    if (i % 3 === 0) {
      const r = i % 12 === 0 ? 4.56 : i % 6 === 0 ? 3.45 : 2.3;
      g.tint(0.14, 0.34, 0.38).tri(-0.36, 0, -1, 0, 0, -1, 0, 0, -r);
      g.tint(...(i === 0 ? AQUA : IVORY)).tri(0, 0, -1, 0.36, 0, -1, 0, 0, -r);
    }
    k.pop();
  }
  g.tint(1);
  k.pop();
}

function market(s: Site): void {
  const { k, spec } = s, g = k.geo;
  compass(k);
  // Food and cargo spill onto the ground. Nothing here sits on a removable counter.
  for (const [x, z, yaw] of [[61, 35, 0.7], [80, 35, -0.3], [76, 21, 0.5], [60.5, 21, -0.6], [78, 25.5, 1.1], [62, 29.6, 0.6]]) {
    spec.breakable('carton', x, 0.016, z, yaw);
    spec.breakable('meal', x + 0.86, 0.016, z - 0.24, -yaw);
    papers(s, x + 0.52, 0.023, z + 0.73, 0.55, 3);
  }
  spec.breakable('cooler', 78, 0.016, 34.9);
  spec.breakable('plant', 63.1, 0.016, 34.9);
  spec.breakable('plant', 77.9, 0.016, 20.4);
  // Ribbed festival lanterns on the two side strings. Keep the central view to the sky unobstructed.
  for (const x of [SQUARE.x0, SQUARE.x1]) {
    for (let i = 1; i < 8; i++) {
      const t = i / 8, z = SQUARE.z0 + (SQUARE.z1 - SQUARE.z0) * t;
      const y = 8.6 - 1.2 * 4 * t * (1 - t);
      g.use('steelDark').cyl(x, y, z, x, y - 1.02, z, 0.018, 0.018, 4);
      g.use('steelDark').cyl(x, y - 1.01, z, x, y - 0.44, z, 0.16, 0.16, 8);
      g.use(i % 2 ? 'emissiveOrange' : 'emissiveMagenta').lathe([0.12, 0, 0.23, 0.1, 0.23, 0.39, 0.12, 0.5], x, y - 0.98, z, 8, false);
      if (i % 2) k.light(x, 3.5, z, i % 4 === 1 ? 'orange' : 0xff6492, 30, 11);
    }
  }
  floorStencil(k, 'CHEVRON', 70, 39, 0, 2.4, AMBER, 0.036);
}

/** Road and rail edge lights lead around corners without a permanent one-way
 * arrow on streets that the player will later retrace in the Frame. */
function freight(s: Site): void {
  const { k, spec } = s, g = k.geo;
  const mid = (AISLE.x0 + AISLE.x1) / 2;
  for (const x of [AISLE.x0 - 0.22, AISLE.x1 + 0.22]) {
    g.use('steelDark').box(x, 4.46, 6.6, 0.08, 4.46, 0.08);
    g.use('emissiveCyan').box(x, 9, 6.6, 0.12, 0.12, 0.12);
  }
  g.use('steel').box(mid, 8.36, 6.6, 6.26, 0.16, 0.11);
  enamel(k, mid, 8.31, 6.75, 0, 5.25, 'BONDED QUAY', 0);
  enamel(k, mid, 8.31, 6.45, Math.PI, 5.25, 'SALT MARKET', 0);
  k.light(mid, 7.1, 7.1, 'cyan', 24, 14);
  for (const [x, z, yaw, length] of [
    [mid, -18, 0, 51], [79, -50, EAST, 136], [117.5, -15, 0, 58], [17, -76, 0, 36], [-3, -56, 0, 78],
  ]) {
    k.push(x, 0, z, yaw);
    for (const s of [-1, 1]) {
      const u = s * (x === mid ? 3.84 : 3.4);
      g.use('paintWhite').tint(...AMBER).box(u, 0.034, 0, 0.07, 0.003, length / 2, FACE.py);
      g.tint(1);
      for (let d = -length / 2 + 1; d < length / 2; d += 4.5) {
        g.use('steelDark').box(u, 0.054, d, 0.125, 0.018, 0.28);
        g.use('emissiveCyan').box(u, 0.081, d, 0.063, 0.01, 0.184);
      }
    }
    k.pop();
  }
  for (const [i, z] of [-1.5, -13.7, -25.9, -38.1].entries()) {
    k.push(AISLE.x1 - 0.11, 0, z, EAST);
    g.use('paintWhite').tint(0.055, 0.105, 0.139).box(0, 4, 0, 1.74, 1.17, 0.04);
    stencil(k, '0', -0.7, 4, 0.056, 2.18, IVORY);
    stencil(k, (['1', '2', '3', '4'] as const)[i]!, 0.7, 4, 0.056, 2.18, AMBER);
    wallLamp(k, -2.35, 3.3, 0, 0, 'cyan', 23, 12);
    k.pop();
  }
  // Cases, loose freight and fire points sit on the permanent sniper stack side.
  for (const z of [-3, -19, -39]) {
    spec.breakable('fieldCase', 61.65, 0, z, EAST);
    spec.breakable('carton', 61.62, 0, z - 1.18, EAST + 0.2);
    firePoint(s, 62.39, 1.35, z + 1.2, EAST);
  }
  floorStencil(k, 'CHEVRON', 64.4, 12, WEST, 2.5, AQUA, 0.035);
  floorStencil(k, '0', mid - 0.98, 1, 0, 3.3, IVORY);
  floorStencil(k, '4', mid + 0.98, 1, 0, 3.3, IVORY);
  floorStencil(k, 'ARROW', 32, 10.3, 0, 2.4, AMBER, 0.034);
  enamel(k, -3, 7.56, -31, Math.PI, 5.8, 'PANS ROAD', Math.PI / 2, true);
  floorStencil(k, 'WEIGHBRIDGE', -3, -28, Math.PI, 0.85, IVORY, 0.032);
  floorStencil(k, 'CHEVRON', -6, -20, WEST, 3.8, AMBER, 0.04);
  for (const z of [-24.6, -15.4]) {
    for (const x of [-9, -12, -15]) g.use('emissiveOrange').box(x, 0.06, z, 0.3, 0.055, 0.12);
    k.light(-11, 2, z, 'orange', 29, 13);
  }
}

/** Crane operator's station. All the pickups and the squad still fit on
 * the deck. Only the desk shares the fixed north rail's footprint. */
function quay(s: Site): void {
  const { k, spec } = s, g = k.geo;
  const { deck, stair, z0 } = QUAY_CRANE;
  // The fixed crew platform is the checkpoint. Keep braces within the
  // column heads so the open ground below and the stair landing stay clear.
  for (const edge of [z0 + 0.4, QUAY_CRANE.z1 - 0.4]) {
    g.use('steelDark').box(72, deck - 0.36, edge, 5.96, 0.22, 0.22);
    g.use('hazard').box(72, deck - 0.16, edge, 5.94, 0.08, 0.24);
    for (const side of [-1, 1]) {
      const u = 72 + 5.6 * side;
      g.use('steelDark').box(u, 0.29, edge, 0.48, 0.29, 0.48);
      g.use('hazard').box(u, 0.92, edge, 0.362, 0.26, 0.362, FACE.sides);
      g.use('steelDark').cyl(u, deck - 2.2, edge, u - side * 1.85, deck - 0.45, edge, 0.16, 0.16, 6);
      for (let j = 0; j < 4; j++) {
        const t = (j + 1) * 0.39;
        g.use('paintYellow').cyl(u - side * t, deck - 2.2 + t, edge, u - side * t, deck - 0.41, edge, 0.039, 0.039, 5);
      }
    }
    g.use('steelDark').box(72, deck + 3.06, edge, 6.05, 0.133, 0.14);
    for (const u of [68, 72, 76]) {
      g.use('steelDark').box(u, deck + 2.89, edge, 0.93, 0.079, 0.18);
      g.use('emissiveDim').box(u, deck + 2.81, edge, 0.78, 0.022, 0.091);
    }
  }
  for (let i = 0; i <= 10; i++) {
    const u = 66.4 + 1.12 * i;
    g.use('steelDark').box(u, deck + 3.11, -60.5, 0.067, 0.073, 3.55);
    g.use('steel').box(u, deck + 3.37, -60.5, 0.053, 0.056, 3.68);
    if (i % 2 === 0) g.use('steelDark').box(u, deck - 0.22, -60.5, 0.11, 0.14, 3.48);
  }
  // Catenary conduit under the eaves, slack between hangers.
  for (let i = 0; i < 36; ++i) {
    const h = (j: number) => deck + 3.06 - Math.abs(Math.sin(j * Math.PI / 12)) * 0.43;
    g.use('rubber').cyl(66.4 + i * 0.31, h(i), z0 + 0.59,
      66.4 + (i + 1) * 0.31, h(i + 1), z0 + 0.59, 0.037, 0.037, 5, false, false);
  }
  const z = z0 + 0.57, x = 71.35;
  g.use('paintYellow').box(x, deck + 0.45, z, 1.22, 0.45, 0.37);
  k.collide(x, deck + 0.45, z, 1.22, 0.45, 0.37, 'metal');
  g.use('steelDark').box(x, deck + 0.91, z, 1.29, 0.04, 0.41);
  for (const dx of [-0.78, 0, 0.78]) {
    g.use('panel').box(x + dx, deck + 0.47, z + 0.38, 0.37, 0.35, 0.01);
    g.use('steelDark').box(x + dx, deck + 0.71, z + 0.4, 0.18, 0.022, 0.022);
  }
  spec.breakable('monitor', x - 0.75, deck + 0.95, z, 0.12);
  spec.breakable('meal', x + 0.04, deck + 0.95, z + 0.06, -0.4);
  coffee(s, x + 0.8, deck + 0.95, z);
  papers(s, x - 0.17, deck + 0.95, z - 0.08, 0.14, 3);
  papers(s, x + 1.2, deck + 0.012, z + 0.95, 0.7);
  k.along(stair.foot, 0, stair.z, stair.top, deck, stair.z, len => {
    for (const side of [-1, 1]) {
      g.use('emissiveCyan').box(len / 2, -0.065, side * (stair.w / 2 + 0.14), len / 2, 0.024, 0.012);
      for (let t = 0.02; t < 1; t += 0.12) g.use('emissiveOrange').box(len * t, 0.11, side * (stair.w / 2 + 0.06), 0.13, 0.023, 0.05);
    }
  });
  enamel(k, 59.1, 1.36, -57.2, 0, 3.4, 'PORT CREW', Math.PI / 3, true);
  floorStencil(k, 'CHEVRON', 52, stair.z, EAST, 2, AQUA);
  k.light(stair.foot, 2.1, stair.z, 'cyan', 25, 11);
  k.light(66, deck - 1.7, -59, 'orange', 30, 14);
  drain(s, 78.8, 0.014, -50, WEST, 8.7);
  // Dockside and harbour wall fixtures are independent of the flak tower.
  for (const xx of [5, 44, 62, 96, 128]) {
    wallLamp(k, xx, 3.1, -104.98, 0, 'orange', 18, 11);
    firePoint(s, xx, 1.25, -104.95);
  }
  stencil(k, 'HARBOUR', 49.6, 2.2, -104.96, 1.16, IVORY);
}

/** The dock's basin is a single collision slab. Everything bolted to the walls
 * stays between the ramps and outside the space swept by a walking Frame. */
function basin(s: Site): void {
  const { k, spec } = s, g = k.geo, floor = LEVEL.slip;
  const { south, west, east } = SLIP_RAMPS;
  // Flush rails for the keel cradles, worn copper sockets and a painted
  // danger line. Stop before the slopes, leaving the centre for the Frame.
  for (const x of [103, 108.5, 127.5, 133]) {
    g.use('concreteDark').tint(0.28).box(x, floor + 0.006, -74.3, 0.32, 0.004, 16.35, FACE.py);
    g.use('steel').tint(0.83).box(x, floor + 0.016, -74.3, 0.073, 0.012, 16.31, FACE.noBottom);
    g.tint(1);
    for (let j = 0; j < 16; ++j) {
      const dz = -89.24 + j * 2;
      for (const side of [-1, 1]) {
        g.use('rust').box(x + side * 0.16, floor + 0.017, dz, 0.09, 0.013, 0.12, FACE.noBottom);
      }
      if (j % 2) g.use('paintYellow').tint(0.57).box(x + (x < 118 ? -0.54 : 0.54),
        floor + 0.014, dz, 0.068, 0.003, 1.25, FACE.py);
      g.tint(1);
    }
  }
  // The opposing lamps identify the side ramps from the centre of the hold.
  for (const [x, z, u, v, w, color] of [
    [west.top, -84, west.foot, -84, 12, 'emissiveOrange'],
    [east.top, -84, east.foot, -84, 12, 'emissiveOrange'],
    [118, south.top, 118, south.foot, 14, 'emissiveCyan'],
  ] as const) {
    k.along(x, 0, z, u, floor, v, len => {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const d = (i + 0.5) * len / 7, off = (w / 2 - 0.5) * side;
          g.use('steelDark').box(d, 0.016, off, 0.48, 0.018, 0.13);
          g.use(color).box(d, 0.043, off, 0.39, 0.012, 0.06);
        }
      }
    });
  }
  for (const side of [1, -1]) {
    const z = side > 0 ? SLIP.z0 : SLIP.z1, yaw = side > 0 ? 0 : Math.PI;
    for (const xx of [89, 104, 132, 147]) {
      k.push(xx, floor, z, yaw);
      // Yellow column guards, black marine fenders and graduated water gauges.
      g.use('paintYellow').box(0, 3.06, 0.13, 0.53, 2.92, 0.14);
      g.use('rubber').box(0, 2.86, 0.29, 0.39, 2.48, 0.13);
      for (let y = 0.8; y < 5.4; y += 0.72) g.use('steelDark').box(0, y, 0.38, 0.48, 0.05, 0.065);
      g.use('paintWhite').tint(...IVORY).box(-1, 3, 0.07, 0.22, 2.6, 0.025);
      g.tint(0.05);
      for (let i = 0; i < 26; i++) g.box(-0.85, 0.5 + i * 0.2, 0.103, i % 5 ? 0.074 : 0.156, 0.025, 0.002, FACE.pz);
      g.tint(1);
      wallLamp(k, 0, 5.7, 0.28, 0, side > 0 ? 'cyan' : 'orange', 18, 12);
      k.pop();
      spec.breakable('gasline', xx + 1.32 * side, floor, z + 0.3 * side, yaw);
    }
    for (const xx of [97, 139]) {
      k.push(xx, floor, z, yaw);
      g.use('paintWhite').tint(0.049, 0.21, 0.26).box(0, 3.15, 0.08, 3.45, 2.04, 0.024, FACE.pz);
      stencil(k, '0', -1.17, 3.15, 0.118, 3.8, IVORY);
      stencil(k, '2', 1.17, 3.15, 0.118, 3.8, IVORY);
      for (const dy of [1, 5.3]) g.use('hazard').box(0, dy, 0.082, 3.45, 0.11, 0.02, FACE.pz);
      k.pop();
      firePoint(s, xx + 4 * side, floor + 1.42, z + 0.05 * side, yaw);
      drain(s, xx, floor + 0.012, z + side * 2, 0, 14);
    }
  }
  // Cast wall lettering at the caisson. Keep the warning at driver height.
  stencil(k, 'SLIP 02', 118, -1.76, -91.92, 1.94, IVORY);
  enamel(k, 127.4, 1.93, -54.7, EAST * 0.5, 3.2, 'KEEP CLEAR', 0, true, true);
  for (const x of [108, 128]) {
    g.use('emissiveCyan').cyl(x, 0.735, -55.2, x, 0.83, -55.2, 0.19, 0.16, 8, false, true);
    k.light(x, 1.3, -55.8, 'cyan', 21, 10);
  }
  // Brine lines run along the unbroken strips, by the upper tide mark.
  for (const x of [SLIP.x0 + 0.23, SLIP.x1 - 0.23]) {
    for (const y of [-1.6, -2.1]) {
      g.use('rust').cyl(x, y, -77.6, x, y, -56.1, 0.135, 0.135, 8);
      for (let z = -77; z < -56; z += 3) g.use('steelDark').box(x, y, z, 0.24, 0.19, 0.08);
    }
  }
}

export function dressPort(k: Kit, spec: MapSpec): void {
  const site = new Site(k, spec);
  notices(k);
  landing(site);
  market(site);
  freight(site);
  quay(site);
  basin(site);
}
