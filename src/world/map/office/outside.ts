/** Everything outside the building: the ground, the plaza and street, the yard, the alley, the car park and the skybridge. */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { sign } from './props';
import { car } from './cars';
import { fitGarage } from './garage';
import { streetscape } from './streetscape';
import { Builder } from './build';
import { B, BRIDGE, CANOPY, CROSSINGS, FOUNTAIN, LV, PARK, rect, type Rect, type Rgb, SITE, STREET_Z, T_OUT } from './plan';

const PLAZA: Rgb = [0.62, 0.64, 0.68];
const PLAZA_DAY: Rgb = [0.76, 0.78, 0.81];
const RAW = { mat: 'concrete' as Mat, tint: [0.62, 0.62, 0.64] as Rgb };
const RAW_DAY = { mat: 'concrete' as Mat, tint: [0.76, 0.77, 0.79] as Rgb };

/** The outside on the minimap, under the rooms: where you are, at a glance. */
function chart(b: Builder): void {
  b.fill(rect(SITE.x0, STREET_Z, SITE.x1, SITE.z1), [0.22, 0.22, 0.26], 'STREET');
  b.fill(rect(SITE.x0, B.z1, SITE.x1, STREET_Z), [0.3, 0.42, 0.5], 'PLAZA');
  b.fill(rect(SITE.x0, B.z0, B.x0, B.z1), [0.42, 0.36, 0.26], 'YARD');
  b.fill(rect(SITE.x0, SITE.z0, SITE.x1, B.z0), [0.26, 0.28, 0.34], 'ALLEY');
  b.fill(rect(PARK.x0, PARK.z0, PARK.x1, PARK.z1), [0.36, 0.4, 0.3], 'CAR PARK');
}

function ground(b: Builder): void {
  // One collider under the whole site, so no sprint crosses a seam.
  b.solid(SITE.x0 - 4, -2, SITE.z0 - 4, SITE.x1 + 4, 0, SITE.z1 + 4);
  const f = (mat: Mat, tint: Rgb, r: Rect, step = 3) => b.finish(mat, tint, r, 0, step);
  const plaza = b.day ? PLAZA_DAY : PLAZA;
  f('asphalt', b.day ? [0.76, 0.77, 0.80] : [0.8, 0.8, 0.84], rect(SITE.x0, STREET_Z, SITE.x1, SITE.z1));
  f('tile', plaza, rect(SITE.x0, 20, SITE.x1, STREET_Z), 2);
  f('tile', plaza, rect(SITE.x0, B.z1, PARK.x0, 20), 2);
  f('concrete', b.day ? [0.72, 0.72, 0.73] : [0.6, 0.6, 0.6], rect(SITE.x0, B.z0, B.x0, B.z1));
  f('asphalt', b.day ? [0.74, 0.75, 0.78] : [0.66, 0.66, 0.7], rect(SITE.x0, SITE.z0, SITE.x1, B.z0));
  f('concrete', b.day ? [0.70, 0.71, 0.73] : [0.56, 0.56, 0.58], rect(B.x1, B.z0, PARK.x0, B.z1));
  f('concrete', b.day ? [0.68, 0.69, 0.71] : [0.5, 0.5, 0.52], rect(PARK.x0, PARK.z0, PARK.x1, PARK.z1));
  f('concrete', b.day ? [0.70, 0.71, 0.73] : [0.56, 0.56, 0.58], rect(PARK.x1, B.z0, SITE.x1, PARK.z1));
  const g = b.g;
  // The kerb, and lane lines on the road.
  g.use('concrete').tint(b.day ? 0.86 : 0.8).box((SITE.x0 + SITE.x1) / 2, 0.06, STREET_Z, (SITE.x1 - SITE.x0) / 2, 0.06, 0.15, FACE.py | FACE.pz | FACE.nz);
  g.use('paintWhite').tint(0.9, 0.86, 0.5);
  for (let x = SITE.x0 + 2; x < SITE.x1 - 2; x += 6) g.box(x, 0.011, 53, 1.5, 0.001, 0.08, FACE.py);
  g.tint(1);
}

/** Facades round the site that close it in, with invisible walls up to the sky above them. */
function boundary(b: Builder): void {
  const k = b.k, g = b.g;
  const block = (x0: number, z0: number, x1: number, z1: number, h: number, tint: Rgb, face: 'n' | 's' | 'e' | 'w') => {
    k.noClimb(() => b.solid(x0, 0, z0, x1, h, z1));
    const t: Rgb = b.day ? [Math.min(0.86, tint[0] + 0.22), Math.min(0.86, tint[1] + 0.22), Math.min(0.88, tint[2] + 0.22)] : tint;
    g.use('concrete').tint(t[0], t[1], t[2]).slab((x0 + x1) / 2, h / 2, (z0 + z1) / 2, (x1 - x0) / 2, h / 2, (z1 - z0) / 2, 4, FACE.sides | FACE.py);
    g.tint(1);
    // Rows of windows: some lit at night, cool reflective panes in daytime.
    const along = face === 'n' || face === 's';
    const len = along ? x1 - x0 : z1 - z0;
    // Work in facade coordinates. Glazing, reveals and cornices project into the street along local +Z.
    const yaw = { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[face];
    k.push(along ? (x0 + x1) / 2 : face === 'e' ? x0 : x1, 0,
      along ? face === 's' ? z0 : z1 : (z0 + z1) / 2, yaw);
    const edge = len / 2, ledge = b.day ? 0.79 : 0.58;
    g.use('concreteDark').tint(ledge).box(0, h - 0.13, 0.08, edge, 0.16, 0.32);
    g.use('steelDark').tint(0.75).box(0, 5.99, 0.12, edge, 0.1, 0.23);
    for (let u = -edge + 0.5; u < edge; u += 12) {
      g.use('plaster').tint(ledge).box(u, (h + 6) / 2, 0.05, 0.22, (h - 6) / 2, 0.19);
      g.use('steelDark').tint(0.6).box(u, h + 0.12, -1.66, 0.31, 0.18, 1.96);
    }
    for (let y = 4.2; y < h - 1; y += 3.4) {
      g.use('concreteDark').tint(ledge).box(0, y - 0.91, 0.052, edge, 0.084, 0.105, FACE.py | FACE.pz | FACE.ny);
      for (let u = 2; u < len - 1; u += 3) {
        const lit = k.rng();
        // The street and service fronts occupy the bottom storey.
        if (face === 's' && y < 6) continue;
        const x = u - edge;
        g.use('steelDark').tint(0.37).box(x, y, 0.014, 1.124, 0.85, 0.026, FACE.pz);
        if (b.day) {
          if (lit > 0.72) g.use('paintWhite').tint(0.60, 0.70, 0.80);
          else g.use('steelDark').tint(0.34, 0.44, 0.56);
        } else {
          g.use(lit > 0.68 ? 'emissiveDim' : 'steelDark').tint(0.5);
        }
        g.box(x, y, 0.044, 1.044, 0.758, 0.006, FACE.pz);
        g.use('steelDark').tint(0.72).box(x - 0.27, y, 0.071, 0.036, 0.8, 0.025, FACE.pz | FACE.px | FACE.nx);
        g.box(x, y + 0.38, 0.073, 1.05, 0.037, 0.026, FACE.pz | FACE.ny);
      }
    }
    k.pop();
    g.tint(1);
  };
  block(SITE.x0 - 4, SITE.z1, SITE.x1 + 4, SITE.z1 + 4, 16, [0.5, 0.48, 0.46], 's');
  block(SITE.x0 - 4, SITE.z0 - 4, SITE.x1 + 4, SITE.z0, 24, [0.46, 0.48, 0.5], 'n');
  block(SITE.x0 - 4, SITE.z0, SITE.x0, SITE.z1, 20, [0.5, 0.5, 0.5], 'w');
  block(SITE.x1, SITE.z0, SITE.x1 + 4, SITE.z1, 18, [0.48, 0.48, 0.52], 'e');
  // One lit shop in each pair. Keep both time settings on the same random sequence.
  for (let x = SITE.x0 + 8; x < SITE.x1 - 6; x += 14) {
    const glow = k.rng() > 0.5 ? 0xff5ad8 : 0xff9a4a;
    const power = k.rand(26, 32);
    if (!b.day && (x - SITE.x0 - 8) % 28 === 0) k.light(x, 3.5, SITE.z1 - 2.5, glow, power, 17);
  }
  // Over the facades, up to the sky: rocket jumps stay on the map.
  const top = 40, t = 2;
  k.containment((SITE.x0 + SITE.x1) / 2, top / 2, SITE.z1 + t, (SITE.x1 - SITE.x0) / 2 + 6, top / 2, t);
  k.containment((SITE.x0 + SITE.x1) / 2, top / 2, SITE.z0 - t, (SITE.x1 - SITE.x0) / 2 + 6, top / 2, t);
  k.containment(SITE.x0 - t, top / 2, (SITE.z0 + SITE.z1) / 2, t, top / 2, (SITE.z1 - SITE.z0) / 2 + 6);
  k.containment(SITE.x1 + t, top / 2, (SITE.z0 + SITE.z1) / 2, t, top / 2, (SITE.z1 - SITE.z0) / 2 + 6);
}

/** Towers on the skyline, far beyond the walls: no colliders, a few hundred triangles. */
function skyline(b: Builder): void {
  const g = b.g, k = b.k;
  // The city's ground out to the horizon, under the site's own finishes. paintWhite is not cut into chunks: one draw for all of this.
  const horizon: Rgb = b.day ? [0.46, 0.49, 0.53] : [0.05, 0.055, 0.065];
  g.use('paintWhite').tint(horizon[0], horizon[1], horizon[2]).gridStep(-320, -0.03, 320, 640, 0, 0, 0, 0, -640, 40);
  g.tint(1);
  const spots: [number, number, number, number, number][] = [
    [-150, -120, 30, 26, 120], [-60, -160, 34, 30, 160], [40, -150, 26, 26, 140], [140, -110, 30, 30, 110], [180, 10, 24, 30, 90],
    [150, 120, 30, 26, 130], [40, 170, 34, 30, 100], [-70, 150, 28, 28, 150], [-170, 60, 26, 30, 95], [-180, -40, 30, 24, 120],
  ];
  for (const [i, [x, z, w, d, h]] of spots.entries()) {
    if (b.day) g.use('paintWhite').tint(0.56, 0.61, 0.69).box(x, h / 2, z, w / 2, h / 2, d / 2, FACE.sides | FACE.py);
    else g.use('paintWhite').tint(0.05, 0.06, 0.08).box(x, h / 2, z, w / 2, h / 2, d / 2, FACE.sides | FACE.py);
    for (let y = 8; y < h - 4; y += 6) {
      if (k.rng() < 0.35) continue;
      const alt = k.rng() > 0.6;
      if (b.day) g.use('paintWhite').tint(alt ? 0.36 : 0.42, alt ? 0.45 : 0.51, alt ? 0.56 : 0.62);
      else g.use(alt ? 'emissiveDim' : 'screen').tint(1);
      g.box(x, y, z, w / 2 + 0.05, b.day ? 0.45 : 0.12, d / 2 + 0.05, FACE.sides);
    }
    // Stepped mechanical floors, vertical ribs and a parapet break up the skyline from the roofs.
    const top = 2 + i % 4 * 1.5;
    g.use('paintWhite').tint(b.day ? 0.48 : 0.08).box(x, h + top / 2, z, w * 0.32, top / 2, d * 0.32, FACE.sides | FACE.py);
    g.box(x, h - 0.73, z, w / 2 + 0.49, 0.73, d / 2 + 0.49);
    for (const s of [-1, 1]) {
      g.box(x + s * w * 0.38, h / 2, z, 0.49, h / 2, d / 2 + 0.27, FACE.nz | FACE.pz);
      g.box(x, h / 2, z + s * d * 0.38, w / 2 + 0.27, h / 2, 0.49, FACE.nx | FACE.px);
    }
    if (k.rng() > 0.4) {
      g.use(b.day ? 'steelDark' : 'emissiveRed').tint(b.day ? 0.45 : 1).box(x, h + top + 1, z, 0.4, 1, 0.4, FACE.all);
    }
  }
  g.tint(1);
}

function plaza(b: Builder): void {
  const g = b.g, k = b.k;
  // The entrance canopy on two posts: a ledge for the plaza climb.
  const C = CANOPY;
  b.box('steelDark', b.day ? [0.54, 0.58, 0.64] : [0.42, 0.46, 0.52], C.x0, C.top - 0.3, C.z0 + T_OUT / 2, C.x1, C.top, C.z1, 0.04, 'metal');
  if (b.day) g.use('paintWhite').tint(0.28, 0.58, 0.74);
  else g.use('emissiveCyan').tint(1);
  g.box((C.x0 + C.x1) / 2, C.top - 0.31, C.z1 - 0.1, (C.x1 - C.x0) / 2 - 0.2, 0.01, 0.04, FACE.ny);
  g.tint(1);
  b.box('steel', b.day ? [0.72, 0.75, 0.79] : [0.6, 0.62, 0.66], C.x0 + 0.25, 0, C.z1 - 0.55, C.x0 + 0.55, C.top - 0.3, C.z1 - 0.25, 0.03, 'metal');
  // A stone fin under the canopy's east end: cover on the plaza, and the face the plaza climb goes up.
  b.box('concreteDark', b.day ? [0.64, 0.66, 0.7] : [0.5, 0.52, 0.56], C.x1 - 0.4, 0, C.z0 + T_OUT / 2, C.x1, C.top - 0.3, C.z1, 0.03);
  b.block(C.x1 - 0.4, C.z0, C.x1, C.z1);
  k.light(5, 3.0, 20.6, b.day ? 0xeaf4ff : 0xcfe6ff, b.day ? 22 : 30, 11);
  // Fluted bronze facade, warm canopy soffit and a backlit street address.
  for (let i = 0; i < 35; i++) {
    const x = -0.72 + 0.335 * i;
    g.use(i % 7 === 3 ? 'emissiveDim' : 'plywood').tint(1, 0.65, 0.42).box(x, 3.533, 20.57, 0.076, 0.062, 2.22);
  }
  for (const x of [-27.6, -14.1, -3.68, 13.77, 27.65]) {
    for (let i = -1; i <= 1; i++) {
      g.use('paintWhite').tint(0.66, 0.39, 0.155).box(x + i * 0.155, 4.83, 18.45, 0.054, 4.83, 0.164);
    }
    g.use('emissiveDim').tint(1).box(x, 4.83, 18.626, 0.022, 4.62, 0.018);
  }
  sign(b, 5, 4.57, 18.45, 0, 'REGIONAL OFFICE 9', 4.28);
  for (const x of [1, 9]) {
    g.use('emissiveDim').box(x, 4.62, 18.53, 1.64, 0.028, 0.026);
    g.use('steelDark').box(x, 4.62, 18.41, 1.68, 0.14, 0.096);
  }
  for (const r of [5.4, 6.33]) g.use('paintWhite').tint(0.9, 0.61, 0.25).lathe([r, 0.013, r - 0.09, 0.013], FOUNTAIN.x, 0, FOUNTAIN.z, 80, false);
  g.tint(1);
  // Planters: low cover, and the first step of the plaza climb.
  const planter = (x0: number, z0: number, x1: number, z1: number) => {
    b.box('concrete', b.day ? [0.7, 0.7, 0.72] : [0.56, 0.56, 0.58], x0, 0, z0, x1, 0.9, z1, 0.05);
    b.deco('dirt', [0.5, 0.42, 0.34], x0 + 0.12, 0.89, z0 + 0.12, x1 - 0.12, 0.914, z1 - 0.12, 0);
    for (let i = 0; i < Math.max(2, Math.round((x1 - x0) * (z1 - z0) / 2)); i++) {
      const sx = k.rand(x0 + 0.4, x1 - 0.4), sz = k.rand(z0 + 0.4, z1 - 0.4), r = k.rand(0.35, 0.6);
      const green = k.rand(0.3, 0.42);
      for (let j = 0; j < 26; j++) {
        k.push(sx, 0.91, sz, i + j * 2.4);
        const h = r * (0.8 + 0.6 * Math.sin(j)), reach = r * (1.3 - 0.4 * Math.sin(j));
        g.use('plaster').tint(0.055 + j % 3 * 0.042, green + 0.1 * Math.cos(j), 0.11);
        for (const side of [-1, 1]) {
          g.tri(0, 0, 0, reach * 0.5, h, 0, reach * 0.48, h * 0.8, 0.085 * side);
          g.tri(reach, h * 0.65, 0, reach * 0.48, h * 0.8, 0.085 * side, reach * 0.5, h, 0);
          g.tri(0, 0, 0, reach * 0.48, h * 0.8, 0.085 * side, reach * 0.5, h, 0);
          g.tri(reach, h * 0.65, 0, reach * 0.5, h, 0, reach * 0.48, h * 0.8, 0.085 * side);
        }
        k.pop();
      }
    }
    g.tint(1);
    b.block(x0, z0, x1, z1);
  };
  planter(11.4, 19.2, 14.4, 21.4);
  planter(-8.5, 23, -5.5, 25);
  for (const x of [-46, -20, 30, 56]) planter(x - 3, 27, x + 3, 29);
  for (const x of [-34, 44]) planter(x - 1.5, 36, x + 1.5, 40);
  planter(-60, 22, -54, 24);
  // Shallow reflecting pool. Only the coping rises above the plaza, so the whole pool is walkable.
  const F = FOUNTAIN;
  g.use('tile').tint(0.16, 0.49, 0.52).lathe([F.radius, 0.015, 0, 0.015], F.x, 0, F.z, 64, false);
  g.use('steelDark').tint(0.74).lathe([5, 0, 5, 0.28, F.radius, 0.28, F.radius, 0], F.x, 0, F.z, 64, false);
  g.use('emissiveCyan').tint(0.45).lathe([5.01, 0.12, 5.01, 0.15], F.x, 0, F.z, 64, false);
  for (let i = 0; i < 48; i++) {
    k.push(F.x, 0, F.z, i * Math.PI / 24);
    g.use('plaster').tint(0.84, 0.81, 0.74).bevel(4.84, 0.29, 0, 0.2, 0.045, 0.312, 0.015);
    k.collide(4.84, 0.165, 0, 0.2, 0.165, 0.32, 'concrete', false);
    k.pop();
  }
  for (let i = 0; i < F.jets; i++) {
    k.push(F.x, 0, F.z, i * Math.PI * 2 / F.jets);
    g.use('steel').tint(0.96, 0.69, 0.3).cyl(0.75, 0.015, 0, 0.75, 0.32, 0, 0.13, 0.085, 16);
    g.use('emissiveWhite').tint(0.6).cyl(0.75, 0.32, 0, 0.75, 0.34, 0, 0.07, 0.07, 16);
    k.pop();
  }
  g.tint(1);
  k.light(F.x, 1.35, F.z, 0x67eaff, b.day ? 18 : 36, 11);
  // Benches (no collider: a seat must not stop a sprint) and bollards along the kerb.
  for (const [x, z, yaw] of [[-12, 30, 0], [22, 30, 0], [38, 40, 0], [-1, 26, 0]] as const) {
    k.push(x, 0, z, yaw);
    g.use('steelDark').bevel(-0.8, 0.22, 0, 0.06, 0.22, 0.25, 0.02);
    g.bevel(0.8, 0.22, 0, 0.06, 0.22, 0.25, 0.02);
    g.use('plywood').tint(0.7, 0.55, 0.4).bevel(0, 0.46, 0, 1, 0.04, 0.26, 0.02);
    g.tint(1);
    k.pop();
  }
  g.use('steelDark').tint(0.5);
  for (let x = SITE.x0 + 3; x < SITE.x1 - 2; x += 4) {
    if (!CROSSINGS.some(cx => Math.abs(cx - x) < 2.5)) g.cyl(x, 0, STREET_Z - 0.6, x, 0.9, STREET_Z - 0.6, 0.11, 0.11, 8);
  }
  g.tint(1);
  // Lamp posts.
  for (const x of [-60, -40, -20, 18, 36, 61]) {
    k.push(x, 0, 44.6, 0);
    g.use('steelDark').cyl(0, 0, 0, 0, 7, 0, 0.13, 0.09, 8);
    g.bevel(0, 7, -0.6, 0.08, 0.06, 0.7, 0.02);
    if (b.day) g.use('steel').tint(0.78, 0.82, 0.86);
    else g.use('emissiveWhite').tint(1);
    g.box(0, 6.92, -1.1, 0.16, 0.03, 0.3, FACE.ny);
    g.tint(1);
    k.collide(0, 3.5, 0, 0.15, 3.5, 0.15, 'metal', false);
    k.pop();
    if (!b.day) k.light(x, 6.2, 43.4, 0xdfe6ff, 40, 16);
  }
  // A bus shelter and parked cars on the street.
  b.box('steelDark', [0.4, 0.42, 0.46], -40, 2.5, 47.2, -34, 2.6, 49);
  b.deco('glass', [1, 1, 1], -40, 0, 48.9, -34, 2.5, 49, 0.01);
  b.solid(-40, 0, 48.85, -34, 2.5, 49.05, 'glass');
  for (const x of [-39.9, -34.1]) g.use('steel').box(x, 1.25, 48.92, 0.06, 1.25, 0.08);
  sign(b, -37, 2.1, 48.83, Math.PI, 'NO LOITERING', 2.5);
  if (!b.day) k.light(-37, 2.2, 48, 0xcfe6ff, 14, 6);
  const tints: Rgb[] = [[0.6, 0.12, 0.1], [0.2, 0.24, 0.3], [0.8, 0.8, 0.82], [0.12, 0.3, 0.5], [0.3, 0.3, 0.32], [0.7, 0.6, 0.2]];
  [[-58, 50.5, 0], [-46, 50.5, 0], [-12, 50.5, 0], [10, 50.5, 0.04], [28, 50.5, 0], [52, 50.5, 0], [-26, 56, Math.PI], [40, 56, Math.PI], [66, 56, Math.PI]]
    .forEach(([x, z, yaw], i) => { car(b, x!, 0, z!, yaw!, tints[i % tints.length]!, i % 3 === 1); b.block(x! - 2.2, z! - 0.9, x! + 2.2, z! + 0.9); });
}

function yard(b: Builder, spec: MapSpec): void {
  const g = b.g, k = b.k;
  // The generator pen: a slab, a low wall, and the fuel tank beside it.
  b.box('concreteDark', b.day ? [0.64, 0.64, 0.66] : [0.5, 0.5, 0.52], -46, 0, -14, -36, 0.25, -6, 0.04);
  for (const [x0, z0, x1, z1] of [[-46, -14, -36, -13.7], [-46, -14, -45.7, -9]] as const) {
    b.box('concrete', b.day ? [0.74, 0.74, 0.76] : [0.6, 0.6, 0.62], x0, 0.25, z0, x1, 1.2, z1, 0.03);
  }
  spec.tank(-50, 0, -10);
  // Dumpsters and pallets.
  const dumpster = (x: number, z: number, yaw: number, tint: Rgb) => {
    k.push(x, 0, z, yaw);
    g.use('paintWhite').tint(tint[0], tint[1], tint[2]).bevel(0, 0.75, 0, 1, 0.75, 0.8, 0.06);
    g.use('steelDark').tint(0.4).bevel(0, 1.55, -0.1, 1.05, 0.05, 0.85, 0.02);
    g.tint(1);
    k.collide(0, 0.8, 0, 1.05, 0.8, 0.85, 'metal');
    k.pop();
  };
  dumpster(-34, 4, 0, [0.15, 0.4, 0.22]);
  dumpster(-34, 10.5, 0, [0.2, 0.3, 0.5]);
  b.block(-35, 3, -33, 12);
  for (const [x, z] of [[-56, 4], [-58, 6], [-55, 8]] as const) b.box('plywood', [0.7, 0.6, 0.45], x - 0.6, 0, z - 0.6, x + 0.6, 0.9, z + 0.6, 0.02);
  // Floods on the building's west face.
  for (const z of [-12, 0, 12]) {
    k.push(B.x0 - T_OUT / 2, 6.4, z, Math.PI / 2);
    g.use('steelDark').bevel(0, 0, 0.12, 0.3, 0.18, 0.12, 0.02);
    if (b.day) g.use('steel').tint(0.78, 0.82, 0.86);
    else g.use('emissiveWhite').tint(1);
    g.box(0, -0.02, 0.25, 0.24, 0.12, 0.01, FACE.pz);
    g.tint(1);
    k.pop();
    if (!b.day) k.light(B.x0 - 3, 5.4, z, 0xe8eeff, 46, 18);
  }
  if (!b.day) {
    k.light(-52, 4, 8, 0xffb070, 24, 14);
    k.light(-58, 4, -10, 0xffb070, 24, 14);
  }
}

function alley(b: Builder): void {
  const g = b.g, k = b.k;
  // Condensers along the building's north face: low cover the length of the alley.
  for (const x of [-24, -18, -2, 30, 36]) {
    b.box('panel', [0.6, 0.62, 0.64], x - 1.2, 0, B.z0 - 2.4, x + 1.2, 1.3, B.z0 - 0.9, 0.05);
    g.use('steelDark').tint(0.3).cyl(x, 1.31, B.z0 - 1.65, x, 1.33, B.z0 - 1.65, 0.6, 0.6, 16);
    for (let i = -5; i <= 5; i++) {
      const half = Math.sqrt(0.36 - (i * 0.103) ** 2);
      g.use('steel').tint(0.73).box(x + i * 0.103, 1.342, B.z0 - 1.65, 0.013, 0.013, half);
    }
    g.use('steelDark').tint(0.56).box(x, 0.68, B.z0 - 2.402, 1.04, 0.45, 0.014);
    for (let i = 0; i < 7; i++) g.use('steel').tint(0.76).box(x, 0.33 + 0.116 * i, B.z0 - 2.424, 1.01, 0.023, 0.041);
    g.tint(1);
    b.block(x - 1.2, B.z0 - 2.4, x + 1.2, B.z0 - 0.9);
  }
  // A van across the far end, crates, and lamps on the Archive's wall.
  k.push(-48, 0, -30, 0.3);
  g.use('paintWhite').tint(0.89, 0.86, 0.77).bevel(-0.24, 1.4, 0, 2.55, 1, 1.045, 0.14);
  g.bevel(2.11, 0.91, 0, 0.68, 0.51, 1.03, 0.117);
  k.push(2.365, 1.82, 0, 0, 0.31);
  g.use('steel').tint(0.11, 0.22, 0.28).bevel(0, 0, 0, 0.098, 0.514, 0.951, 0.065);
  k.pop();
  for (const s of [-1, 1]) {
    g.use('rubber').tint(0.58).box(0, 0.47, s * 1.04, 2.57, 0.085, 0.038);
    g.use('paintWhite').tint(0.036, 0.42, 0.43).box(-0.16, 0.93, s * 1.047, 2.51, 0.14, 0.008);
    g.use('steel').tint(0.13, 0.24, 0.32).bevel(1.58, 1.81, s * 1.036, 0.572, 0.43, 0.036, 0.028);
    g.use('steelDark').tint(0.56).box(1.16, 1.268, s * 1.07, 0.123, 0.031, 0.022);
    g.box(-0.99, 1.99, s * 1.053, 1.48, 0.023, 0.017);
    g.box(0.85, 1.45, s * 1.053, 0.013, 0.82, 0.017);
    g.use('rubber').box(2.18, 1.63, s * 1.13, 0.067, 0.11, 0.133);
    g.box(s * 2.771, 0.58, 0, 0.073, 0.12, 1.033);
    g.use('emissiveDim').box(2.774, 1.15, s * 0.752, 0.033, 0.115, 0.197);
    g.use('emissiveRed').box(-2.79, 1.15, s * 0.83, 0.027, 0.23, 0.085);
    for (const wx of [-1.81, 1.83]) {
      g.use('rubber').tint(0.54).cyl(wx, 0.422, s * 0.81, wx, 0.422, s * 1.105, 0.422, 0.422, 16);
      g.use('steel').tint(0.73).cyl(wx, 0.422, s * 1.105, wx, 0.422, s * 1.124, 0.235, 0.243, 12);
      g.use('steelDark').tint(0.73).cyl(wx, 0.422, s * 1.124, wx, 0.422, s * 1.134, 0.085, 0.085, 8);
    }
  }
  for (let i = 0; i < 5; i++) g.use('rubber').tint(0.7).box(2.792, 0.819 + i * 0.087, 0, 0.018, 0.033, 0.48);
  g.tint(1);
  k.collide(0, 1.25, 0, 2.8, 1.15, 1.05, 'metal');
  k.pop();
  for (const [x, z] of [[8, -30], [9.6, -30.4], [8.6, -28.6], [52, -36], [53.4, -36.2]] as const) {
    b.box('panel', [0.36, 0.4, 0.3], x - 0.6, 0, z - 0.6, x + 0.6, 1.2, z + 0.6, 0.04);
  }
  for (let x = -60; x <= 66; x += 14) {
    k.push(x, 5, SITE.z0, 0);
    g.use('steelDark').bevel(0, 0, 0.1, 0.25, 0.2, 0.1, 0.02);
    if (b.day) g.use('steel').tint(0.72, 0.75, 0.78);
    else g.use('emissiveOrange').tint(1);
    g.box(0, -0.05, 0.21, 0.18, 0.1, 0.01, FACE.pz);
    g.tint(1);
    k.pop();
  }
}

/** The car park: ground, deck and roof, a ramp up each side, low walls round the decks, columns. */
function carPark(b: Builder): void {
  const P = PARK, g = b.g, k = b.k;
  const r1 = rect(P.ramp1.x - P.ramp1.w / 2, P.ramp1.z1, P.ramp1.x + P.ramp1.w / 2, P.ramp1.z0);
  const r2 = rect(P.ramp2.x - P.ramp2.w / 2, P.ramp2.z0, P.ramp2.x + P.ramp2.w / 2, P.ramp2.z1);
  const deck = rect(P.x0 - 0.2, P.z0 - 0.2, P.x1 + 0.2, P.z1 + 0.2);
  const slabTint: Rgb = b.day ? [0.68, 0.69, 0.71] : [0.5, 0.5, 0.52];
  const roofTint: Rgb = b.day ? [0.7, 0.71, 0.73] : [0.56, 0.56, 0.58];
  const raw = b.day ? RAW_DAY : RAW;
  b.slab(deck, LV.f2 - 0.4, LV.f2, [r1], slabTint, { mat: 'concrete', tint: slabTint });
  b.slab(deck, LV.roof - 0.4, LV.roof, [r2], slabTint, { mat: 'concrete', tint: roofTint });
  k.ramp(P.ramp1.x, P.ramp1.z0, LV.g, P.ramp1.x, P.ramp1.z1, LV.f2, P.ramp1.w, 'concrete', 0.4);
  k.ramp(P.ramp2.x, P.ramp2.z0, LV.f2, P.ramp2.x, P.ramp2.z1, LV.roof, P.ramp2.w, 'concrete', 0.4);
  for (const r of [r1, r2]) {
    const y = r === r1 ? LV.f2 : LV.roof;
    b.rail([r.x0, y, r.z0, r.x0, y, r.z1]);
    b.rail([r.x1, y, r.z0, r.x1, y, r.z1]);
  }
  // Low walls round both decks; the skybridge comes in through the west one.
  for (const y of [LV.f2, LV.roof]) {
    const h = 1.1;
    const holes = y === LV.f2 ? [{ at: (BRIDGE.z0 + BRIDGE.z1) / 2, w: BRIDGE.z1 - BRIDGE.z0, y0: y, y1: y + h + 0.1, kind: 'door' as const }] : [];
    b.wall({ axis: 'z', at: P.x0, from: P.z0, to: P.z1, y0: y, y1: y + h, holes }, false, raw);
    b.wall({ axis: 'z', at: P.x1, from: P.z0, to: P.z1, y0: y, y1: y + h, holes: [] }, false, raw);
    b.wall({ axis: 'x', at: P.z0, from: P.x0, to: P.x1, y0: y, y1: y + h, holes: [] }, false, raw);
    b.wall({ axis: 'x', at: P.z1, from: P.x0, to: P.x1, y0: y, y1: y + h, holes: [] }, false, raw);
    g.use('hazard').tint(1);
    for (const [x, z, hx, hz] of [[(P.x0 + P.x1) / 2, P.z0, (P.x1 - P.x0) / 2, 0.16], [(P.x0 + P.x1) / 2, P.z1, (P.x1 - P.x0) / 2, 0.16], [P.x0, (P.z0 + P.z1) / 2, 0.16, (P.z1 - P.z0) / 2], [P.x1, (P.z0 + P.z1) / 2, 0.16, (P.z1 - P.z0) / 2]] as const) {
      if (x === P.x0 && y === LV.f2) {
        for (const [a, c] of [[P.z0, BRIDGE.z0], [BRIDGE.z1, P.z1]] as const)
          g.box(x, y + h + 0.01, (a + c) / 2, hx, 0.01, (c - a) / 2, FACE.py);
      } else g.box(x, y + h + 0.01, z, hx, 0.01, hz, FACE.py);
    }
  }
  // Columns through the two lower levels, and round the edge of the ground floor.
  const colTint: Rgb = b.day ? [0.74, 0.75, 0.77] : [0.62, 0.62, 0.64];
  const edgeColTint: Rgb = b.day ? [0.72, 0.73, 0.75] : [0.6, 0.6, 0.62];
  const col = (x: number, z: number) => b.box('concrete', colTint, x - 0.4, 0, z - 0.4, x + 0.4, LV.roof - 0.4, z + 0.4, 0.05);
  for (const x of [46, 59]) for (const z of [-12, 0, 12]) col(x, z);
  for (const x of [P.x0, P.x1]) for (const z of [-17.6, -6, 6, 19.6]) {
    b.box('concrete', edgeColTint, x - 0.3, 0, z - 0.3, x + 0.3, LV.f2 - 0.4, z + 0.3, 0.04);
    b.box('concrete', edgeColTint, x - 0.3, LV.f2 + 1.1, z - 0.3, x + 0.3, LV.roof - 0.4, z + 0.3, 0.04);
  }
  fitGarage(b);
}

/** The skybridge: a glass corridor at the first floor from the open office to the car park's deck. */
function skybridge(b: Builder): void {
  const S = BRIDGE, g = b.g, k = b.k;
  const x0 = S.x0 + T_OUT / 2, x1 = S.x1 - 0.15;
  b.slab(rect(x0, S.z0 - 0.15, x1, S.z1 + 0.15), LV.f2 - 0.4, LV.f2, [], b.day ? [0.66, 0.68, 0.72] : [0.5, 0.52, 0.56], { mat: 'tile', tint: b.day ? [0.8, 0.82, 0.85] : [0.7, 0.72, 0.76] });
  b.slab(rect(x0, S.z0 - 0.3, x1, S.z1 + 0.3), S.roof - 0.35, S.roof, [], b.day ? [0.76, 0.78, 0.82] : [0.6, 0.62, 0.66], { mat: 'steelDark', tint: b.day ? [0.52, 0.56, 0.62] : [0.4, 0.42, 0.46] });
  for (const z of [S.z0, S.z1]) {
    // A low wall: tall enough that the nav never drops off the side. Glass above it (the breakables').
    b.wall({ axis: 'x', at: z, from: x0, to: x1, y0: LV.f2, y1: LV.f2 + 1, holes: [] }, false, { mat: 'panel', tint: b.day ? [0.52, 0.56, 0.62] : [0.36, 0.4, 0.46] });
    g.use('steel').tint(0.6, 0.64, 0.7);
    for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 4) g.bevel(x, (LV.f2 + 1 + S.roof - 0.35) / 2, z, 0.05, (S.roof - 0.35 - LV.f2 - 1) / 2, 0.06, 0.01);
    g.tint(1);
  }
  for (const z of [S.z0, S.z1]) g.use('steelDark').box(S.x1, LV.f2 + 1.55, z, 0.12, 1.55, 0.08);
  g.use('steelDark').box(S.x1, LV.f2 + 3.075, -10, 0.12, 0.18, 2.08);
  if (b.day) g.use('paintWhite').tint(0.28, 0.6, 0.76);
  else g.use('emissiveCyan').tint(1);
  g.box((x0 + x1) / 2, S.roof - 0.37, (S.z0 + S.z1) / 2, (x1 - x0) / 2 - 0.4, 0.01, 0.08, FACE.ny);
  g.tint(1);
  k.light((x0 + x1) / 2, S.roof - 1.2, (S.z0 + S.z1) / 2, b.day ? 0xeef6ff : 0xcfeaff, b.day ? 20 : 24, 9);
  b.plan.decks.push({ x0, z0: S.z0, x1, z1: S.z1 });
}

export function authorOutside(k: Kit, spec: MapSpec): void {
  const b = new Builder(k, spec);
  // Outside first, so the rooms are drawn over it.
  spec.plan!.fills.unshift(...(() => { const before = spec.plan!.fills.length; chart(b); return spec.plan!.fills.splice(before); })());
  ground(b);
  boundary(b);
  skyline(b);
  plaza(b);
  streetscape(b);
  yard(b, spec);
  alley(b);
  carPark(b);
  skybridge(b);
}
