/**
 * Salt Fault's bunker tunnels, built from the rectangles in plan.ts. The floor plan is rasterised on a one-metre grid; floors,
 * ceilings, walls, corner posts and lamps all come from that grid, so a corridor added to the plan is watertight without any
 * hand-placed wall. The salt slab above is the roof: 3.6 m of ground between a tank and a man in the tunnel.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { machine, pipe } from '../../kit/props';
import { bollards, type Rect, solid, wallFacing } from './parts';
import {
  FAULT_LEVEL, FAULT_PALETTE as P, FAULT_SHAFTS, FAULT_TUNNEL_CEIL, FAULT_TUNNELS, FAULTLINE_BOUNDS, type FaultShaft, shaftEnds,
} from './plan';

const X0 = FAULTLINE_BOUNDS.x0, Z0 = FAULTLINE_BOUNDS.z0;
const W = FAULTLINE_BOUNDS.x1 - X0, H = FAULTLINE_BOUNDS.z1 - Z0;
const NONE = 0, TUNNEL = 1, SHAFT = 2, WALL = 3;
const FLOOR = FAULT_LEVEL.tunnel;
const CEIL = FAULT_TUNNEL_CEIL;
const SHAFT_W = 5.7;

const inside = (t: number): boolean => t === TUNNEL || t === SHAFT;

/** The plan as cells: tunnel floor, stair shaft, and the ring of wall around both. */
export function tunnelCells(): Uint8Array {
  const c = new Uint8Array(W * H);
  const fill = (r: Rect, t: number) => {
    for (let z = r.z0; z < r.z1; z++) for (let x = r.x0; x < r.x1; x++) c[(z - Z0) * W + (x - X0)] = t;
  };
  for (const r of FAULT_TUNNELS) fill(r, TUNNEL);
  for (const s of FAULT_SHAFTS) fill(s, SHAFT);
  for (let iz = 1; iz < H - 1; iz++) {
    for (let ix = 1; ix < W - 1; ix++) {
      if (c[iz * W + ix] !== NONE) continue;
      let near = false;
      for (let dz = -1; dz <= 1 && !near; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (inside(c[(iz + dz) * W + ix + dx]!)) { near = true; break; }
      }
      if (near) c[iz * W + ix] = WALL;
    }
  }
  return c;
}

/** Every cell of one kind, as rectangles that do not overlap: a run along x, grown south while the next row matches. */
function merge(c: Uint8Array, kind: number): Rect[] {
  const used = new Uint8Array(W * H);
  const out: Rect[] = [];
  for (let iz = 0; iz < H; iz++) {
    for (let ix = 0; ix < W; ix++) {
      if (c[iz * W + ix] !== kind || used[iz * W + ix]) continue;
      let x1 = ix;
      while (x1 < W && c[iz * W + x1] === kind && !used[iz * W + x1]) x1++;
      let z1 = iz + 1;
      grow: while (z1 < H) {
        for (let x = ix; x < x1; x++) if (c[z1 * W + x] !== kind || used[z1 * W + x]) break grow;
        z1++;
      }
      for (let z = iz; z < z1; z++) used.fill(1, z * W + ix, z * W + x1);
      out.push({ x0: X0 + ix, z0: Z0 + iz, x1: X0 + x1, z1: Z0 + z1 });
    }
  }
  return out;
}

/** The floor rectangles of the tunnels, for tests and for placing things on them. */
export function tunnelFloors(): Rect[] {
  return merge(tunnelCells(), TUNNEL);
}

function shaftAt(x: number, z: number): FaultShaft | undefined {
  return FAULT_SHAFTS.find(s => x >= s.x0 && x < s.x1 && z >= s.z0 && z < s.z1);
}

/** True for a boundary that is a shaft's top edge: the way in, so no wall is drawn across it. */
function isEntry(s: FaultShaft | undefined, axis: 'x' | 'z', at: number): boolean {
  if (!s) return false;
  if (axis === 'z') return (s.low === 'z0' && at === s.z1) || (s.low === 'z1' && at === s.z0);
  return (s.low === 'x0' && at === s.x1) || (s.low === 'x1' && at === s.x0);
}

function dressWalls(k: Kit, c: Uint8Array): void {
  const opts = (shaft: boolean) => ({
    thick: 0.16, collide: false, cap: false, bay: 8, lift: 4.4, mat: 'concrete' as const, backing: 'concreteDark' as const,
    ...(shaft ? {} : { strip: { mat: 'emissiveWhite' as const, y: FLOOR + 1.55, h: 0.05 } }),
  });
  // Walls along x: the boundary between row iz - 1 (north) and row iz (south).
  for (let iz = 1; iz < H; iz++) {
    const z = Z0 + iz;
    let start = -1, key = 0;
    for (let ix = 0; ix <= W; ix++) {
      const a = ix < W ? c[(iz - 1) * W + ix]! : NONE, b = ix < W ? c[iz * W + ix]! : NONE;
      let now = 0;
      if (inside(a) && b === WALL && !isEntry(a === SHAFT ? shaftAt(X0 + ix, z - 1) : undefined, 'z', z)) now = a === SHAFT ? 2 : 1;
      else if (inside(b) && a === WALL && !isEntry(b === SHAFT ? shaftAt(X0 + ix, z) : undefined, 'z', z)) now = b === SHAFT ? 4 : 3;
      if (now === key) continue;
      if (key !== 0) {
        const shaft = key === 2 || key === 4;
        // 1, 2: the room is to the north, so the face looks north.
        wallFacing(k, X0 + start, z, X0 + ix, z, 0, key <= 2 ? -1 : 1, FLOOR, shaft ? 0 : CEIL, opts(shaft));
      }
      start = ix; key = now;
    }
  }
  // Walls along z: the boundary between column ix - 1 (west) and column ix (east).
  for (let ix = 1; ix < W; ix++) {
    const x = X0 + ix;
    let start = -1, key = 0;
    for (let iz = 0; iz <= H; iz++) {
      const a = iz < H ? c[iz * W + ix - 1]! : NONE, b = iz < H ? c[iz * W + ix]! : NONE;
      let now = 0;
      if (inside(a) && b === WALL && !isEntry(a === SHAFT ? shaftAt(x - 1, Z0 + iz) : undefined, 'x', x)) now = a === SHAFT ? 2 : 1;
      else if (inside(b) && a === WALL && !isEntry(b === SHAFT ? shaftAt(x, Z0 + iz) : undefined, 'x', x)) now = b === SHAFT ? 4 : 3;
      if (now === key) continue;
      if (key !== 0) {
        const shaft = key === 2 || key === 4;
        wallFacing(k, x, Z0 + start, x, Z0 + iz, key <= 2 ? -1 : 1, 0, FLOOR, shaft ? 0 : CEIL, opts(shaft));
      }
      start = iz; key = now;
    }
  }
  // A square post where the wall turns a corner, so two runs of panels never meet in a bare edge.
  const g = k.geo;
  for (let iz = 1; iz < H; iz++) {
    for (let ix = 1; ix < W; ix++) {
      const q = [c[(iz - 1) * W + ix - 1]!, c[(iz - 1) * W + ix]!, c[iz * W + ix - 1]!, c[iz * W + ix]!];
      const n = q.filter(inside).length;
      if (n !== 1 && n !== 3) continue;
      if (!q.some(t => t === WALL)) continue;
      const top = q.some(t => t === TUNNEL) ? CEIL : 0;
      g.use('concreteDark').tint(0.82, 0.84, 0.88);
      g.bevel(X0 + ix, (FLOOR + top) / 2, Z0 + iz, 0.24, (top - FLOOR) / 2, 0.24, 0.06);
    }
  }
  g.tint(1);
}

/** One stair: the treads, the header over the tunnel mouth, and above the salt a concrete hood or a low kerb. */
function buildShaft(k: Kit, s: FaultShaft): void {
  const g = k.geo;
  const { top, bottom } = shaftEnds(s);
  g.tint(0.86, 0.88, 0.92);
  k.stairs(bottom[0], bottom[2], FLOOR, top[0], top[2], 0, SHAFT_W, 'concrete', false);
  g.tint(1);

  const alongX = s.low === 'x0' || s.low === 'x1';
  // Unit vector from the bottom toward the top, and the one across.
  const dx = Math.sign(top[0] - bottom[0]), dz = Math.sign(top[2] - bottom[2]);
  const half = (alongX ? s.z1 - s.z0 : s.x1 - s.x0) / 2;
  const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
  const hoodTop = 3.0;

  // The header: the face of the ground over the tunnel's mouth, looking up the stair.
  g.use('concrete').tint(0.8, 0.82, 0.86);
  k.push(bottom[0], 0, bottom[2], Math.atan2(-dz, dx));
  g.slab(-0.02, CEIL / 2, 0, 0.02, -CEIL / 2, half, 3, FACE.px);
  g.use('steelDark').tint(1);
  g.bevel(0.12, CEIL - 0.02, 0, 0.2, 0.2, half, 0.05);
  g.use('hazard').tint(0.9, 0.86, 0.78);
  g.box(0.33, CEIL - 0.02, 0, 0.01, 0.13, half - 0.3, FACE.px);
  g.tint(1);
  k.pop();

  // Run of the stair in local terms: 0 at the bottom, `len` at the top.
  const len = alongX ? s.x1 - s.x0 : s.z1 - s.z0;
  const at = (u: number, v: number): [number, number] => alongX ? [bottom[0] + dx * u, cz + v] : [cx + v, bottom[2] + dz * u];

  if (s.hood) {
    // Three walls above the salt, standing on the edge of the hole, and a slab over them that carries on past the top step.
    const t = 0.6;
    for (const side of [-1, 1]) {
      const [ax, az] = at(-t, side * (half + t / 2));
      const [bx, bz] = at(len, side * (half + t / 2));
      const [nx, nz] = alongX ? [0, -side] : [-side, 0];
      wallFacing(k, ax, az, bx, bz, nx, nz, 0, hoodTop, { thick: t, back: true, bay: 4, lift: 3.2, cap: false, pilasters: false });
    }
    {
      const [ax, az] = at(-t / 2, -half);
      const [bx, bz] = at(-t / 2, half);
      wallFacing(k, ax, az, bx, bz, alongX ? -dx : 0, alongX ? 0 : -dz, 0, hoodTop, { thick: t, back: true, bay: 4, lift: 3.2, cap: false, pilasters: false, plinth: false });
    }
    const [r0x, r0z] = at(-t - 0.3, -half - t - 0.3);
    const [r1x, r1z] = at(len + 1.6, half + t + 0.3);
    solid(k, 'concrete', P.bunker, Math.min(r0x, r1x), hoodTop, Math.min(r0z, r1z), Math.max(r0x, r1x), hoodTop + 0.55, Math.max(r0z, r1z), { bev: 0.16 });
    // A dark steel fascia over the way in, with a thin line of light under it.
    const [fx, fz] = at(len + 1.6, 0);
    k.push(fx, 0, fz, Math.atan2(-dz, dx));
    g.use('steelDark').bevel(0.04, hoodTop - 0.22, 0, 0.1, 0.2, half + 0.5, 0.04);
    g.use('emissiveWhite').box(0.02, hoodTop - 0.44, 0, 0.04, 0.02, half - 0.4, FACE.ny | FACE.px | FACE.nx);
    k.pop();
    const [lx, lz] = at(len * 0.55, 0);
    k.lampBar(lx, hoodTop - 0.19, lz, alongX ? 0 : Math.PI / 2, 2.2, 'white', 20, 11);
  } else {
    // No hood: a kerb round the hole so nothing rolls in, open at the top step.
    const kt = 0.5, kh = 1.1;
    for (const side of [-1, 1]) {
      const [ax, az] = at(-kt, side * (half + kt / 2));
      const [bx, bz] = at(len, side * (half + kt / 2));
      solid(k, 'concrete', P.bunker, Math.min(ax, bx) - (alongX ? 0 : kt / 2), 0, Math.min(az, bz) - (alongX ? kt / 2 : 0),
        Math.max(ax, bx) + (alongX ? 0 : kt / 2), kh, Math.max(az, bz) + (alongX ? kt / 2 : 0), { bev: 0.1 });
    }
    const [ax, az] = at(-kt / 2, -half - kt);
    const [bx, bz] = at(-kt / 2, half + kt);
    solid(k, 'concrete', P.bunker, Math.min(ax, bx) - (alongX ? kt / 2 : 0), 0, Math.min(az, bz) - (alongX ? 0 : kt / 2),
      Math.max(ax, bx) + (alongX ? kt / 2 : 0), kh, Math.max(az, bz) + (alongX ? 0 : kt / 2), { bev: 0.1 });
  }

  // Bollards across the way in, a little back from the top step: every other metre stays open.
  const [b0x, b0z] = at(len + 2.5, -half + 0.5);
  const [b1x, b1z] = at(len + 2.5, half - 0.5);
  bollards(k, b0x, b0z, b1x, b1z, 0, P.concrete);

  // Light at the foot of the stair, inside the tunnel mouth.
  const [mx, mz] = at(2.5, 0);
  k.light(mx, FLOOR + 3.2, mz, P.tunnelLamp, 20, 11);
}

/** Staggered blast walls across the trunk: each leaves 2.6 m to pass, on opposite sides, so no shot runs the tunnel's length. */
function baffle(k: Kit, x: number, z0: number, z1: number, flip: boolean): void {
  const mid = (z0 + z1) / 2;
  // `flip` swaps which of the pair stands on the north wall, so the east half of the trunk mirrors the west.
  const north = flip ? x + 5 : x, south = flip ? x : x + 5;
  solid(k, 'concrete', P.bunker, north, FLOOR, z0, north + 1, CEIL, mid + 0.4, { bev: 0.1 });
  solid(k, 'concrete', P.bunker, south, FLOOR, mid - 0.4, south + 1, CEIL, z1, { bev: 0.1 });
  const g = k.geo;
  g.use('hazard').tint(0.9, 0.86, 0.78);
  g.box(north + 0.5, FLOOR + 1.2, mid + 0.42, 0.5, 0.16, 0.01, FACE.pz);
  g.box(south + 0.5, FLOOR + 1.2, mid - 0.42, 0.5, 0.16, 0.01, FACE.nz);
  g.tint(1);
}

export function authorTunnels(k: Kit): void {
  const g = k.geo;
  const c = tunnelCells();

  // Floors and ceilings over the union of the plan, in pieces that do not overlap.
  for (const r of merge(c, TUNNEL)) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, hx = (r.x1 - r.x0) / 2, hz = (r.z1 - r.z0) / 2;
    g.use('concrete').tint(0.62, 0.64, 0.69);
    g.gridStep(r.x0, FLOOR, r.z1, r.x1 - r.x0, 0, 0, 0, 0, r.z0 - r.z1, 3);
    g.use('concreteDark').tint(0.7, 0.72, 0.78);
    g.gridStep(r.x0, CEIL, r.z0, r.x1 - r.x0, 0, 0, 0, 0, r.z1 - r.z0, 3);
    g.tint(1);
    k.collide(cx, FLOOR - 0.3, cz, hx, 0.3, hz, 'concrete');

    // Lamps down the long way, two rows in a room.
    const alongX = hx >= hz;
    const long = (alongX ? hx : hz) * 2, short = (alongX ? hz : hx) * 2;
    const n = Math.max(1, Math.round(long / 15));
    const rows = short > 9 ? [-short / 4, short / 4] : [0];
    for (let i = 0; i < n; i++) {
      const u = -long / 2 + ((i + 0.5) / n) * long;
      for (const v of rows) {
        const x = alongX ? cx + u : cx + v, z = alongX ? cz + v : cz + u;
        k.lampBar(x, CEIL - 0.19, z, alongX ? 0 : Math.PI / 2, 2.4, 'white', 22, 12);
      }
    }
  }

  // Walls: solid from under the floor to the ground slab's underside.
  for (const r of merge(c, WALL)) {
    k.collide((r.x0 + r.x1) / 2, (FLOOR - 0.6 + CEIL) / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, (CEIL - FLOOR + 0.6) / 2, (r.z1 - r.z0) / 2, 'concrete');
  }
  dressWalls(k, c);
  for (const s of FAULT_SHAFTS) buildShaft(k, s);

  // The trunk: blast baffles, a service pipe run under the ceiling and a painted centre line.
  const trunk = FAULT_TUNNELS.find(t => t.id === 'trunk')!;
  for (const x of [-90, -40]) baffle(k, x, trunk.z0, trunk.z1, false);
  for (const x of [34, 84]) baffle(k, x, trunk.z0, trunk.z1, true);
  for (const sx of [-1, 1]) {
    pipe(k, [sx * 100, CEIL - 0.5, trunk.z0 + 0.5, sx * 12, CEIL - 0.5, trunk.z0 + 0.5], 0.16, 'steel', 9, 6);
    pipe(k, [sx * 100, CEIL - 0.9, trunk.z0 + 0.45, sx * 12, CEIL - 0.9, trunk.z0 + 0.45], 0.09, 'rust', 9, 5);
  }
  g.use('paintYellow').tint(0.7, 0.6, 0.3);
  for (let x = trunk.x0 + 12; x < trunk.x1 - 12; x += 8) g.box(x, FLOOR + 0.012, (trunk.z0 + trunk.z1) / 2, 1.6, 0.004, 0.07, FACE.py);
  const branch = FAULT_TUNNELS.find(t => t.id === 'north_branch')!;
  for (let z = branch.z0 + 4; z < branch.z1 - 2; z += 8) g.box(0, FLOOR + 0.012, z, 0.07, 0.004, 1.6, FACE.py);
  g.tint(1);
  pipe(k, [branch.x0 + 0.5, CEIL - 0.5, branch.z0 + 2, branch.x0 + 0.5, CEIL - 0.5, branch.z1 - 2], 0.14, 'steel', 9, 6);

  // Rooms: plant in the maintenance bays, racks and crates in the stores, a generator in the hub.
  for (const sx of [-1, 1]) {
    machine(k, sx * 11.2, FLOOR, -42, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 4.5, 2.6, 1.8);
    machine(k, sx * 60, FLOOR, -0.4, 0, 5, 2.4, 1.6);
    solid(k, 'steelDark', [0.5, 0.54, 0.6], sx * 66 - 1, FLOOR, -7.4, sx * 66 + 1, FLOOR + 1.3, -5.4, { bev: 0.07 });
    solid(k, 'panel', [0.42, 0.46, 0.52], sx * 55 - 1.1, FLOOR, -3.6, sx * 55 + 1.1, FLOOR + 1.5, -1.6, { bev: 0.07 });
    solid(k, 'concrete', P.bunker, sx * 107 - 1.5, FLOOR, -17.2, sx * 107 + 1.5, FLOOR + 1.2, -16.4, { bev: 0.08 });
    solid(k, 'concrete', P.bunker, sx * 107 - 1.5, FLOOR, -7.6, sx * 107 + 1.5, FLOOR + 1.2, -6.8, { bev: 0.08 });
  }
  machine(k, 0, FLOOR, -17.8, 0, 6, 2.8, 1.8);
  for (const sx of [-1, 1]) solid(k, 'concrete', P.bunker, sx * 6.5 - 0.5, FLOOR, -9.5, sx * 6.5 + 0.5, CEIL, -8.5, { bev: 0.1 });
  solid(k, 'concrete', P.bunker, -1.6, FLOOR, -72, 1.6, FLOOR + 1.2, -71.2, { bev: 0.08 });
}
