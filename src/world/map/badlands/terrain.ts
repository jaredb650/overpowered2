/** Wind-carved scarps, slip faces and the flight corridor outside the salt flat.
 * The same indexed surface goes to the geometry writer and Rapier. */
import { mulberry32 } from '../../../core/math';
import type { Geo } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { BADLANDS_BOUNDS, BADLANDS_FLIGHT_BOUNDS } from './plan';

type Point = [number, number, number];
const TAU = 2 * Math.PI;
const { sin, cos, abs, pow } = Math;

export class Landform {
  private readonly points: Point[] = [];
  private readonly indices: number[] = [];
  constructor(readonly g: Geo) { g.use('sand'); }

  vertex(x: number, y: number, z: number): number {
    return this.points.push([x, y, z]) - 1;
  }

  face(a: number, b: number, c: number): void {
    this.g.tri(...this.points[a]!, ...this.points[b]!, ...this.points[c]!);
    this.indices.push(a, b, c);
  }

  solid(k: Kit, spec?: MapSpec): void {
    const vertices = new Float32Array(this.points.flat());
    k.collideMesh(vertices, new Uint32Array(this.indices), 'dirt', !!spec);
    if (spec?.plan) {
      const xs = this.points.map(p => p[0]), zs = this.points.map(p => p[2]);
      spec.plan.blocks.push({ x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
    }
  }
}

// Height, remaining radius, exposure of the new bed. Recess the soft bands under the caprock.
const STRATA = [
  [0, 1, 0.8], [0.12, 0.86, 0.97], [0.21, 0.75, 0.72], [0.24, 0.76, 0.48],
  [0.29, 0.74, 0.94], [0.33, 0.66, 1.15], [0.53, 0.61, 0.8], [0.56, 0.62, 0.59],
  [0.6, 0.61, 1.09], [0.64, 0.565, 0.91], [0.72, 0.54, 0.72], [0.75, 0.53, 1.13],
  [0.88, 0.51, 0.84], [0.91, 0.49, 0.48], [0.93, 0.53, 0.65], [0.98, 0.52, 1.03], [1, 0.47, 1.2],
] as const;
const OUTCROP = [STRATA[0], STRATA[2], STRATA[4], STRATA[6], STRATA[8], STRATA[10], STRATA[13], STRATA[14], STRATA[15], STRATA[16]] as const;

/** Each flute persists between beds. A shared dip and a little independent weathering
 * break the contour without cutting holes between adjacent rings. */
export function mesa(g: Geo, seed: number, x: number, z: number, rx: number, rz: number, height: number,
  yaw: number, segments: number, reach = 0.52): Landform {
  const rand = mulberry32(seed), m = new Landform(g);
  const phase = rand() * TAU, lean = rand() * 0.24 - 0.12, dip = rand() * 0.12 - 0.06;
  const angularity = 0.54 + rand() * 0.4;
  const round = (v: number) => Math.sign(v) * pow(abs(v), angularity);
  const ribs = Array.from({ length: segments }, (_, i) => {
    const a = TAU * (i + 0.38 * rand()) / segments;
    const flute = rand();
    const r = 1 + sin(3 * a + phase) * 0.12 + cos(7 * a - phase) * 0.075 - flute ** 5 * 0.23;
    return { u: round(cos(a)) * r, v: round(sin(a)) * r, shade: 1 - flute ** 4 * 0.34,
      crest: 0.036 * sin(a * 3 + phase) + (rand() - 0.5) * 0.054 };
  });
  const beds = segments >= 24 ? STRATA : OUTCROP;
  for (let j = 0; j < beds.length; j++) {
    const [t, width, sun] = beds[j]!;
    for (const { u, v, crest } of ribs) {
      const w = width * (1 + (reach / 0.52 - 1) * t + (rand() - 0.5) * 0.05);
      const lx = rx * (u * w + lean * t), lz = rz * v * w;
      const h = j === 0 ? -0.32 : height * (t + (dip * u + crest) * t + (rand() - 0.5) * 0.011);
      m.vertex(x + cos(yaw) * lx + sin(yaw) * lz, h, z - sin(yaw) * lx + cos(yaw) * lz);
    }
    if (!j) continue;
    for (let i = 0; i < segments; i++) {
      const a = (j - 1) * segments + i, b = (j - 1) * segments + (i + 1) % segments;
      const shade = ribs[i]!.shade * sun * (0.81 + rand() * 0.14);
      const sand = t < 0.2 || sun > 1.07;
      g.tint(shade, shade * (sand ? 0.56 : 0.32 + t * 0.09), shade * (sand ? 0.32 : 0.18));
      m.face(a, a + segments, b);
      m.face(b, a + segments, b + segments);
    }
  }
  // Ease the eroded rim into a wind-polished crown. Keep all the crags at
  // the lip from producing long, radial creases across the summit in flight.
  const cx = x + lean * rx * cos(yaw), cz = z - lean * rx * sin(yaw);
  for (const { u, v, crest } of ribs) {
    const lx = rx * u * reach * 0.53, lz = rz * v * reach * 0.53;
    m.vertex(cx + cos(yaw) * lx + sin(yaw) * lz, height * (1.012 + dip * u * 0.48 + crest * 0.13),
      cz - sin(yaw) * lx + cos(yaw) * lz);
  }
  const top = m.vertex(cx, height * 1.016, cz);
  g.tint(0.96, 0.58, 0.35);
  for (let i = 0; i < segments; i++) {
    const a = top - segments + i, b = top - segments + (i + 1) % segments;
    m.face(a - segments, a, b - segments);
    m.face(b - segments, a, b);
    m.face(top, b, a);
  }
  return m;
}

function dune(k: Kit, spec: MapSpec, angle: number, i: number): void {
  const m = new Landform(k.geo), n = 26, rows = 14;
  for (let u = 0; u <= n; u++) {
    const f = u / n * 2 - 1, length = f * (22 + 3 * sin(i));
    const radius = 150 + 4.5 * sin(f * 3 + i) - 6 * f * f;
    const high = (6.8 + i % 3) * (1 - f * f) ** 2;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows, r = radius + (v - 0.55) * (29 - f * f * 9);
      const h = high * (v < 0.64 ? (v / 0.64) ** 1.65 : (1 - v) / 0.36);
      const a = m.vertex(cos(angle) * r - sin(angle) * length, h - 0.09, sin(angle) * r + cos(angle) * length);
      if (!u || !j) continue;
      const b = a - rows - 1;
      k.geo.tint(0.95, 0.63 + 0.12 * v, 0.35 + 0.1 * v);
      m.face(b - 1, a - 1, a);
      m.face(a, b, b - 1);
    }
  }
  m.solid(k, spec);
}

/** Dune fields outside the convoy grid. Shared corners along the four sector
 * boundaries keep the ridge visible and solid even from a low banking turn. */
function hinterland(k: Kit, edge: number): void {
  const n = 102, rows = 26, g = k.geo;
  for (let i = 0; i < 4; i++) {
    const field = new Landform(g);
    const dx = [1, 0, -1, 0][i]!, dz = [0, 1, 0, -1][i]!;
    for (let j = 0; j <= rows; j++) {
      const r = edge + 41 * j;
      for (let l = 0; l <= n; l++) {
        const d = (2 * l / n - 1) * r, x = dx * r - dz * d, z = dz * r + dx * d;
        const wave = sin(x * 0.025 + z * 0.013 + sin(z * 0.021)) + 0.49 * sin(z * 0.049 - x * 0.025);
        const h = (1.55 + wave) ** 2 * 1.58 * Math.min(1, j / 3, (rows - j) / 2, (abs(x) + Math.max(0, -z - 310)) / 90);
        const a = field.vertex(x, h, z), b = a - n - 1;
        if (!j || !l) continue;
        g.tint(0.87 + wave * 0.08, 0.61 + wave * 0.09, 0.37 + wave * 0.07);
        field.face(b - 1, b, a);
        field.face(a, a - 1, b - 1);
      }
    }
    field.solid(k);
    const outer = edge + 41 * rows;
    k.push(0, 0, 0, i * Math.PI / 2);
    g.tint(0.95, 0.69, 0.52).grid(-3600, 0, 3600, 3600 + outer, 0, 0, 0, 0, outer - 3600, 14, 11);
    k.pop();
  }
}

function escarpment(k: Kit): void {
  const rand = mulberry32(1827), g = k.geo;
  // Broken rim around the four corners. Leave a winding notch between the two
  // sides for a low pass and keep the foot of the rock beyond the convoy spawns.
  for (let q = 0; q < 4; q++) {
    const a = Math.PI * (q * 0.5 + 0.25);
    for (const side of [-1, 1]) for (let j = 0; j < 3; j++) {
      const r = 208 + 7 * j + 10 * rand(), lateral = side * (25 + j * 32 + 7 * rand());
      const x = r * cos(a) + lateral * sin(a), z = r * sin(a) - lateral * cos(a);
      const h = (j === 0 ? 59 : 31) * (0.72 + rand() * 0.72);
      mesa(g, 2361 + 21 * q + side * (j + 1), x, z, 33 + rand() * 7, 24 + rand() * 5, h,
        -a + rand() * 0.35, 27, 0.36 + rand() * 0.32).solid(k);
    }
  }
  // Broken mountain chains with gaps to bank through. No cliff across the takeoff path.
  for (let i = 0; i < 25; i++) {
    const a = TAU * (i + rand() * 0.5) / 25;
    const r = 330 + rand() * 480;
    const h = 52 + rand() * 107;
    for (let j = -1; j <= 1; j++) {
      const offset = j * (68 + rand() * 38), radius = r + (rand() - 0.5) * 110;
      const x = cos(a) * radius - sin(a) * offset, z = sin(a) * radius + cos(a) * offset;
      if (z < 0 && abs(x) < 136 && z > -540) continue;
      mesa(g, 811 * i + j, x, z, 56 + rand() * 72, 48 + rand() * 51,
        h * (1 - abs(j) * rand() * 0.65), -a + 1.5, 18, 0.22 + rand() * 0.45).solid(k);
    }
  }
  // Beyond the flight envelope only. Two jagged, overlapping silhouettes against the dawn.
  for (let j = 0; j < 2; j++) {
    const ridge = new Landform(g), n = 496;
    for (let i = 0; i < n; i++) {
      const a = i * TAU / n;
      const peak = 148 + j * 90 + 57 * sin(a * 9 + j) + 36 * sin(a * 19) + 17 * sin(a * 37) + rand() * 31;
      const fold = 137 * sin(a * 14 + j) + 44 * cos(a * 29);
      for (let l = 0; l < 4; l++) {
        const r = 1280 + j * 440 + l * 200 + fold + rand() * 75;
        ridge.vertex(r * cos(a), peak * (l / 3) ** 1.4 - 2, r * sin(a));
      }
    }
    for (let i = 0; i < n; i++) for (let l = 0; l < 3; l++) {
      const a = i * 4 + l, b = (i + 1) % n * 4 + l;
      g.tint(0.51 + j * 0.22, 0.34 + j * 0.22, 0.29 + j * 0.25);
      ridge.face(a, b, a + 1);
      ridge.face(b, b + 1, a + 1);
    }
  }
}

/** Small fans of scree and dry yucca where the wind piles sand against the rocks and road shoulders. */
function talus(g: Geo, angle: number, seed: number, shoulder = false): void {
  const rand = mulberry32(1845 + seed);
  g.use('sand');
  for (let i = 0; i < (shoulder ? 30 : 48); i++) {
    const a = angle + (rand() - 0.5) * (shoulder ? 0.025 : 0.53);
    const r = shoulder ? 69 + Math.floor(i / 5) * 11 + rand() * 4 : 126 + rand() * 35;
    const d = shoulder ? (i % 10 < 5 ? -1 : 1) * (9 + rand() * 2) : 0;
    const x = cos(a) * r - sin(a) * d, z = sin(a) * r + cos(a) * d;
    const size = 0.07 + rand() ** 2 * (shoulder ? 0.22 : 0.42);
    if (i % 4) {
      g.tint(0.55 + rand() * 0.3, 0.35, 0.2);
      g.cyl(x, -0.04, z, x + 0.21 * size, size * 0.62, z, size, size * 0.61, 5, false);
    } else {
      for (let j = 0; j < 11; j++) {
        const t = j * 2.4, b = 0.085, s = 0.24 + rand() * 0.58;
        g.tint(0.31 + rand() * 0.35, 0.39, 0.13);
        const tip: Point = [x + sin(t) * s, 1.07 - s, z + cos(t) * s];
        const p: Point = [x - cos(t) * b, 0, z + sin(t) * b], q: Point = [2 * x - p[0], 0, 2 * z - p[2]];
        g.tri(...p, ...q, ...tip);
        g.tri(...q, ...p, ...tip);
      }
    }
  }
}

export function terrain(k: Kit, spec: MapSpec): void {
  const g = k.geo, edge = BADLANDS_BOUNDS.x1, limit = BADLANDS_FLIGHT_BOUNDS.x1;
  k.collide(0, -0.5, 0, limit + 10, 0.5, limit + 10, 'dirt');
  // Short containment at the edge of the ground game. Keep sightlines above it completely open.
  for (const sign of [-1, 1]) {
    k.containment(0, 1.7, sign * (edge + 0.5), edge + 1, 1.7, 0.5);
    k.containment(sign * (edge + 0.5), 1.7, 0, 0.5, 1.7, edge + 1);
  }
  g.use('sand').tint(0.92, 0.71, 0.46);
  g.gridStep(-edge, 0, edge, edge * 2, 0, 0, 0, 0, -edge * 2, 5);
  hinterland(k, edge);
  escarpment(k);
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * (0.125 + i / 4);
    dune(k, spec, a, i);
    for (let j = -2; j <= 2; j++) {
      const r = j === 0 ? 164 : 165 + 6 * sin(3 * i + j);
      const along = j * 15, w = j === 0 ? 23 : 11 + 4 * cos(i * 3 + j);
      const height = (35 + 14 * sin(i * 5 + j)) * (j === 0 ? 1 : 0.49 + 0.31 * cos(i + j));
      mesa(g, 510 + i * 31 + j, r * cos(a) - along * sin(a), r * sin(a) + along * cos(a),
        w, w * 0.89, height, -a + 0.13 * j, j === 0 ? 56 : 23, j === 0 ? 0.56 : 0.38).solid(k, spec);
    }
    talus(g, a, i);
    if (i !== 6) talus(g, i * Math.PI / 4, i + 8, true);
  }
  g.tint(1);
}
