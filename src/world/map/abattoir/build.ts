/**
 * The Abattoir's structure: slab, trench, walls with their doors and glass, roofs, the bridge and its stairs. A wall is cut
 * into strips at every hole's edge, and each strip is a plain box with its finish inside the collider's skin.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { pipe } from '../../kit/props';
import type { MapSpec } from '../spec';
import {
  BRIDGE, CEIL, CLERESTORY, CORE_X, HALF, type Hole, KILLBOX_Z, type Look, LV, type Rgb, SHELL, SKIN, SPACES, STAIRS, TRENCH,
  type WallLine, WALLS,
} from './plan';

/** North is the Liquidators' red, south the Compliant's blue: one thin line over every door says which half this is. */
export const RED: Mat = 'emissiveRed';
export const BLUE: Mat = 'emissiveCyan';

const lookOf = (x: number, z: number): Look => {
  const s = SPACES.find(q => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
  if (!s) return 'shell';
  if (s.id.includes('coldroom') || s.id.includes('freezer')) return 'cold';
  if (s.id.includes('loading')) return 'bay';
  if (s.id.includes('trench')) return 'steel';
  return 'tile';
};

/** One finished face of a strip: `s` is the side (+1 the high side), `d` how far the finish stands off the core. */
function finish(k: Kit, w: WallLine, s: number, look: Look, u0: number, u1: number, v0: number, v1: number): void {
  const g = k.geo;
  const t = w.thick / 2;
  const x = w.axis === 'x';
  const um = (u0 + u1) / 2, hu = (u1 - u0) / 2;
  const face = x ? (s > 0 ? FACE.pz : FACE.nz) : (s > 0 ? FACE.px : FACE.nx);
  // The room this face looks into.
  const px = x ? um : w.at + s * (t + 0.5), pz = x ? w.at + s * (t + 0.5) : um;
  const coldroom = Math.abs(px) < 16 && pz < -21 && pz > -30;
  const put = (mat: Mat, tint: Rgb, a: number, b: number, d: number, step = 2) => {
    const lo = Math.max(v0, a), hi = Math.min(v1, b);
    if (hi - lo < 0.02) return;
    g.use(mat).tint(tint[0], tint[1], tint[2]);
    if (x) g.slab(um, (lo + hi) / 2, w.at, hu, (hi - lo) / 2, t + d, step, face);
    else g.slab(w.at, (lo + hi) / 2, um, t + d, (hi - lo) / 2, hu, step, face);
  };
  /** Thin vertical joints every `every` meters, lined up along the wall. */
  const joints = (every: number, a: number, b: number, tint: Rgb) => {
    const lo = Math.max(v0, a), hi = Math.min(v1, b);
    if (hi - lo < 0.1) return;
    g.use('steelDark').tint(tint[0], tint[1], tint[2]);
    for (let u = Math.ceil(u0 / every) * every; u < u1 - 0.05; u += every) {
      if (u < u0 + 0.05) continue;
      if (x) g.box(u, (lo + hi) / 2, w.at + s * (t + 0.012), 0.015, (hi - lo) / 2, 0.004, face);
      else g.box(w.at + s * (t + 0.012), (lo + hi) / 2, u, 0.004, (hi - lo) / 2, 0.015, face);
    }
  };
  switch (look) {
    case 'tile':
      put('tile', [0.9, 0.94, 0.97], w.y0, 2.1, 0.006, 1.5);
      put('panel', [0.44, 0.5, 0.58], 2.1, 99, 0.004);
      put('steel', [0.62, 0.68, 0.76], 2.06, 2.14, 0.02, 8);
      put('rubber', [0.2, 0.22, 0.26], w.y0, w.y0 + 0.12, 0.016, 8);
      joints(2.4, 2.14, 99, [0.3, 0.33, 0.4]);
      break;
    case 'cold':
      put('paintWhite', [0.96, 1, 1], w.y0, 99, 0.005);
      joints(1.2, w.y0 + 0.14, 99, [0.5, 0.58, 0.68]);
      put('steel', [0.5, 0.58, 0.68], w.y0, w.y0 + 0.14, 0.016, 8);
      // One thin line at head height: red in the Coldroom, the freezer's own cyan everywhere else.
      put(coldroom ? RED : BLUE, [1, 1, 1], 2.52, 2.55, 0.014, 8);
      break;
    case 'bay':
      put('concrete', [0.8, 0.79, 0.76], w.y0, 99, 0.005);
      put('hazard', [0.82, 0.82, 0.82], 0.92, 1.1, 0.012, 8);
      put('concreteDark', [0.5, 0.5, 0.5], w.y0, w.y0 + 0.3, 0.016, 8);
      joints(3.6, 1.1, 99, [0.28, 0.28, 0.3]);
      break;
    case 'steel':
      put('panel', [0.32, 0.37, 0.44], w.y0, 99, 0.005);
      put('rust', [0.5, 0.42, 0.38], w.y0, Math.max(w.y0, 0) + 0.34, 0.014, 8);
      put('steelDark', [0.5, 0.55, 0.62], 1.5, 1.58, 0.018, 8);
      joints(1.8, Math.max(w.y0, 0) + 0.34, 99, [0.2, 0.22, 0.27]);
      break;
    default:
      put('concreteDark', [0.56, 0.6, 0.68], w.y0, 99, 0.004, 3);
  }
  g.tint(1);
}

/** Steel round a hole: jambs and a head for a door, a sill and glass for a window, a rim for the culvert. */
function frame(k: Kit, spec: MapSpec, w: WallLine, h: Hole): void {
  const g = k.geo;
  const t = w.thick / 2, d = t + 0.07;
  const x = w.axis === 'x';
  const mid = (h.a + h.b) / 2, width = h.b - h.a;
  const bar = (u: number, y: number, hu: number, hy: number, hd: number, mat: Mat, tint: Rgb) => {
    g.use(mat).tint(tint[0], tint[1], tint[2]);
    if (x) g.bevel(u, y, w.at, hu, hy, hd, 0.02);
    else g.bevel(w.at, y, u, hd, hy, hu, 0.02);
    g.tint(1);
  };
  const steel: Rgb = [0.4, 0.45, 0.52];
  const cy = (h.y0 + h.y1) / 2, hy = (h.y1 - h.y0) / 2;
  bar(h.a + 0.07, cy, 0.09, hy, d, 'steelDark', steel);
  bar(h.b - 0.07, cy, 0.09, hy, d, 'steelDark', steel);
  bar(mid, h.y1 - 0.07, width / 2, 0.09, d, 'steelDark', steel);
  if (h.kind === 'door') {
    // Threshold plate with a hazard edge either side, and the half's colour in a line over the head.
    const north = (x ? w.at : mid) < 0;
    bar(mid, 0.012, width / 2, 0.012, t + 0.3, 'steel', [0.5, 0.54, 0.6]);
    g.use('hazard').tint(0.8);
    for (const s of [1, -1]) {
      if (x) g.box(mid, 0.026, w.at + s * (t + 0.22), width / 2, 0.001, 0.07, FACE.py);
      else g.box(w.at + s * (t + 0.22), 0.026, mid, 0.07, 0.001, width / 2, FACE.py);
    }
    g.tint(1).use(north ? RED : BLUE);
    for (const s of [1, -1]) {
      if (x) g.box(mid, h.y1 + 0.2, w.at + s * (t + 0.03), width / 2 - 0.2, 0.025, 0.012, s > 0 ? FACE.pz : FACE.nz);
      else g.box(w.at + s * (t + 0.03), h.y1 + 0.2, mid, 0.012, 0.025, width / 2 - 0.2, s > 0 ? FACE.px : FACE.nx);
    }
    spec.plan?.doors.push(x ? { x: mid, z: w.at, dx: 0, dz: 1, w: width } : { x: w.at, z: mid, dx: 1, dz: 0, w: width });
    return;
  }
  if (h.kind === 'culvert') return;
  // Observation glass: a deep steel sill, a mullion between panes, and panes that break.
  bar(mid, h.y0 + 0.05, width / 2 + 0.05, 0.06, d + 0.08, 'steel', [0.6, 0.66, 0.74]);
  const n = Math.max(1, Math.round(width / 2.5));
  for (let i = 0; i < n; i++) {
    const a = h.a + (width * i) / n, b = h.a + (width * (i + 1)) / n;
    if (i > 0) bar(a, cy, 0.045, hy, t * 0.7, 'steelDark', steel);
    const pw = b - a - 0.2, ph = h.y1 - h.y0 - 0.26;
    if (x) spec.breakable('pane', (a + b) / 2, cy, w.at, 0, pw, ph);
    else spec.breakable('pane', w.at, cy, (a + b) / 2, Math.PI / 2, pw, ph);
  }
}

export function wall(k: Kit, spec: MapSpec, w: WallLine): void {
  const g = k.geo;
  const t = w.thick / 2;
  const x = w.axis === 'x';
  const edges = [...new Set([w.from, w.to, ...w.holes.flatMap(h => [h.a, h.b])])].filter(u => u >= w.from && u <= w.to).sort((a, b) => a - b);
  let run: number | null = null;
  const endRun = (u: number) => {
    if (run === null) return;
    spec.plan?.walls.push(x ? { ax: run, az: w.at, bx: u, bz: w.at, half: t } : { ax: w.at, az: run, bx: w.at, bz: u, half: t });
    run = null;
  };
  for (let i = 0; i < edges.length - 1; i++) {
    const u0 = edges[i]!, u1 = edges[i + 1]!, um = (u0 + u1) / 2, hu = (u1 - u0) / 2;
    if (hu < 0.005) continue;
    const cuts = w.holes.filter(h => um > h.a && um < h.b).map(h => [h.y0, h.y1] as const).sort((a, b) => a[0] - b[0]);
    // The plan shows a wall where it is solid at the height of a knee.
    if (cuts.some(([a, b]) => a <= 0.5 && b > 0.5) || w.y0 > 0.5) endRun(u0);
    else run ??= u0;
    const spans: [number, number][] = [];
    let y = w.y0;
    for (const [a, b] of cuts) {
      if (a > y) spans.push([y, a]);
      y = Math.max(y, b);
    }
    if (y < w.y1) spans.push([y, w.y1]);
    const loLook = w.look ?? (x ? lookOf(um, w.at - t - 0.4) : lookOf(w.at - t - 0.4, um));
    const hiLook = w.look ?? (x ? lookOf(um, w.at + t + 0.4) : lookOf(w.at + t + 0.4, um));
    for (const [v0, v1] of spans) {
      if (v1 - v0 < 0.02) continue;
      const cy = (v0 + v1) / 2, hy = (v1 - v0) / 2;
      if (x) k.collide(um, cy, w.at, hu, hy, t + SKIN, 'concrete');
      else k.collide(w.at, cy, um, t + SKIN, hy, hu, 'concrete');
      // The core shows only at the reveals of a hole.
      g.use('steelDark').tint(0.34, 0.38, 0.44);
      if (x) g.box(um, cy, w.at, hu, hy, t, FACE.px | FACE.nx | FACE.py | FACE.ny);
      else g.box(w.at, cy, um, t, hy, hu, FACE.pz | FACE.nz | FACE.py | FACE.ny);
      g.tint(1);
      finish(k, w, -1, loLook, u0, u1, v0, v1);
      finish(k, w, 1, hiLook, u0, u1, v0, v1);
    }
  }
  endRun(edges[edges.length - 1]!);
  for (const h of w.holes) frame(k, spec, w, h);
}

const FLOORS: Record<string, { mat: Mat; tint: Rgb }> = {
  'refinery-coldroom': { mat: 'tile', tint: [0.78, 0.88, 0.98] },
  'refinery-loading': { mat: 'concrete', tint: [0.78, 0.77, 0.74] },
  'refinery-chill': { mat: 'tile', tint: [0.62, 0.68, 0.74] },
  'refinery-dispatch': { mat: 'tile', tint: [0.66, 0.66, 0.66] },
  'foundry-killbox': { mat: 'tile', tint: [0.88, 0.9, 0.92] },
  'transit-freezer': { mat: 'tile', tint: [0.5, 0.6, 0.72] },
  'transit-trench': { mat: 'concreteDark', tint: [0.8, 0.84, 0.9] },
};

function slab(k: Kit): void {
  const g = k.geo;
  const X = HALF.x + 1, Z = HALF.z + 1, T = TRENCH;
  const solid = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) =>
    k.collide((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, 'concrete');
  // The floor is one slab with the trench cut out of it; the channel's own floor lies under the cut.
  solid(-X, -Z, T.x0, Z, -3, 0);
  solid(T.x1, -Z, X, Z, -3, 0);
  solid(T.x0, -Z, T.x1, -T.rampZ, -3, 0);
  solid(T.x0, T.rampZ, T.x1, Z, -3, 0);
  solid(T.x0, -T.rampZ, T.x1, T.rampZ, -3, LV.trench);
  for (const s of SPACES) {
    const f = FLOORS[s.id]!;
    g.use(f.mat).tint(f.tint[0], f.tint[1], f.tint[2]);
    if (s.id === 'transit-trench') {
      g.gridStep(s.x0, 0, s.z1, T.x0 - s.x0, 0, 0, 0, 0, s.z0 - s.z1, 2);
      g.gridStep(T.x1, 0, s.z1, s.x1 - T.x1, 0, 0, 0, 0, s.z0 - s.z1, 2);
      g.gridStep(T.x0, 0, -T.rampZ, T.x1 - T.x0, 0, 0, 0, 0, s.z0 + T.rampZ, 2);
      g.gridStep(T.x0, 0, s.z1, T.x1 - T.x0, 0, 0, 0, 0, T.rampZ - s.z1, 2);
    } else {
      g.gridStep(s.x0, 0, s.z1, s.x1 - s.x0, 0, 0, 0, 0, s.z0 - s.z1, 2);
    }
  }
  g.tint(1);
  // The channel: wet dark concrete, a gutter down the middle, tiled sides with a steel nosing.
  g.use('concreteDark').tint(0.56, 0.62, 0.7).gridStep(T.x0, LV.trench, T.z1, T.x1 - T.x0, 0, 0, 0, 0, T.z0 - T.z1, 2);
  g.use('grate').tint(0.7).box((T.x0 + T.x1) / 2, LV.trench + 0.012, 0, 0.3, 0.001, T.z1 - 0.4, FACE.py);
  for (const [xx, face] of [[T.x0, FACE.px], [T.x1, FACE.nx]] as const) {
    g.use('tile').tint(0.6, 0.68, 0.76).slab(xx, LV.trench / 2, 0, 0.004, -LV.trench / 2, T.rampZ, 1.6, face);
    g.use('steel').tint(0.6, 0.66, 0.74).bevel(xx, -0.03, 0, 0.07, 0.04, T.rampZ, 0.015);
    g.use('hazard').tint(0.8).box(xx + (face === FACE.px ? -0.22 : 0.22), 0.012, 0, 0.12, 0.001, T.rampZ, FACE.py);
  }
  g.tint(1);
  for (const s of [1, -1]) {
    k.ramp((T.x0 + T.x1) / 2, s * T.rampZ, 0, (T.x0 + T.x1) / 2, s * T.z1, LV.trench, T.x1 - T.x0, 'concreteDark', 0.8, false);
    // Ribs across the ramp: wet concrete needs them.
    k.along((T.x0 + T.x1) / 2, 0, s * T.rampZ, (T.x0 + T.x1) / 2, LV.trench, s * T.z1, len => {
      g.use('steelDark').tint(0.4);
      for (let u = 0.6; u < len - 0.3; u += 0.9) g.box(u, 0.014, 0, 0.04, 0.001, (T.x1 - T.x0) / 2 - 0.2, FACE.py);
      g.tint(1);
    });
  }
  // Pipes along the trench's east wall, at head height over the walkway.
  pipe(k, [HALF.x - 0.35, 3.3, -HALF.z + 1, HALF.x - 0.35, 3.3, HALF.z - 1], 0.16, 'steel', 6);
  pipe(k, [HALF.x - 0.3, 2.8, -HALF.z + 1, HALF.x - 0.3, 2.8, HALF.z - 1], 0.09, 'rust', 6);
}

/** Low roofs over everything but the Killbox, and the Killbox's own roof 3.8 m higher. */
function roofs(k: Kit): void {
  const g = k.geo;
  const X = HALF.x + 1, Z = HALF.z + 1, C = CORE_X + 1, K = KILLBOX_Z + 1;
  const lid = (x0: number, z0: number, x1: number, z1: number, y: number, tint: Rgb) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
    k.collide(cx, y + 0.4, cz, hx, 0.4, hz, 'metal');
    g.use('panel').tint(tint[0], tint[1], tint[2]).slab(cx, y + 0.4, cz, hx, 0.4, hz, 2.4, FACE.ny);
    g.use('concreteDark').tint(0.5).slab(cx, y + 0.4, cz, hx, 0.4, hz, 6, FACE.py);
    g.tint(1);
  };
  const low: Rgb = [0.3, 0.34, 0.4];
  lid(-X, -Z, X, -K, CEIL.low, low);
  lid(-X, K, X, Z, CEIL.low, low);
  lid(-X, -K, -C, K, CEIL.low, low);
  lid(C, -K, X, K, CEIL.low, low);
  lid(-C, -K, C, K, CEIL.high, [0.24, 0.27, 0.33]);
}

/** The bridge across the Killbox, the two stairs up to its west end, and the gantry it hangs from. */
function bridge(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const B = BRIDGE, y = B.y, w = B.z1 - B.z0;
  k.catwalk(B.x0, 0, B.x1, 0, y, w, 'none');
  spec.plan?.decks.push({ x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1 });
  const sx0 = STAIRS.x - STAIRS.w / 2, sx1 = STAIRS.x + STAIRS.w / 2;
  for (const s of [1, -1]) {
    const z = s * B.z1;
    // Rails, with a gap where the stair lands.
    k.rail([B.x0, y, z, sx0, y, z]);
    k.rail([sx1, y, z, B.x1, y, z]);
    k.stairs(STAIRS.x, s * STAIRS.zFoot, 0, STAIRS.x, s * STAIRS.zHead, y, STAIRS.w, 'steel', true);
    spec.plan?.decks.push({ x0: sx0, z0: Math.min(s * STAIRS.zFoot, s * STAIRS.zHead), x1: sx1, z1: Math.max(s * STAIRS.zFoot, s * STAIRS.zHead) });
    // A yellow nosing on the bridge's edge: the one line that says "this is the high ground".
    g.use('hazard').tint(0.85).box((B.x0 + B.x1) / 2, y - 0.1, z + s * 0.07, (B.x1 - B.x0) / 2, 0.1, 0.012, s > 0 ? FACE.pz : FACE.nz);
    g.tint(1);
  }
  // Gantry: two I-beams the length of the floor, hangers down to the bridge, and a hook rail under each beam.
  const top = CEIL.high - 0.9;
  for (const z of [-5.5, 5.5]) {
    k.ibeam(-CORE_X, top, z, CORE_X, top, z, 0.6, 0.34, 'steelDark');
    g.use('steel').tint(0.5, 0.55, 0.62);
    for (let x = -14; x <= 14; x += 2) {
      if (Math.abs(x - STAIRS.x) < 2.2) continue;
      g.box(x, top - 0.75, z, 0.015, 0.45, 0.015, FACE.sides);
      g.bevel(x, top - 1.26, z, 0.05, 0.07, 0.02, 0.01);
    }
    g.tint(1);
  }
  for (const x of [-8, 0, 8, 15.2]) {
    for (const z of [B.z0, B.z1]) {
      g.use('steelDark').tint(0.5).box(x, (y + top) / 2, z, 0.035, (top - y) / 2, 0.035, FACE.sides);
    }
    k.ibeam(x, top, -KILLBOX_Z, x, top, KILLBOX_Z, 0.5, 0.3, 'steelDark');
  }
  g.tint(1);
}

export function authorStructure(k: Kit, spec: MapSpec): void {
  slab(k);
  for (const w of [...SHELL, ...WALLS, ...CLERESTORY]) wall(k, spec, w);
  roofs(k);
  bridge(k, spec);
}
