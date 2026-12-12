/**
 * Everything outside the wall: the LZ Cut, the three lanes, the cover lines, the Perimeter Road and the buildings the fight turns on.
 * Bare ground from the cut to the gate, with towers looking down it, is what makes the first walk north feel as bad as it should.
 */
import { FACE } from '../../kit/geo';
import { mulberry32 } from '../../../core/math';
import { coffee, drain, firePoint, notices, papers, shipment } from './fittings';
import { cable, pipe, vent, barrier, container, rubble, signPanel, truck, tyres } from '../../kit/props';
import { signId } from '../../kit/signs';
import {
  carveAll, CITADEL, COVER_A, COVER_B, COVER_C, EDGE, LZ, LZ_RAMP, rect, type Rgb, SITE, SKY, WALL, WRECK,
} from './plan';
import type { Site } from './site';

const WEST_LANE: Rgb = [0.92, 0.32, 0.2], EAST_LANE: Rgb = [0.2, 0.62, 0.95];
const ROAD_HALF = 4.5, ROAD_Z = 34, SPUR_HALF = 7;
/** Toe and crest of a berm, measured in from the edge of the site's square. */
const TOE = SITE - 6, CREST = SITE + 2, BERM_H = 3.6;
const LINE: Rgb = [0.74, 0.7, 0.42];

function ground(s: Site): void {
  const pieces = carveAll(rect(-EDGE, -EDGE, EDGE, EDGE), [CITADEL, LZ, LZ_RAMP]);
  for (const p of pieces) {
    s.solid(p.x0, -4, p.z0, p.x1, 0, p.z1, 'dirt');
    s.paintFloor('dirt', p, 0, [0.62, 0.62, 0.66], 3);
  }
  // Past the berms nobody walks: a big dim plane, so the fly-in does not float in the sky.
  const g = s.k.geo.use('dirt').tint(0.42, 0.44, 0.48);
  const far = 760, span = far - EDGE;
  for (const [x, z, w, d] of [[-far, -far, far * 2, span], [-far, EDGE, far * 2, span], [-far, -EDGE, span, EDGE * 2], [EDGE, -EDGE, span, EDGE * 2]] as const) {
    g.gridStep(x, -0.02, z + d, w, 0, 0, 0, 0, -d, 48);
  }
  g.tint(1);
  // A freight depot beyond the perimeter. Keep silhouettes below the skyline
  // and leave the approach along the east-west road open for the convoy.
  for (const side of [-1, 1]) {
    const x = side * 152;
    g.use('concreteDark').box(side * 177, 0, ROAD_Z, 59, 0.015, ROAD_HALF, FACE.py);
    for (let i = 0; i < 10; i++) {
      for (const z of [29, 39]) g.use('emissiveOrange').box(side * (121 + i * 9), 0.12, z, 0.32, 0.12, 0.1);
    }
    for (const z of [-85, -62, -39, 86]) {
      const h = z === -62 ? 14 : 9;
      g.use('steel').tint(0.52).cyl(x, 0, z, x, h, z, 9, 9, 12);
      g.tint(1).use('steelDark').cyl(x, h - 1, z, x, h - 0.4, z, 9.1, 9.1, 12, false, false);
      g.use('emissiveRed').box(x, h + 0.18, z, 0.2, 0.18, 0.2);
    }
    for (const [cx, z, h] of [[side * 52, -152, 9], [side * 104, -165, 14], [side * 60, 157, 7], [side * 173, -5, 10]] as const) {
      g.use('panel').box(cx, h / 2, z, 21, h / 2, 14);
      g.use('steelDark').box(cx, h, z, 21.5, 0.28, 14.5);
      for (let i = -4; i <= 4; i++) {
        const face = z < 0 ? 1 : -1;
        g.use(i % 3 ? 'emissiveDim' : 'emissiveOrange').box(cx + i * 4.2, h - 2, z + face * 14, 1.5, 0.28, 0.06);
      }
    }
  }
}

/** A berm from toe to crest with a flat top behind it. `n` points out of the site along X or Z, and the span is the other axis. */
function berm(s: Site, axis: 'x' | 'z', n: number, a: number, b: number, toe = TOE, crest = CREST): void {
  const k = s.k, mid = (a + b) / 2, w = b - a;
  if (axis === 'x') {
    k.ramp(n * toe, mid, 0, n * crest, mid, BERM_H, w, 'dirt', 1.5, false);
    s.mass('dirt', Math.min(n * crest, n * EDGE), 0, a, Math.max(n * crest, n * EDGE), BERM_H, b, 0.8, 4, FACE.py);
  } else {
    k.ramp(mid, n * toe, 0, mid, n * crest, BERM_H, w, 'dirt', 1.5, false);
    s.mass('dirt', a, 0, Math.min(n * crest, n * EDGE), b, BERM_H, Math.max(n * crest, n * EDGE), 0.8, 4, FACE.py);
  }
}

/** The earth round the site. The two gaps in it are where the road comes in, so a vehicle arrives instead of appearing. */
function berms(s: Site): void {
  const gap = ROAD_Z - ROAD_HALF - 1.5, far = ROAD_Z + ROAD_HALF + 1.5, r = (TOE + CREST) / 2;
  for (const n of [-1, 1]) {
    berm(s, 'x', n, 8, gap);
    berm(s, 'x', n, far, EDGE);
    // The site stops at the wall's line, so nobody walks round the compound.
    berm(s, 'z', -1, n > 0 ? WALL.x + 2 : -EDGE, n > 0 ? EDGE : -WALL.x - 2, -18, -8);
    s.barrier(n * r - 0.2, -1, 12, n * r + 0.2, SKY, EDGE);
    const inner = n > 0 ? WALL.x : -r, outer = n > 0 ? r : -WALL.x;
    s.barrier(inner, -1, 12.8, outer, SKY, 13.2);
  }
  berm(s, 'z', 1, -EDGE, EDGE);
  s.barrier(-r, -1, r - 0.2, r, SKY, r + 0.2);
}

function roads(s: Site): void {
  const g = s.k.geo;
  const run = rect(-EDGE, ROAD_Z - ROAD_HALF, EDGE, ROAD_Z + ROAD_HALF);
  s.paintFloor('asphalt', run, 0.008, [0.86, 0.88, 0.92], 3);
  s.paintFloor('asphalt', rect(-SPUR_HALF, WALL.south + WALL.half, SPUR_HALF, ROAD_Z - ROAD_HALF), 0.008, [0.82, 0.84, 0.88], 3);
  s.line(-EDGE, ROAD_Z - ROAD_HALF + 0.2, -SPUR_HALF, ROAD_Z - ROAD_HALF + 0.4, LINE, 0.014);
  s.line(SPUR_HALF, ROAD_Z - ROAD_HALF + 0.2, EDGE, ROAD_Z - ROAD_HALF + 0.4, LINE, 0.014);
  s.line(-EDGE, ROAD_Z + ROAD_HALF - 0.4, EDGE, ROAD_Z + ROAD_HALF - 0.2, LINE, 0.014);
  for (const sx of [-1, 1]) s.line(sx * SPUR_HALF - 0.1, WALL.south + WALL.half, sx * SPUR_HALF + 0.1, ROAD_Z - ROAD_HALF, LINE, 0.014);
  for (let x = -EDGE + 2; x < EDGE; x += 7) s.line(x, ROAD_Z - 0.07, x + 3.4, ROAD_Z + 0.07, [0.66, 0.66, 0.6], 0.014);
  // Where trucks and tanks stop: the crews get out here, so it is worth knowing where it is.
  for (const x of [-48, -26, 26, 48]) {
    g.use('paintYellow').tint(0.6);
    g.box(x, 0.014, ROAD_Z, 0.12, 0.001, ROAD_HALF - 0.6, FACE.py);
    g.tint(1);
  }
  for (const n of [-1, 1]) s.paintFloor('asphalt', rect(n * 94 - 4, -102, n * 94 + 4, ROAD_Z - ROAD_HALF), 0.008, [0.72, 0.74, 0.78], 5);
  s.floorWords('CHEVRON', 0, 0, 20, 0, 5, [0.82, 0.2, 0.14]);
  // The two lanes the towers own say so on the ground, before anybody gets shot in them.
  for (const [x, rgb] of [[-40, WEST_LANE], [40, EAST_LANE]] as const) s.floorWords('LIVE FIRE', x, 0, 26, 0, 2, rgb);
}

/** A row of wire baskets, unit by unit, under one box. */
function hesco(s: Site, x0: number, x1: number, z: number, h: number): void {
  const k = s.k, g = k.geo, half = 0.72, n = Math.round((x1 - x0) / 1.45);
  for (let i = 0; i < n; i++) {
    const a = x0 + ((x1 - x0) * i) / n, b = x0 + ((x1 - x0) * (i + 1)) / n, m = (a + b) / 2;
    const t = k.rand(0.72, 0.98);
    g.use('paintWhite').tint(0.5 * t, 0.46 * t, 0.36 * t).bevel(m, h / 2, z, (b - a) / 2 - 0.02, h / 2 - 0.01, half - 0.02, 0.05);
    g.use('dirt').tint(t, t * 0.94, t * 0.86).box(m, h, z, (b - a) / 2 - 0.1, 0.012, half - 0.1, FACE.py);
    g.tint(1).use('steelDark');
    for (const sz of [1, -1]) g.box(a, h / 2, z + sz * half, 0.03, h / 2, 0.03, FACE.sides);
    g.box(m, h * 0.34, z + half, (b - a) / 2, 0.016, 0.012, FACE.pz | FACE.py);
    g.box(m, h * 0.68, z + half, (b - a) / 2, 0.016, 0.012, FACE.pz | FACE.py);
    g.box(m, h * 0.34, z - half, (b - a) / 2, 0.016, 0.012, FACE.nz | FACE.py);
    g.box(m, h * 0.68, z - half, (b - a) / 2, 0.016, 0.012, FACE.nz | FACE.py);
  }
  s.cover(x0, z - half, x1, z + half, h);
}

const TALL = 2.2, LOW = 1.3;

function coverLines(s: Site): void {
  for (const [a, b, h] of [
    [-60, -53, TALL], [-49, -41, LOW], [-38, -34, TALL], [-6, 1, LOW], [5, 12, TALL], [16, 20, LOW], [40, 47, TALL], [51, 59, LOW], [62, 66, TALL],
  ] as const) hesco(s, a, b, COVER_A, h);
  for (const [a, b, h] of [[-40, -33, LOW], [-29, -21, TALL], [-17, -12, LOW], [14, 21, TALL], [25, 33, LOW], [37, 44, TALL]] as const) hesco(s, a, b, COVER_B, h);
  // Jersey barriers along the road. The gap in the middle is the Gate Lane.
  for (const [a, b] of [[-66, -20], [20, 50]] as const) {
    for (let x = a + 2; x < b; x += 5.6) barrier(s.k, x, 0, COVER_C, 0, 4);
  }
}

/** The landing zone. Walls of exactly a mantle on all sides, and the one ramp plugged by what is left of the last truck to try it. */
function lzCut(s: Site): void {
  const k = s.k, g = k.geo;
  const y = LZ.floor;
  s.solid(LZ.x0 - 0.5, y - 1, LZ.z0 - 0.5, LZ.x1 + 0.5, y, LZ.z1 + 0.5, 'concrete');
  s.paintFloor('concreteDark', LZ, y, [0.74, 0.76, 0.8]);
  s.frameFloor(LZ, y, 1, 0.22, [0.82, 0.74, 0.22]);
  // The pad. Paint, because anything raised would be a step toward the wall.
  const cx = (LZ.x0 + LZ.x1) / 2, cz = (LZ.z0 + LZ.z1) / 2;
  s.line(cx - 5.4, cz - 5, cx - 3.6, cz + 5, [0.36, 0.38, 0.42], y + 0.014);
  s.line(cx + 3.6, cz - 5, cx + 5.4, cz + 5, [0.36, 0.38, 0.42], y + 0.014);
  s.line(cx - 3.6, cz - 0.8, cx + 3.6, cz + 0.8, [0.36, 0.38, 0.42], y + 0.014);
  // Revetment: flush with the collider, because this face is what a player climbs.
  const face = (x0: number, z0: number, x1: number, z1: number, n: number) => {
    g.use('concrete').tint(0.74, 0.76, 0.8);
    const axisX = z0 === z1;
    for (let u = axisX ? x0 : z0; u < (axisX ? x1 : z1) - 0.01; u += 2.4) {
      const e = Math.min(u + 2.4, axisX ? x1 : z1), t = k.rand(0.7, 0.92);
      g.tint(t, t * 1.02, t * 1.05);
      if (axisX) g.box((u + e) / 2 , y / 2, z0, (e - u) / 2 - 0.012, -y / 2, 0.001, n > 0 ? FACE.pz : FACE.nz);
      else g.box(x0, y / 2, (u + e) / 2, 0.001, -y / 2, (e - u) / 2 - 0.012, n > 0 ? FACE.px : FACE.nx);
    }
    g.tint(1).use('hazard');
    if (axisX) g.box((x0 + x1) / 2, 0.012, z0 - n * 0.2, (x1 - x0) / 2, 0.001, 0.2, FACE.py);
    else g.box(x0 - n * 0.2, 0.012, (z0 + z1) / 2, 0.2, 0.001, (z1 - z0) / 2, FACE.py);
  };
  face(LZ.x0, LZ.z0, LZ.x1, LZ.z0, 1);
  face(LZ.x0, LZ.z1, LZ.x1, LZ.z1, -1);
  face(LZ.x0, LZ.z0, LZ.x0, LZ.z1, 1);
  face(LZ.x1, LZ.z0, LZ.x1, LZ_RAMP.z0, -1);
  face(LZ.x1, LZ_RAMP.z1, LZ.x1, LZ.z1, -1);

  // The way out is up, and north is where the objective is. Paint on the face it means.
  s.words('ARROW', -32, -1.5, LZ.z0 + 0.012, 2, 1, [0.86, 0.72, 0.16]);
  s.words('EYES UP', -26, -1.4, LZ.z0 + 0.012, 0.6, 1, [0.86, 0.72, 0.16]);

  for (const x of [-34, -23]) {
    g.use('hazard').box(x, -1.48, LZ.z0 + 0.018, 0.16, 1.48, 0.008, FACE.pz);
    for (const y of [-2, -1.25, -0.5]) g.use('emissiveOrange').box(x, y, LZ.z0 + 0.04, 0.18, 0.05, 0.018);
  }
  g.use('emissiveOrange').box(-28.5, -0.1, LZ.z0 + 0.02, 5.4, 0.032, 0.012, FACE.pz);
  s.fill(-29, -0.25, 74, 20, 8, 'orange');
  s.floorWords('CHEVRON', -29, 0, 71.2, 0, 1.8, LINE);

  // Low cover on the pad, well off the walls, so it never gives a leg up.
  s.crate(-42, 79, -39.6, 81, 1.15, [0.6, 0.56, 0.42], y);
  s.crate(-26, 90, -23.6, 92, 1.15, [0.42, 0.5, 0.56], y);
  s.crate(-40, 92, -37, 93.6, 1.15, [0.5, 0.5, 0.54], y);
  s.crate(-24, 78.6, -21.6, 80.6, 1.15, [0.56, 0.5, 0.44], y);

  // The ramp out, up to ground level, with the truck across it. Its cab and bed fill the slot from wall to wall.
  s.stairs(LZ_RAMP.x0, (LZ_RAMP.z0 + LZ_RAMP.z1) / 2, y, LZ_RAMP.x1, (LZ_RAMP.z0 + LZ_RAMP.z1) / 2, 0, LZ_RAMP.z1 - LZ_RAMP.z0);
  face(LZ_RAMP.x0, LZ_RAMP.z0, LZ_RAMP.x1, LZ_RAMP.z0, 1);
  face(LZ_RAMP.x0, LZ_RAMP.z1, LZ_RAMP.x1, LZ_RAMP.z1, -1);
  truck(k, -10.5, -1.8, 86, Math.PI / 2 + 0.16, 0.08);
  s.mass('rust', -14.6, y, LZ_RAMP.z0, -13.6, 0, LZ_RAMP.z1, 0.5, 1.5, FACE.nx | FACE.py);
  s.spec.jump(-32, y, 76, -32, 0, 71);
  s.spec.jump(-46, y, 90, -52, 0, 90);
  s.spec.jump(-18, y, 96, -12, 0, 96);

  for (const [x, z, c] of [[LZ.x0 + 1.5, LZ.z0 + 1.5, 'cyan'], [LZ.x1 - 1.5, LZ.z0 + 1.5, 'cyan'], [LZ.x0 + 1.5, LZ.z1 - 1.5, 'red'], [LZ.x1 - 1.5, LZ.z1 - 1.5, 'red']] as const) {
    s.fill(x, y + 2.2, z, 26, 13, c);
  }
  for (const x of [LZ.x0, LZ.x1]) for (const z of [LZ.z0 + 6, LZ.z1 - 6]) {
    g.use(x < -40 ? 'emissiveCyan' : 'emissiveRed').box(x + (x < -40 ? 0.02 : -0.02), y + 0.1, z, 0.02, 0.08, 1.4, FACE.all);
  }
  s.fill(cx, y + 4.4, cz, 80, 24, 'white');
}

/** A guard hut with three doors, so it is a loop as well as cover, and the first thing worth running for. */
function guardhouse(s: Site): void {
  const g = s.k.geo;
  const x0 = 18, x1 = 30, z0 = 20, z1 = 28, top = 3.4, slab = 0.3, t = 0.4, door = { w: 3, y1: 2.5 };
  s.wall({ x0, z0, x1, z1: z0 + t, y1: top - slab, outside: 'poured', openings: [{ at: 24, w: 4, y0: 1.05, y1: 2.45 }] });
  s.wall({ x0, z0: z1 - t, x1, z1, y1: top - slab, outside: 'poured', openings: [{ at: 22.9, w: 2.2, y0: 1.05, y1: 2.45 }, { at: 26, ...door }] });
  s.wall({ x0, z0: z0 + t, x1: x0 + t, z1: z1 - t, y1: top - slab, outside: 'poured', openings: [{ at: 24, ...door }] });
  s.wall({ x0: x1 - t, z0: z0 + t, x1, z1: z1 - t, y1: top - slab, outside: 'poured', openings: [{ at: 24, ...door }] });
  // Flush with the walls: an overhang would stop the mantle this roof is for.
  s.mass('concreteDark', x0, top - slab, z0, x1, top, z1, 0.8, 3);
  s.paintFloor('concreteDark', rect(x0 + t, z0 + t, x1 - t, z1 - t), 0.01, [0.8, 0.8, 0.84]);
  // Shelf along the north wall, flush, with a lamp over the one thing worth stopping for.
  s.crate(x0 + 0.5, z0 + t + 0.06, x0 + 3.1, z0 + t + 0.9, 1, [0.5, 0.54, 0.6]);
  s.crate(x1 - 3.1, z0 + t + 0.06, x1 - 0.5, z0 + t + 0.9, 1, [0.5, 0.54, 0.6]);
  // The watch has been abandoned mid-shift. A pair of monitors and the
  // dispatch log sit on the existing shelves clear of the shotgun pickup.
  for (const [x, z, w] of [[24, 20.2, 4], [22.9, 27.8, 2.2]] as const) {
    for (const side of [-1, 1]) {
      s.spec.breakable('pane', x + side * w / 4, 1.75, z, 0, w / 2 - 0.04, 1.38);
      g.use('steelDark').box(x, 1.75 + side * 0.7, z, w / 2, 0.036, 0.26);
    }
    g.box(x, 1.75, z, 0.026, 0.7, 0.045);
  }
  for (const x of [19.35, 20.28]) {
    s.spec.breakable('monitor', x, 1, 20.78, x < 20 ? 0.21 : -0.16);
    g.use('steel').box(x, 1.025, 21.1, 0.29, 0.025, 0.092);
  }
  notices(s, 28.2, 1.96, 20.49, 0);
  papers(s, 27.65, 1, 20.93, 0.26);
  coffee(s, 28.5, 1, 21);
  s.spec.breakable('chair', 19.7, 0, 21.95, 2.6);
  s.spec.breakable('cooler', 29.2, 0, 27.18, -2.4);
  firePoint(s, 29.51, 1.35, 25.98, -Math.PI / 2);
  papers(s, 22.6, 0.014, 26, 1.6, 7);
  signPanel(s.k, 20, 2.35, 28.1, 0, 2.56, 0.64, signId('CHECKPOINT'));
  s.fill(20, 1.6, 21.5, 7, 4, 'cyan');
  s.bar(24, top - slab, 24, 0, 3, 'white', 24, 8);
  g.use('emissiveRed').box(26, 2.8, z1 + 0.06, 0.8, 0.05, 0.02, FACE.pz);
  s.lamp(24, 2.6, z1 + 0.05, 0, 'orange', 24, 10);
  s.plan.fills.push({ x0, z0, x1, z1, rgb: [0.86, 0.8, 0.3], label: '' });
}

/** Solid, with its pipes down one side. Nothing says climb it, which is the point: the Judge is for those who try. */
function pumpHouse(s: Site): void {
  const k = s.k, g = k.geo;
  const x0 = -67, x1 = -53, z0 = 45, z1 = 55, top = 3.6;
  s.mass('concreteDark', x0, 0, z0, x1, top, z1, 0.7, 2);
  s.plan.blocks.push({ x0, z0, x1, z1 });
  g.use('concrete');
  for (let x = x0 + 0.1; x < x1 - 0.1; x += 2.8) {
    const t = k.rand(0.7, 0.9);
    g.tint(t, t, t * 1.04);
    for (const [z, f] of [[z1, FACE.pz], [z0, FACE.nz]] as const) g.box(x + 1.35, top / 2, z, 1.33, top / 2 - 0.1, 0.001, f);
  }
  g.tint(1);
  g.use('steelDark');
  g.box((x0 + x1) / 2, top + 0.002, (z0 + z1) / 2, (x1 - x0) / 2, 0.001, (z1 - z0) / 2, FACE.py);
  for (const z of [z0 + 2.5, z1 - 2.5]) {
    g.use('steel').cyl(x1 + 0.3, 0.8, z, x1 + 3.2, 0.8, z, 0.28, 0.28, 8);
    g.use('steel').cyl(x1 + 3.2, 0, z, x1 + 3.2, 0.8, z, 0.28, 0.28, 8);
  }
  s.lamp(-60, 2.7, z1 + 0.02, 0, 'orange', 26, 11);
  s.lamp(-60, 2.7, z0 - 0.02, Math.PI, 'orange', 26, 11);
  signPanel(k, -60, 2.2, z1 + 0.04, 0, 3, 0.75, signId('COOLANT'), false);
  // A lamp on the roof, so it is worth a look from the ground.
  s.fill(-60, 5.4, 50, 20, 9, 'orange');
  g.use('emissiveOrange').box(-60, 3.9, 47.4, 0.3, 0.3, 0.05, FACE.all);
}

/** A storage tank with two boxes for a collider: a square turned on another is round enough to walk past. */
function fuelTank(s: Site, x: number, z: number, r: number, h: number): void {
  const k = s.k, g = k.geo;
  g.use('panel').tint(0.56, 0.56, 0.54).lathe([r + 0.2, 0, r + 0.2, 0.6, r, 0.7, r, h], x, 0, z, 20, false);
  const dome: number[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = (i / 5) * Math.PI * 0.5;
    dome.push(r * Math.cos(t) + (i === 5 ? 0.001 : 0), h + r * 0.26 * Math.sin(t));
  }
  g.lathe(dome, x, 0, z, 20, true);
  g.tint(1).use('steelDark');
  for (const y of [h * 0.34, h * 0.67]) g.lathe([r, y - 0.1, r + 0.07, y - 0.06, r + 0.07, y + 0.06, r, y + 0.1], x, 0, z, 20, false);
  const a = r * 0.93;
  k.push(x, 0, z, 0);
  k.collide(0, h / 2, 0, a, h / 2, a, 'metal');
  k.pop();
  k.push(x, 0, z, Math.PI / 4);
  k.collide(0, h / 2, 0, a, h / 2, a, 'metal', false);
  k.pop();
  s.plan.blocks.push({ x0: x - a, z0: z - a, x1: x + a, z1: z + a });
}

/** By the east road, so one bullet can end a truck. */
function fuelFarm(s: Site): void {
  const k = s.k, g = k.geo;
  s.paintFloor('concreteDark', rect(50, 44, 72, 66), 0.008, [0.6, 0.6, 0.62], 3);
  fuelTank(s, 57, 58, 4.2, 7);
  fuelTank(s, 67, 57, 3.4, 5.6);
  s.spec.tank(52.5, 0, 47);
  s.spec.tank(70, 0, 48);
  for (const [x, z] of [[55, 42], [60, 41.5], [65, 42.5]] as const) s.spec.barrels(x, 0, z, 4, 1.05);
  g.use('emissiveRed').box(57, 7.9, 58, 0.14, 0.1, 0.14, FACE.all);
  s.fill(61, 3.2, 49, 44, 16, 'orange');
  s.plan.fills.push({ x0: 50, z0: 44, x1: 72, z1: 66, rgb: [0.86, 0.5, 0.2], label: '' });
}

/** One man's corpse, as a suit lying on its back. His feet are bare: the Commander kept the boots. */
function contractor(s: Site, x: number, y: number, z: number, yaw: number): void {
  const k = s.k, g = k.geo;
  k.push(x, y, z, yaw);
  g.use('steelDark').tint(0.55, 0.5, 0.46);
  g.bevel(0, 0.17, 0, 0.32, 0.15, 0.2, 0.05);
  g.bevel(0.56, 0.14, 0, 0.26, 0.12, 0.17, 0.05);
  g.use('panel').tint(0.34, 0.28, 0.26);
  g.bevel(-0.5, 0.18, 0, 0.17, 0.16, 0.15, 0.05);
  g.use('emissiveOrange').box(-0.62, 0.2, 0, 0.012, 0.03, 0.1, FACE.nx);
  g.use('steelDark').tint(0.5, 0.46, 0.42);
  for (const sz of [1, -1]) {
    k.beam(0.2, 0.14, sz * 0.32, 0.72, 0.1, sz * 0.46, 0.08, 0.08);
    k.beam(0.75, 0.12, sz * 0.1, 1.42, 0.09, sz * 0.2, 0.1, 0.1);
    g.use('paintWhite').tint(0.6, 0.47, 0.42);
    g.bevel(1.53, 0.08, sz * 0.21, 0.13, 0.05, 0.06, 0.02);
    g.use('steelDark').tint(0.5, 0.46, 0.42);
  }
  g.tint(1);
  k.pop();
}

/**
 * The last contractor's dropship. Burned out, flat-backed and alone. Everything solid on it is one box of exactly the deck's height:
 * the lesson is that one jump does not reach, so nothing may stand against the hull to give a leg up. The wing and tail have no collider
 * for the same reason, and hang off the far side from the way in.
 */
function wreck(s: Site): void {
  const k = s.k, g = k.geo;
  const { x0, z0, x1, z1, deck } = WRECK;
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  // No climb: a jump and a climb up the hull would make the double jump optional.
  k.noClimb(() => s.solid(x0, 0, z0, x1, deck, z1, 'metal'));
  s.plan.blocks.push({ x0, z0, x1, z1 });
  g.use('steelDark').tint(0.34, 0.32, 0.32).slab(mx, deck / 2, mz, (x1 - x0) / 2 - 0.01, deck / 2, (z1 - z0) / 2 - 0.01, 2, FACE.px | FACE.nx | FACE.pz | FACE.nz);
  // Hull plates, burned from the engine end forward.
  for (let x = x0; x < x1 - 0.1; x += 2) {
    for (let y = 0; y < deck - 0.1; y += 1.4) {
      const burn = (x - x0) / (x1 - x0);
      const t = k.rand(0.22, 0.42) * (1 - burn * 0.45);
      const skip = k.rng() < 0.08 + burn * 0.18;
      if (skip) continue;
      g.use('panel').tint(t, t * 0.96, t * 0.94);
      const h = Math.min(1.4, deck - y) / 2 - 0.02;
      for (const [z, f] of [[z0, FACE.nz], [z1, FACE.pz]] as const) g.box(x + 1, y + h + 0.02, z, 0.98, h, 0.001, f);
    }
  }
  g.tint(1);
  // The deck, which is the top of the box and must stay flat.
  for (let x = x0; x < x1 - 0.1; x += 2.5) {
    const t = k.rand(0.3, 0.5);
    g.use('panel').tint(t, t * 0.96, t * 0.92).slab(x + 1.25, deck - 0.01, mz, 1.23, 0.01, (z1 - z0) / 2 - 0.02, 2.5, FACE.py);
  }
  g.tint(1);
  // Ribs where the skin burned off, and the frame of the cockpit, up above head height at the nose so they read from the apron.
  for (let x = x1 - 7; x < x1; x += 1.6) {
    g.use('rust').tint(0.5);
    g.box(x, deck + 0.8, z0 + 0.06, 0.05, 0.8, 0.05, FACE.sides);
    g.box(x, deck + 0.8, z1 - 0.06, 0.05, 0.8, 0.05, FACE.sides);
    g.box(x, deck + 1.6, mz, 0.05, 0.05, (z1 - z0) / 2, FACE.py | FACE.ny | FACE.px | FACE.nx);
  }
  g.tint(1);
  for (const sz of [1, -1]) k.beam(x0 + 0.4, deck, mz + sz * 3.6, x0 + 3.4, deck + 1.9, mz + sz * 2, 0.08, 0.08, 'steelDark');
  k.beam(x0 + 3.4, deck + 1.9, mz - 2, x0 + 3.4, deck + 1.9, mz + 2, 0.08, 0.08, 'steelDark');
  // The wing on the side away from the apron, snapped and dug in, and a fin at the stern.
  g.use('panel').tint(0.26, 0.26, 0.28);
  k.push(mx + 2, 2.2, z1 + 3.4, 0, 0, -0.42);
  g.bevel(0, 0, 0, 3.6, 0.16, 3.6, 0.06);
  k.pop();
  g.use('rust').tint(0.42);
  k.beam(x1 - 1, deck, mz, x1 + 2.4, deck + 3.2, mz, 0.1, 1.2, 'rust');
  g.tint(1);
  // Scorched earth, and scrap that nobody can stand on.
  g.use('dirt').tint(0.2, 0.19, 0.2).fan(ring(mx, mz, 19, 16), 0.012);
  g.tint(1);
  rubble(k, x0 - 6, 0.02, z1 + 4, 4, 12, 'rust', false);
  rubble(k, x1 + 6, 0.02, z0 - 3, 4, 12, 'steelDark', false);
  s.floorWords('BULLSEYE', mx, deck, mz + 2.6, 0.3, 2.2, [0.26, 0.22, 0.2]);
  contractor(s, 87.6, deck, 85, 2.5);
  // The only warm light for a hundred metres, so the eye finds it from the far side of the apron.
  s.fill(84, deck + 2.6, 84, 70, 18, 'orange');
  s.fill(70, 3.4, 76, 30, 14, 'orange');
  for (const x of [76, 80]) {
    g.use('hazard').box(x, deck - 0.25, z0 - 0.015, 1.24, 0.2, 0.008, FACE.nz);
    g.use('emissiveOrange').box(x, deck, z0, 0.84, 0.045, 0.045);
    s.words('ARROW', x, 2.1, z0 - 0.03, 1.7, -1, [1, 0.64, 0.14]);
  }
  s.sideWords('ARROW', x0 - 0.04, 2.2, mz, 2, -1, [1, 0.64, 0.14]);
  // Exposed hot grilles in the damaged deck.
  for (const [x, z] of [[90.5, 85.5], [87.5, 82]] as const) {
    g.use('steelDark').box(x, deck + 0.03, z, 0.94, 0.03, 0.57);
    for (let i = -4; i <= 4; i++) {
      g.use('emissiveOrange').box(x + i * 0.18, deck + 0.061, z, 0.029, 0.002, 0.38 + Math.sin(i * 5) * 0.08, FACE.py);
    }
  }
  s.plan.fills.push({ x0, z0, x1, z1, rgb: [0.95, 0.5, 0.15], label: '' });
}

function ring(x: number, z: number, r: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(x + Math.cos(a) * r * (0.82 + 0.18 * Math.sin(i * 2.7)), z + Math.sin(a) * r * (0.82 + 0.18 * Math.sin(i * 2.7)));
  }
  return out;
}

/** Where the shells have already landed. Scorch and a low rim, no collider, so a sprint never notices. */
function craters(s: Site): void {
  const g = s.k.geo;
  for (const [x, z, r] of [[-30, 62, 2.8], [10, 62, 3.4], [-4, 46, 2.4], [32, 48, 2.6], [-52, 62, 3], [44, 64, 2.8], [18, 86, 3.6], [62, 74, 3], [-78, 74, 3.4], [-82, 50, 2.4], [86, 54, 2.8]] as const) {
    g.use('dirt').tint(0.34, 0.32, 0.32).fan(ring(x, z, r * 1.3, 12), 0.016);
    g.use('dirt').tint(0.52, 0.5, 0.48).lathe([r * 0.72, 0.016, r * 0.94, 0.11, r * 1.2, 0.016], x, 0, z, 12, true);
    g.tint(1);
  }
}

/** Far-flank cover, so the walk to the wreck can be made in bounds and is never a sprint across a car park. */
function scatter(s: Site): void {
  const k = s.k;
  container(k, -90, 0, 62, 0.3);
  container(k, -86, 0, 94, -0.5);
  container(k, 94, 0, 58, 1.2);
  container(k, 22, 0, 98, 0.1);
  truck(k, 52, 0, 76, 0.7, 0);
  truck(k, 36, 0, 84, -1.1, 0);
  for (const [x, z] of [[-74, 78], [6, 88], [58, 88], [30, 72], [84, 66]] as const) tyres(k, x, 0, z, 4);
  for (const [x, z, yaw] of [[-8, 84, 0.4], [-70, 34 + 12, 0.3], [78, 74, 0.8], [46, 96, 0.2]] as const) hedgehog(s, x, z, yaw);
  for (const [x, z, yaw] of [[-30, 46, 0], [30, 46, Math.PI], [-96, 46, 0.4], [96, 46, 2.7], [-10, 76, 0.2], [34, 76, -0.2], [-74, 62, 0.5], [76, 62, -0.5]] as const) k.mast(x, z, 0, 9, yaw, 'white', 130, 28);
}

/** Crossed steel beams: too low to hide behind, high enough to break a line. */
function hedgehog(s: Site, x: number, z: number, yaw: number): void {
  const k = s.k;
  k.push(x, 0, z, yaw);
  k.beam(-0.9, 0.05, -0.9, 0.9, 1.4, 0.9, 0.08, 0.08, 'rust');
  k.beam(0.9, 0.05, -0.9, -0.9, 1.4, 0.9, 0.08, 0.08, 'rust');
  k.beam(-0.9, 1.4, -0.9, 0.9, 0.05, 0.9, 0.08, 0.08, 'rust');
  k.collide(0, 0.7, 0, 0.7, 0.7, 0.7, 'metal', false);
  k.pop();
}

/** North of the road the Guardhouse stood alone. These give a slide somewhere to end. Authored last, so the rest of the site keeps its random draws. */
function slideCover(s: Site): void {
  for (const [a, b, z, h] of [[-46, -40, 26, TALL], [-30, -24, 22, LOW], [-16, -11, 27, TALL], [34, 40, 26, TALL], [46, 51, 20, LOW], [7, 12, 47, LOW]] as const) hesco(s, a, b, z, h);
}

export function authorApron(s: Site): void {
  ground(s);
  berms(s);
  roads(s);
  coverLines(s);
  lzCut(s);
  guardhouse(s);
  pumpHouse(s);
  fuelFarm(s);
  wreck(s);
  craters(s);
  scatter(s);
  slideCover(s);
  flightLine(s);
  depot(s);
  crashSite(s);
  verges(s);
}

/** Tie-downs, edge drains and inset runway lights. Keep the pad walls absolutely clear for the climb. */
function flightLine(s: Site): void {
  const k = s.k, g = k.geo, y = LZ.floor;
  for (let i = 0; i < 64; i++) {
    k.push(-32, y, 86, i * Math.PI / 32);
    g.use('paintWhite').tint(...LINE).box(0, 0.018, 8.1, 0.39, 0.001, 0.13, FACE.py);
    g.tint(1);
    if (i % 4 === 0) {
      g.use('steelDark').cyl(0, 0, 8.6, 0, 0.025, 8.6, 0.17, 0.16, 8);
      g.use('steel').box(0, 0.029, 8.6, 0.14, 0.006, 0.026);
    }
    k.pop();
  }
  for (const z of [73.04, 98.96]) {
    const dir = z < 80 ? 1 : -1;
    drain(s, -32, y, z + dir * 0.52, 0, 31);
    for (let x = -47; x <= -17; x += 3) {
      if (dir > 0 && x >= -35 && x <= -23) continue;
      g.use('steelDark').box(x, -1.54, z, 0.11, 1.46, 0.04);
      for (const h of [-2.65, -2.41, -0.42]) g.use('paintYellow').box(x, h, z, 0.112, 0.06, 0.048);
      g.use('emissiveDim').box(x, -0.18, z, 0.09, 0.034, 0.05);
    }
  }
  for (const [x, z] of [[-40.7, 80], [-24.9, 91], [-38.7, 92.8], [-22.9, 79.6]] as const) {
    s.spec.breakable('fieldCase', x, y + 1.15, z, x * 0.17);
    s.spec.breakable('carton', x + 0.3, y, z + 1.42, z * 0.2);
  }
  s.spec.breakable('carton', -39.49, y, 81.63, 0.28);
  papers(s, -38, y + 0.02, 82.3, 1.9, 8);
  papers(s, -25, y + 0.02, 89, 1.45);
  for (const x of [-40, -22]) {
    s.fill(x, -0.75, 81.8, 18, 8, x < -30 ? 'cyan' : 'orange');
    s.words('INSIGNIA', x < -30 ? -39.5 : -18.5, -1.45, 73.02, 2.1, 1, LINE);
  }
  // The generators and cargo belong to the work lights, away from the lines across the road.
  for (const [x, z, yaw] of [[-10, 78, 0.18], [36, 77, 1.65], [-76, 60, 1.6]] as const) {
    s.spec.breakable('generator', x, 0, z, yaw);
  }
  for (const [x, z, yaw] of [[-44, 68.55, 0], [-26, 55.4, 0], [8, 71.44, 0], [18, 52.56, 3.14],
    [53, 71.46, 0], [-14, 25.55, 3.14], [37, 24.58, 3.14], [25, 95, 0.3]] as const) shipment(s, x, 0, z, yaw, 1.04);
  // Utility spans frame the gate lane; cable runs stay well above the trucks.
  for (const side of [-1, 1]) {
    for (const [x, z, bx, bz] of [[30, 46, 76, 62], [30, 46, 40, 12], [76, 62, 96, 46]] as const) {
      for (const sag of [2, 2.7]) cable(k, side * x, 8.65, z, side * bx, 8.65, bz, sag, 0.044);
    }
  }
  // Worn wheel paths into the gate. Short, broken strips keep the paint and asphalt showing through.
  for (const x of [-2.1, -1.75, 1.75, 2.1]) for (let i = 0; i < 44; i++) {
    const z = 14 + i * 0.36, u = x + Math.sin(z * 0.29) * 0.15;
    if (Math.sin(x * 41 + i * 17) < -0.6) continue;
    s.line(u - 0.14, z, u + 0.14, z + 0.19, [0.29, 0.27, 0.28], 0.017, 'asphalt');
  }
}

/** Pump maintenance bay and the refuelling manifold. */
function depot(s: Site): void {
  const k = s.k, g = k.geo;
  for (const x of [-65, -55]) {
    vent(k, x, 1.85, 55.1, 0, 2.3, 1.5);
    pipe(k, [x - 1.5, 0, 55.14, x - 1.5, 3.22, 55.14, x + 1.5, 3.22, 55.14, x + 1.5, 0, 55.14], 0.12, 'steel', 1.6);
  }
  for (const z of [47.5, 52.5]) {
    g.use('steelDark').cyl(-53, 0.8, z, -52.5, 0.8, z, 0.49, 0.49, 12);
    g.use('paintRed').cyl(-51, 0.8, z, -51, 1.48, z, 0.14, 0.14, 8);
    g.lathe([0.25, 0, 0.29, 0.04, 0.25, 0.08, 0.21, 0.04, 0.25, 0], -51, 1.46, z, 12, false);
    g.box(-51, 1.5, z, 0.23, 0.024, 0.027);
    vent(k, -52.96, 2.48, z, Math.PI / 2, 2.5, 0.87);
  }
  s.fill(-50, 2.8, 50, 36, 10, 'cyan');
  s.spec.breakable('gasline', -53.8, 0, 44.75, Math.PI);
  shipment(s, -65, 0, 56.14, -0.11, 1.27);
  for (const [x, z, r, h] of [[57, 58, 4.2, 7], [67, 57, 3.4, 5.6]] as const) {
    g.use('paintRed').cyl(x, h - 1.4, z, x, h - 0.72, z, r + 0.035, r + 0.035, 20, false, false);
    const front = z - r - 0.27, top = h + r * 0.26;
    for (const u of [-0.36, 0.36]) g.use('steel').cyl(x + u, 0, front, x + u, h + 0.68, front, 0.04, 0.04, 6);
    for (let y = 0.24; y < h + 0.7; y += 0.34) g.box(x, y, front, 0.37, 0.026, 0.026);
    pipe(k, [x, top, z, x, top + 0.53, z, x, top + 0.53, z + r + 0.36, x, 0, z + r + 0.36], 0.21, 'steel', 3);
    g.use('emissiveRed').box(x, h + 0.66, front, 0.38, 0.045, 0.05);
    signPanel(k, x, h * 0.53, z + r + 0.7, 0, 2.82, 0.72, signId('NO SMOKING'));
  }
  s.frameFloor(rect(50, 44, 72, 66), 0.01, 0.4, 0.14, LINE);
  drain(s, 61, 0.008, 51.2, 0, 20);
  s.fill(64, 4, 64, 32, 11, 'orange');
}

/** Torn engine bells, split wiring and the trail where the hull ploughed into the apron. */
function crashSite(s: Site): void {
  const k = s.k, g = k.geo, y = WRECK.deck;
  for (const z of [81.57, 86.43]) {
    for (let i = 0; i < 34; i++) {
      const x = 95 + i * 0.65;
      g.use('dirt').tint(0.24, 0.2, 0.18).box(x, 0.022, z + i * 0.065, 0.32, 0.001, 1.1 + 0.28 * Math.cos(i), FACE.py);
    }
    g.tint(1).use('steelDark').cyl(93, 2.27, z, 94.04, 2.27, z, 1.5, 1.18, 14);
    g.use('rust').cyl(94.04, 2.27, z, 94.11, 2.27, z, 1.18, 1.22, 14);
    g.use('rubber').cyl(94.11, 2.27, z, 94.13, 2.27, z, 1.06, 1.06, 14);
    cable(k, 87, y + 1.57, z, 93.4, y + 1.57, z, 1.42, 0.057);
  }
  for (let i = 0; i < 6; i++) {
    k.push(81.4 + i * 1.84, 2.72, 79.94, 0, Math.sin(i * 4) * 0.13);
    g.use('rubber').box(0, 0, 0, 0.68, 0.43, 0.03);
    g.use('steel').box(0, 0.42, 0, 0.71, 0.037, 0.06);
    if (i % 3) g.use('emissiveOrange').box(0, -0.37, 0, 0.38, 0.022, 0.04);
    k.pop();
  }
  s.spec.breakable('fieldCase', 90.8, y, 81.64, -0.5);
  s.spec.breakable('fieldCase', 78.4, y, 86.74, 0.4);
  papers(s, 81, y + 0.012, 86, 1.45, 6);
  s.fill(81, 3, 78, 32, 10, 'orange');
}

/** Windblown scrub and ballast collect against basket ends and at the toe
 * of the berm. Keep the road, cut and wheel paths swept. */
function verges(s: Site): void {
  const g = s.k.geo, rng = mulberry32(0x675e);
  const patch = (x: number, z: number, scale: number) => {
    for (let i = 0; i < 8; i++) {
      const cx = x + (rng() - 0.5) * 3.4, cz = z + (rng() - 0.5) * 1.1;
      const h = (0.22 + rng() * 0.56) * scale;
      for (let j = 0; j < 3; j++) {
        g.push(cx, -0.05, cz, j * 2.09 + rng(), 0, rng() * 0.88);
        g.use('foliage').tint(0.39, 0.35 + rng() * 0.1, 0.14).quadRect(-h * 0.44, 0, 0, h * 0.44, h, 0, 0, 1, 1);
        g.pop();
      }
      const r = 0.04 + rng() * 0.18;
      g.push(cx + 0.4, 0, cz - 0.25, rng() * 6, rng() * 0.45);
      g.use('concrete').tint(0.37 + rng() * 0.34).box(0, 0, 0, r, r * 0.43, r * 0.72, FACE.noBottom);
      g.pop();
    }
    g.tint(1);
  };
  for (const [x, z] of [[-59, 71], [-43, 71], [-36, 71], [-4, 71], [11, 71], [43, 71], [65, 69],
    [-37, 55], [-27, 53], [-16, 55], [20, 55], [39, 55], [-46, 43], [-23, 43], [28, 43], [42, 43],
    [-43, 27], [-25, 23], [-13, 28], [36, 27], [50, 21], [-53, 56], [-67, 54], [73, 53], [73, 60],
    [-25, 14], [15, 14], [-52, 14], [57, 14], [30, 27], [9, 48], [20, 99], [57, 86]] as const) patch(x, z, 1);
  for (const side of [-1, 1]) {
    for (let z = 44; z < 101; z += 3 + rng() * 5) patch(side * 103, z, 1.75);
    for (let x = 3; x < 103; x += 3 + rng() * 4) patch(side * x, 103, 1.5);
  }
}
