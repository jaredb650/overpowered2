/**
 * The shaft lock and the Drop (plan.ts: `shaftlock`, `shaft`).
 *
 * The Drop is a service shaft 40 m by 44 m and 32 m deep. One ramp, 5 m wide, runs once round its walls in four legs with
 * a landing in each corner. The second leg (west) is broken: 18 m of deck gone. Beside the gap the west wall carries the
 * wall-run panel, an orange band that slopes down with the run, and half way along it a ledge for the Stakegun. The west
 * wall is one flat collider top to bottom, and the panel is paint on it, so a run never meets a seam.
 *
 * The Bailiffs cannot make the jump: their stair is a caged scaffold tower beside the top landing, sixteen flights of
 * `STAIR_TOWER.flight` metres. Its half-landings slope a hand's width from lane to lane: a flat landing at a height that
 * is not one of the map's levels would get no nav nodes (src/world/nav.ts, `levels`).
 *
 * Red lamps outline the winding gear above. Warm lights mark the descent and cold white picks out the freight lift.
 */
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { plume } from '../../kit/plume';
import { pipe, rebar, rubble, vent } from '../../kit/props';
import type { MapSpec } from '../spec';
import {
  CEIL, GATES, LANDINGS, LEAPER_HOLDS, LIFT, LV, RAMP_BREAK, RAMP_LEGS, SHAFT, SPACES, STAIR_TOWER, SUMP_WORKS_ANCHORS, type Vec3, westLegY,
} from './plan';
import { age, BLOOD, COLD_WHITE, drips, GREASE, lamp, lid, mark, numerals, portal, RUST_RUN, sign, slabFloor, SODIUM, stain, wall } from './shell';

const F = LV.floor;
const S = SHAFT;
const B = S.floorY;
const TOP = S.topY + CEIL.shaft;
const LOCK = SPACES.find(s => s.id === 'shaftlock')!;
/** Its own stream: the kit's also places things that have colliders. */
let rng = mulberry32(0);
/** The middle of the void: the side of a ramp that faces it is the open side. */
const MID_X = (S.void.x0 + S.void.x1) / 2, MID_Z = (S.void.z0 + S.void.z1) / 2;

function lockRoom(k: Kit, spec: MapSpec): void {
  const { x0, x1, z0, z1 } = LOCK;
  const top = F + CEIL.airlock;
  slabFloor(k, 'steel', [0.56, 0.62, 0.7], x0, z0 - 1, x1 - 0.5, z1 + 1, F);
  wall(k, spec, { axis: 'x', at: z0 - 0.5, thick: 1, from: x0, to: x1, y0: F, y1: top + 1, hi: 'steel' });
  wall(k, spec, { axis: 'x', at: z1 + 0.5, thick: 1, from: x0, to: x1, y0: F, y1: top + 1, lo: 'steel' });
  lid(k, x0 + 0.5, z0 - 1, x1, z1 + 1, top, [0.24, 0.28, 0.34]);
  const zc = (z0 + z1) / 2;
  for (const u of [-2.2, 0, 2.2]) mark(k, 'hazard', 0.8, x0 + 2.4, zc + u - 0.2, x1 - 1.4, zc + u + 0.2, F + 0.012);
  pipe(k, [x0 + 1.6, top - 0.35, z0 + 0.3, x1 - 0.6, top - 0.35, z0 + 0.3], 0.1, 'steel', 4);
  pipe(k, [x0 + 1.6, top - 0.3, z1 - 0.3, x1 - 0.6, top - 0.3, z1 - 0.3], 0.07, 'rust', 4);
  sign(k, 'THE LIFT IS UNDER REVIEW', (x0 + x1) / 2 + 0.5, F + 2.6, z0 + 0.13, 0, 4.4);
  sign(k, 'GAP AHEAD', (x0 + x1) / 2 + 0.5, F + 2.6, z1 - 0.13, Math.PI, 2.6);
  lamp(k, (x0 + x1) / 2 + 0.5, top - 0.2, zc, 0, 1.6, 'white', 30, 12);
}

function shell(k: Kit, spec: MapSpec): void {
  const y0 = B - 1, y1 = TOP + 1;
  // The drop door (G7) stands open onto the top landing. Its leaf runs on the shaft's face of the east wall.
  const drop = portal(k, spec, GATES.dropDoor, { lo: S.x1 - 0.3, hi: S.x1 + 1.75, sign: 'GATE 7', signSide: -1, housing: -1 });
  const rz = { axis: 'z', thick: 1.5, y0, y1 } as const;
  wall(k, spec, { ...rz, at: S.x0 - 0.75, from: S.z0 - 1.5, to: S.z1 + 1.5, hi: 'rock' });
  wall(k, spec, { ...rz, at: S.x1 + 0.75, from: S.z0 - 1.5, to: LOCK.z0, lo: 'rock' });
  wall(k, spec, {
    ...rz, at: S.x1 + 0.75, from: LOCK.z0, to: LOCK.z1, lo: 'rock', hi: 'steel', hiClip: [F, F + CEIL.airlock], base: F, holes: [drop],
  });
  wall(k, spec, { ...rz, at: S.x1 + 0.75, from: LOCK.z1, to: S.z1 + 1.5, lo: 'rock' });
  const rx = { axis: 'x', thick: 1.5, y0, y1, from: S.x0 - 1.5, to: S.x1 + 1.5 } as const;
  wall(k, spec, { ...rx, at: S.z0 - 0.75, hi: 'rock' });
  wall(k, spec, { ...rx, at: S.z1 + 0.75, lo: 'rock' });
  slabFloor(k, 'concrete', [0.62, 0.68, 0.78], S.x0, S.z0, S.x1, S.z1, B, 2);
  lid(k, S.x0 - 1.5, S.z0 - 1.5, S.x1 + 1.5, S.z1 + 1.5, TOP, [0.3, 0.33, 0.38], 'concreteDark', 6);
}

/** The top landing: the head of a pier that stands on the shaft floor, so the ramp's last leg ends against its foot. */
function pier(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const T = LANDINGS.top;
  const cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2, hx = (T.x1 - T.x0) / 2, hz = (T.z1 - T.z0) / 2;
  k.collide(cx, (B + T.y) / 2, cz, hx, (T.y - B) / 2, hz, 'concrete');
  g.use('concrete').tint(0.86, 0.9, 0.96).gridStep(T.x0, T.y, T.z1, T.x1 - T.x0, 0, 0, 0, 0, T.z0 - T.z1, 2);
  g.use('concrete').tint(0.66, 0.72, 0.82).slab(cx, (B + T.y) / 2, cz, hx, (T.y - B) / 2, hz, 2, FACE.nz | FACE.nx);
  g.use('steelDark').tint(0.3, 0.33, 0.38);
  for (let y = Math.ceil(B / 4) * 4 + 4; y < T.y; y += 4) {
    g.box(cx, y, T.z0 - 0.012, hx, 0.035, 0.012, FACE.nz);
    g.box(T.x0 - 0.012, y, cz, 0.012, 0.035, hz, FACE.nx);
  }
  g.use('steelDark').tint(0.4, 0.44, 0.5).bevel(cx, T.y - 0.1, T.z0 - 0.05, hx, 0.12, 0.07, 0.02);
  g.tint(1);
  mark(k, 'hazard', 0.82, T.x0, T.z0 + 0.05, T.x1, T.z0 + 0.4, T.y + 0.012);
  k.rail([T.x1, T.y, T.z0, T.x0, T.y, T.z0, T.x0, T.y, STAIR_TOWER.z0]);
  spec.plan?.decks.push({ x0: T.x0, z0: T.z0, x1: T.x1, z1: T.z1 });
  lamp(k, cx, TOP - 2.2, cz + 2, 0, 2.4, 'white', 60, 18, 1.95);
}

/** Unit vector across a leg, toward the void. */
function inward(a: Vec3, b: Vec3): [number, number] {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const l = Math.hypot(dx, dz);
  let nx = -dz / l, nz = dx / l;
  const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
  if (nx * (MID_X - mx) + nz * (MID_Z - mz) < 0) { nx = -nx; nz = -nz; }
  return [nx, nz];
}

/**
 * A stretch of ramp deck from `a` to `b`: the slab, ribs across it for grip, a hazard line and red studs down its open
 * edge, a rail there (never a collider), and a bracket to the wall every few metres. `railFrom` skips the head of the rail.
 */
function deck(k: Kit, a: Vec3, b: Vec3, w: number, railFrom = 0): void {
  const g = k.geo;
  const [nx, nz] = inward(a, b);
  k.ramp(a[0], a[2], a[1], b[0], b[2], b[1], w, 'concrete', 0.8, true);
  // In the ramp's frame +Z is the right of travel; the open side is whichever of the two faces the void.
  const dx = b[0] - a[0], dz = b[2] - a[2], flat = Math.hypot(dx, dz);
  const open = (-dz / flat) * nx + (dx / flat) * nz > 0 ? 1 : -1;
  k.along(a[0], a[1], a[2], b[0], b[1], b[2], len => {
    g.use('steelDark').tint(0.36);
    for (let u = 0.8; u < len - 0.4; u += 1.6) g.box(u, 0.014, 0, 0.05, 0.001, w / 2 - 0.3, FACE.py);
    g.use('hazard').tint(0.8).box(len / 2, 0.013, open * (w / 2 - 0.16), len / 2, 0.001, 0.1, FACE.py);
    g.tint(1).use('emissiveRed');
    for (let u = 1.5; u < len - 0.5; u += 4) g.box(u, 0.03, open * (w / 2 - 0.03), 0.06, 0.03, 0.02, FACE.all);
  });
  const p = (f: number, off: number, dy = 0): [number, number, number] =>
    [a[0] + (b[0] - a[0]) * f + nx * off, a[1] + (b[1] - a[1]) * f + dy, a[2] + (b[2] - a[2]) * f + nz * off];
  if (railFrom < 1) k.rail([...p(railFrom, w / 2), ...p(1, w / 2)]);
  const n = Math.max(1, Math.round(flat / 6));
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n;
    const [ox, oy, oz] = p(f, w / 2 - 0.4, -0.85), [ix, iy, iz] = p(f, -w / 2 + 0.05, -3.6);
    k.beam(ox, oy, oz, ix, iy, iz, 0.08, 0.12, 'steelDark');
  }
}

/** A corner landing: a slab on brackets, a rail round the corner that hangs over the void, one dim lamp on the wall. */
function landing(k: Kit, spec: MapSpec, L: { x0: number; x1: number; z0: number; z1: number; y: number }, glow: number): void {
  const g = k.geo;
  k.floor('concrete', L.x0, L.z0, L.x1, L.z1, L.y, 1.0, 3);
  spec.plan?.decks.push({ x0: L.x0, z0: L.z0, x1: L.x1, z1: L.z1 });
  const west = (L.x0 + L.x1) / 2 < MID_X, north = (L.z0 + L.z1) / 2 < MID_Z;
  // The landing's corner over the void, and where the void's own edges cross its sides.
  const cx = west ? L.x1 : L.x0, cz = north ? L.z1 : L.z0;
  const vx = west ? S.void.x0 : S.void.x1, vz = north ? S.void.z0 : S.void.z1;
  k.rail([cx, L.y, vz, cx, L.y, cz, vx, L.y, cz]);
  g.use('hazard').tint(0.8);
  g.box(cx + (west ? -0.15 : 0.15), L.y + 0.012, (cz + vz) / 2, 0.1, 0.001, Math.abs(cz - vz) / 2, FACE.py);
  g.box((cx + vx) / 2, L.y + 0.012, cz + (north ? -0.15 : 0.15), Math.abs(cx - vx) / 2, 0.001, 0.1, FACE.py);
  g.tint(1);
  // Brackets under the two inner corners, back to the walls.
  const wx = west ? L.x0 : L.x1, wz = north ? L.z0 : L.z1;
  k.beam(cx + (west ? -0.4 : 0.4), L.y - 1.05, wz + (north ? 0.5 : -0.5), cx + (west ? -0.4 : 0.4), L.y - 4.4, wz + (north ? 0.05 : -0.05), 0.1, 0.14, 'steelDark');
  k.beam(wx + (west ? 0.5 : -0.5), L.y - 1.05, cz + (north ? -0.4 : 0.4), wx + (west ? 0.05 : -0.05), L.y - 4.4, cz + (north ? -0.4 : 0.4), 0.1, 0.14, 'steelDark');
  // A caged bulb in the corner of the walls.
  const lx = wx + (west ? 0.08 : -0.08), lz = wz + (north ? 1.6 : -1.6);
  g.use('steelDark').tint(0.4).bevel(lx + (west ? 0.06 : -0.06), L.y + 2.6, lz, 0.08, 0.22, 0.16, 0.02);
  g.tint(1).use('emissiveWhite').box(lx + (west ? 0.17 : -0.17), L.y + 2.6, lz, 0.03, 0.14, 0.09, FACE.all);
  if (glow > 0) k.light(wx + (west ? 1.6 : -1.6), L.y + 2.2, lz, COLD_WHITE, glow, 10);
}

/** The break in the west leg: two sheared lips with their bars out, paint and signs before the near one, wreck below. */
function ramps(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const south = RAMP_LEGS[0]!, west = RAMP_LEGS[1]!, north = RAMP_LEGS[2]!, east = RAMP_LEGS[3]!;
  const w = S.rampWidth;
  const near = RAMP_BREAK.nearLip, far = RAMP_BREAK.farLip;
  // The stair tower stands against the first six metres of the south leg: no rail there.
  const towerSpan = (south.from[0] - STAIR_TOWER.x0) / (south.from[0] - south.to[0]);
  deck(k, south.from, south.to, w, towerSpan);
  deck(k, west.from, near, w);
  deck(k, far, west.to, w);
  deck(k, north.from, north.to, w);
  deck(k, east.from, east.to, w);
  landing(k, spec, LANDINGS.southWest, 30);
  landing(k, spec, LANDINGS.northWest, 26);
  landing(k, spec, LANDINGS.northEast, 24);
  for (const leg of [south, north, east]) {
    spec.plan?.decks.push({
      x0: Math.min(leg.from[0], leg.to[0]) - (leg.from[0] === leg.to[0] ? w / 2 : 0), z0: Math.min(leg.from[2], leg.to[2]) - (leg.from[2] === leg.to[2] ? w / 2 : 0),
      x1: Math.max(leg.from[0], leg.to[0]) + (leg.from[0] === leg.to[0] ? w / 2 : 0), z1: Math.max(leg.from[2], leg.to[2]) + (leg.from[2] === leg.to[2] ? w / 2 : 0),
    });
  }
  spec.plan?.decks.push({ x0: S.x0, z0: near[2], x1: S.x0 + w, z1: west.from[2] }, { x0: S.x0, z0: west.to[2], x1: S.x0 + w, z1: far[2] });

  // Sheared lips: reinforcing bars out of both, a hazard band and loose concrete before the near one.
  rebar(k, near[0], near[1], near[2], Math.PI, w - 0.6, 9);
  rebar(k, far[0], far[1], far[2], 0, w - 0.6, 9);
  k.along(west.from[0], west.from[1], west.from[2], near[0], near[1], near[2], len => {
    g.use('hazard').tint(0.85).box(len - 0.55, 0.014, 0, 0.4, 0.001, w / 2, FACE.py);
    g.use('paintYellow').tint(0.85, 0.6, 0.12).box(len - 1.2, 0.014, 0, 0.08, 0.001, w / 2, FACE.py);
    g.tint(1);
  });
  // The break itself: the deck's section, torn, with the lit face of the concrete showing and slabs still hanging by their steel.
  for (const [lip, dir] of [[near, -1], [far, 1]] as const) {
    const [lx, ly, lz] = lip;
    for (let i = 0; i < 9; i++) {
      const u = -w / 2 + 0.28 + i * 0.555, s = 0.2 + rng() * 0.26;
      k.push(lx + u, ly - 0.3 - rng() * 0.3, lz + dir * (0.02 + s * 0.35), rng() * 0.7, (rng() - 0.5) * 0.7, (rng() - 0.5) * 0.7);
      g.use('concrete').tint(0.9 + rng() * 0.1).bevel(0, 0, 0, 0.32, s, s * 0.8, 0.05);
      k.pop();
    }
    for (const [u, len, tip] of [[-1.5, 1.9, 1.05], [1.1, 1.35, 1.25]] as const) {
      g.use('rust').tint(1, 0.75, 0.6);
      for (const e of [-0.4, 0, 0.4]) g.tube([lx + u + e, ly - 0.3, lz, lx + u + e, ly - 0.42, lz + dir * 0.5, lx + u + e, ly - 0.95, lz + dir * 0.85], 0.024, 5);
      k.push(lx + u, ly - 0.85 - len / 2, lz + dir * (0.85 + (len / 2) * Math.cos(tip) * 0.5), 0.1 * dir, 0, 0);
      g.use('concrete').tint(0.74, 0.78, 0.84).bevel(0, 0, 0, 0.75, len / 2, 0.24, 0.06);
      k.pop();
    }
  }
  // A work lamp on each lip, thrown across the gap: what is missing is the first thing seen from the landing.
  k.light(near[0] + 1.4, near[1] + 2.2, near[2] - 1.5, COLD_WHITE, 30, 9);
  k.light(far[0] + 1.4, far[1] + 2.4, far[2] + 1.5, COLD_WHITE, 32, 9);

  // Chips on the deck by the open edge: small, so nothing here looks like something to walk round.
  for (let i = 0; i < 7; i++) {
    const z = near[2] + 0.3 + k.rng() * 1.6, s = 0.05 + k.rng() * 0.09;
    k.push(near[0] + 0.6 + k.rng() * 1.7, westLegY(z) + s * 0.5, z, k.rand(0, 6.28), k.rand(-0.4, 0.4), k.rand(-0.4, 0.4));
    g.use('concrete').tint(k.rand(0.5, 0.8)).bevel(0, 0, 0, s * 1.6, s * 0.6, s * 1.2, s * 0.2);
    k.pop();
  }
  g.tint(1);
  const sy = near[1] + 2.4, sz = (west.from[2] + near[2]) / 2 + 0.4;
  sign(k, 'GAP AHEAD', S.x0 + 0.13, sy + 0.5, sz, Math.PI / 2, 2.6, true);
  sign(k, 'WALL RUN', S.x0 + 0.13, sy - 0.35, sz, Math.PI / 2, 2.6, true);

  // What came down: three slabs of deck on the shaft floor under the gap.
  const mz = (near[2] + far[2]) / 2;
  for (const [ox, oz, yaw, pitch, roll] of [[0.4, 2.6, 0.3, 0.16, 0.22], [1.6, -2.2, -0.5, -0.1, -0.3], [-0.4, -6.4, 1.2, 0.3, 0.08]] as const) {
    k.push(near[0] + ox, B + 0.75, mz + oz, yaw, pitch, roll);
    g.use('concrete').tint(0.5, 0.53, 0.58).bevel(0, 0, 0, 2.3, 0.4, 1.7, 0.07);
    k.collide(0, 0, 0, 2.3, 0.4, 1.7, 'concrete');
    k.pop();
    rebar(k, near[0] + ox, B + 1.2, mz + oz + 1.4, yaw, 3, 5);
  }
  rubble(k, near[0] + 0.6, B, mz, 4, 22, 'concrete');
}

/**
 * The wall-run panel and the Stakegun ledge. The panel is a five-metre band on the west wall that slopes down with the
 * run, from the near lip to the far one, inside the box plan.RAMP_BREAK.wallRun gives it.
 */
function wallRun(k: Kit): void {
  const g = k.geo;
  const P = RAMP_BREAK.wallRun;
  const px = P.x + 0.03, band = 5, fall = P.y1 - P.y0 - band;
  const len = P.z0 - P.z1;
  const topAt = (z: number) => P.y1 - (fall * (P.z0 - z)) / len;
  const steps = 6;
  g.use('paintYellow').tint(1, 0.6, 0.1);
  for (let i = 0; i < steps; i++) {
    const za = P.z0 - (len * i) / steps, zb = P.z0 - (len * (i + 1)) / steps;
    g.quad(px, topAt(za) - band, za, px, topAt(zb) - band, zb, px, topAt(zb), zb, px, topAt(za), za);
  }
  // Chevrons point the way of the run.
  g.use('steelDark').tint(0.12);
  for (let zc = P.z0 - 1.9; zc > P.z1 + 1; zc -= 2.6) {
    const yc = topAt(zc) - band / 2, ya = topAt(zc + 1.2) - band / 2, x = px + 0.006;
    g.quad(x, yc, zc, x, yc, zc - 0.55, x, ya + 1.6, zc + 0.65, x, ya + 1.6, zc + 1.2);
    g.quad(x, ya - 1.6, zc + 1.2, x, ya - 1.6, zc + 0.65, x, yc, zc - 0.55, x, yc, zc);
  }
  // A steel frame round it and one thin line of warm light along its top edge.
  for (const d of [0, -band]) k.beam(px + 0.03, topAt(P.z0) + d, P.z0, px + 0.03, topAt(P.z1) + d, P.z1, 0.05, 0.1, 'steelDark');
  g.use('steelDark').tint(0.4, 0.44, 0.5);
  for (const z of [P.z0, P.z1]) g.bevel(px + 0.03, topAt(z) - band / 2, z, 0.05, band / 2 + 0.1, 0.1, 0.02);
  g.tint(1);
  k.beam(px + 0.02, topAt(P.z0) + 0.22, P.z0 - 0.3, px + 0.02, topAt(P.z1) + 0.22, P.z1 + 0.3, 0.012, 0.022, 'emissiveOrange');
  for (const f of [0.25, 0.75]) {
    const z = P.z0 - len * f;
    k.light(P.x + 2.6, topAt(z) - 1.2, z, SODIUM, 13, 7);
  }

  // The ledge half way along, with a backboard for the Stakegun's rack.
  const E = RAMP_BREAK.ledge;
  const ez = (E.z0 + E.z1) / 2, hw = (E.z1 - E.z0) / 2;
  k.floor('steel', E.x0, E.z0, E.x1, E.z1, E.y, 0.3, 2, 'metal');
  g.use('hazard').tint(0.85).box(E.x1 + 0.004, E.y - 0.15, ez, 0.004, 0.14, hw, FACE.px);
  for (const s of [1, -1]) k.beam(E.x1 - 0.2, E.y - 0.32, ez + s * (hw - 0.4), E.x0 + 0.05, E.y - 1.9, ez + s * (hw - 0.4), 0.06, 0.09, 'steelDark');
  g.use('steelDark').tint(0.3, 0.33, 0.38).bevel(E.x0 + 0.08, E.y + 1.15, ez, 0.05, 0.85, 1.2, 0.02);
  g.tint(1).use('emissiveOrange').box(E.x0 + 0.14, E.y + 2.08, ez, 0.012, 0.015, 1.05, FACE.px | FACE.ny);
  // The rack's own lamp, and a rifle's outline painted on the board: a gun hangs here, whoever has it now.
  k.light(E.x1 + 0.6, E.y + 1.9, ez, COLD_WHITE, 26, 7);
  k.push(E.x0 + 0.136, E.y + 1.3, ez, Math.PI / 2);
  g.use('paintWhite').tint(0.8, 0.82, 0.84);
  for (const [u, v, a, b] of [[0, 0.06, 0.34, 0.075], [0.62, 0.09, 0.3, 0.028], [-0.6, 0.0, 0.26, 0.05], [-0.08, -0.17, 0.05, 0.13], [0.2, -0.13, 0.06, 0.1]] as const) g.box(u, v, 0, a, b, 0.001, FACE.pz);
  k.pop();
  sign(k, 'ARMOURY', E.x0 + 0.16, E.y + 2.55, ez, Math.PI / 2, 1.8, true);
}

/**
 * The Bailiffs' stair. Flights run east and west in two lanes; a landing at each end turns the walker from one lane to
 * the other and falls a little as it does. The cage is mesh on the west and south, mesh on the north but for the top
 * storey (where the sixth Bailiff goes over the rail) and the way out at the foot, and open to the pier on the east.
 */
function stairTower(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const T = STAIR_TOWER;
  const DEPTH = 1.5, LANE = 2.7, FALL = 0.2;
  const xE = T.x1 - DEPTH, xW = T.x0 + DEPTH;
  const zN = T.z0 + 0.1 + LANE / 2, zS = T.z1 - 0.1 - LANE / 2;
  const cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2, half = (T.z1 - T.z0) / 2;
  const flights = Math.round((T.topY - T.floorY) / T.flight);
  const cageTop = T.topY + 2.4;
  spec.plan?.decks.push({ x0: T.x0, z0: T.z0, x1: T.x1, z1: T.z1 });

  // Head of the stair: a flat grating level with the pier.
  g.use('grate').tint(0.8).slab((xE + T.x1) / 2, T.topY - 0.04, cz, DEPTH / 2, 0.04, half, 2, FACE.py | FACE.ny);
  k.collide((xE + T.x1) / 2, T.topY - 0.1, cz, DEPTH / 2, 0.1, half, 'grate', false);

  let y: number = T.topY;
  for (let i = 0; i < flights; i++) {
    const north = i % 2 === 0, last = i === flights - 1;
    const z = north ? zN : zS;
    const ax = north ? xE : xW, bx = north ? xW : xE;
    const y1 = last ? T.floorY : y - (T.flight - FALL);
    k.stairs(ax, z, y, bx, z, y1, LANE, 'steel', false);
    for (const s of [1, -1]) k.rail([ax, y, z + (s * LANE) / 2, bx, y1, z + (s * LANE) / 2], 1.05, 1.6);
    y = y1;
    if (last) break;
    // The landing this flight comes down onto, sloping to the other lane.
    const lx = north ? (T.x0 + xW) / 2 : (xE + T.x1) / 2;
    const za = z, zb = north ? zS : zN;
    k.along(lx, y, za, lx, y - FALL, zb, len => {
      g.use('grate').tint(0.8).slab(len / 2, -0.04, 0, half, 0.04, DEPTH / 2, 2, FACE.py | FACE.ny);
      g.use('steelDark').tint(0.4);
      for (const s of [1, -1]) g.box(len / 2, -0.12, (s * DEPTH) / 2, half, 0.09, 0.04, FACE.all);
      k.collide(len / 2, -0.1, 0, half, 0.1, DEPTH / 2, 'grate', false);
    });
    y -= FALL;
  }
  g.tint(1);

  // Four posts, a ring of beams every four metres, cross-bracing up the west face.
  const mid = (T.floorY + cageTop) / 2, hh = (cageTop - T.floorY) / 2;
  for (const px of [T.x0 + 0.14, T.x1 - 0.14]) for (const pz of [T.z0 + 0.14, T.z1 - 0.14]) {
    g.use('steelDark').tint(0.36, 0.4, 0.46).bevel(px, mid, pz, 0.14, hh, 0.14, 0.03);
    k.collide(px, mid, pz, 0.14, hh, 0.14, 'metal', false);
  }
  const rings: number[] = [];
  for (let ry = T.floorY + 4; ry < cageTop - 0.5; ry += 4) rings.push(ry);
  rings.push(cageTop);
  rings.forEach((ry, i) => {
    k.beam(T.x0, ry, T.z0, T.x0, ry, T.z1, 0.07, 0.09, 'steelDark');
    k.beam(T.x0, ry, T.z1, T.x1, ry, T.z1, 0.07, 0.09, 'steelDark');
    k.beam(T.x0, ry, T.z0, T.x1, ry, T.z0, 0.07, 0.09, 'steelDark');
    const next = rings[i + 1];
    if (next === undefined) return;
    k.beam(T.x0, ry, i % 2 ? T.z1 : T.z0, T.x0, next, i % 2 ? T.z0 : T.z1, 0.04, 0.05, 'steelDark');
    // A caged work lamp on the pier side of every storey: the stair is the one lit way down.
    g.use('steelDark').tint(0.4).bevel(T.x1 - 0.2, ry + 2.3, cz, 0.07, 0.2, 0.14, 0.02);
    g.tint(1).use('emissiveOrange').box(T.x1 - 0.3, ry + 2.3, cz, 0.03, 0.13, 0.08, FACE.all);
  });
  k.beam(T.x1, cageTop, T.z0, T.x1, cageTop, T.z1, 0.07, 0.09, 'steelDark');

  // Mesh. Each face is one thin collider, so nobody leans through it.
  const way = T.floorY + 2.6, open = T.topY - 4;
  const mesh = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = (z0 + z1) / 2;
    const ex = Math.max(0.01, (x1 - x0) / 2), ey = (y1 - y0) / 2, ez = Math.max(0.01, (z1 - z0) / 2);
    g.use('grate').tint(0.55).slab(mx, my, mz, ex, ey, ez, 4, ex < ez ? FACE.px | FACE.nx : FACE.pz | FACE.nz);
    k.collide(mx, my, mz, Math.max(0.03, ex), ey, Math.max(0.03, ez), 'grate', false);
  };
  mesh(T.x0 + 0.02, T.x0 + 0.02, T.floorY, cageTop, T.z0, T.z1);
  mesh(T.x0, T.x1, T.floorY, cageTop, T.z1 - 0.02, T.z1 - 0.02);
  mesh(T.x0, T.x1, way, open, T.z0 + 0.02, T.z0 + 0.02);
  mesh(T.x0, xW, T.floorY, way, T.z0 + 0.02, T.z0 + 0.02);
  g.tint(1);
  // The way out at the foot, on the north face, and the way in at the head, from the pier.
  k.beam(xW, way, T.z0, T.x1, way, T.z0, 0.07, 0.09, 'steelDark');
  mark(k, 'hazard', 0.8, xW, T.z0 - 0.7, T.x1, T.z0 - 0.3, T.floorY + 0.012);
  sign(k, 'STAIRS', T.x1 + 0.1, cageTop + 0.45, cz, Math.PI / 2, 2.4, true);
  for (let ly = T.topY - 2; ly > T.floorY; ly -= 5) k.light(T.x1 - 1.1, ly, cz, SODIUM, 15, 6.5);
}

/** A Bile Spitter's ledge: a slab on two brackets under a drain mouth, and what has run out of it. `yaw` turns +Z out of the wall. */
function perch(k: Kit, x: number, y: number, z: number, yaw: number): void {
  const g = k.geo;
  k.push(x, y, z, yaw);
  // Project beyond the ramp edge. With the old shallow shelves the concrete deck
  // masked all three enemies from anyone who had already reached the bottom.
  g.use('concreteDark').tint(0.5, 0.54, 0.6).bevel(0, -0.2, 3.3, 1.65, 0.2, 3.3, 0.05);
  k.collide(0, -0.2, 3.3, 1.65, 0.2, 3.3, 'concrete');
  g.use('hazard').tint(0.8).box(0, -0.21, 6.61, 1.5, 0.13, 0.01, FACE.pz);
  for (const u of [-1.3, 1.3]) {
    k.ibeam(u, -0.52, 6.5, u, -0.52, 0, 0.25, 0.2);
    k.beam(u, -0.64, 5.8, u, -2.2, 0.06, 0.07, 0.1, 'steelDark');
    g.use('emissiveRed').tint(1).bevel(u, 0.06, 6.42, 0.1, 0.06, 0.1, 0.025);
  }
  k.light(0, 1.1, 4.6, 0xd34b62, 9, 6);
  g.use('steelDark').tint(0.3, 0.33, 0.38).cyl(0, 1.7, 0, 0, 1.7, 0.45, 0.62, 0.62, 12, false, false);
  g.cyl(0, 1.7, 0.45, 0, 1.7, 0.5, 0.7, 0.7, 12, true, true);
  g.use('rubber').tint(0.02).cyl(0, 1.7, 0.02, 0, 1.7, 0.52, 0.52, 0.52, 12, false, true);
  g.use('paintYellow').tint(0.3, 0.36, 0.06);
  g.box(0, 0.55, 0.012, 0.26, 0.6, 0.006, FACE.pz);
  g.lathe([0.9, 0.012, 0.01, 0.012], 0.05, 0, 0.75, 9, false);
  g.tint(1);
  k.pop();
}

/** The freight lift: a caged car on the shaft floor, a headframe over it, doors on the east side, lit cold white. */
function lift(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const y = LIFT.y, roof = y + 4.4, head = y + 9;
  const [cx, , cz] = LIFT.centre;
  const hx = (LIFT.x1 - LIFT.x0) / 2, hz = (LIFT.z1 - LIFT.z0) / 2;
  spec.plan?.blocks.push({ x0: LIFT.x0, z0: LIFT.z0, x1: LIFT.x1, z1: LIFT.z1 });
  // Deck: a steel plate a finger proud of the floor, hazard round its edge.
  g.use('steel').tint(0.42, 0.46, 0.52).bevel(cx, y + 0.02, cz, hx, 0.02, hz, 0.012);
  for (const s of [1, -1]) {
    mark(k, 'hazard', 0.82, LIFT.x0, cz + s * (hz - 0.2) - 0.2, LIFT.x1, cz + s * (hz - 0.2) + 0.2, y + 0.042);
    mark(k, 'hazard', 0.82, cx + s * (hx - 0.2) - 0.2, LIFT.z0, cx + s * (hx - 0.2) + 0.2, LIFT.z1, y + 0.042);
  }
  mark(k, 'grate', 0.6, cx - 1.5, cz - 1.5, cx + 1.5, cz + 1.5, y + 0.043);

  // Four columns to the headframe, the frame, a sheave and the ropes down to the car's roof.
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const px = cx + sx * (hx - 0.25), pz = cz + sz * (hz - 0.25);
    g.use('steelDark').tint(0.36, 0.4, 0.46).bevel(px, (y + head) / 2, pz, 0.25, (head - y) / 2, 0.25, 0.05);
    k.collide(px, (y + head) / 2, pz, 0.25, (head - y) / 2, 0.25, 'metal', false);
    g.use('hazard').tint(0.8).box(px, y + 0.7, pz, 0.254, 0.5, 0.254, FACE.sides);
  }
  for (const s of [1, -1]) {
    k.ibeam(cx - hx, head, cz + s * (hz - 0.25), cx + hx, head, cz + s * (hz - 0.25), 0.5, 0.36, 'steelDark');
    k.ibeam(cx + s * (hx - 0.25), head, cz - hz, cx + s * (hx - 0.25), head, cz + hz, 0.5, 0.36, 'steelDark');
    k.beam(cx + s * 0.9, head + 0.1, cz - hz, cx + s * 0.9, head + 0.1, cz + hz, 0.12, 0.16, 'steelDark');
    g.use('rubber').tint(0.1).box(cx + s * 0.5, (roof + head) / 2, cz, 0.03, (head - roof) / 2, 0.03, FACE.sides);
  }
  g.use('steel').tint(0.44, 0.48, 0.54).cyl(cx - 0.75, head + 0.5, cz, cx + 0.75, head + 0.5, cz, 0.7, 0.7, 14, true, true);
  g.tint(1);

  // Car: a mesh roof on a frame, and three walls with a solid panel to the waist and mesh above.
  g.use('grate').tint(0.6).slab(cx, roof, cz, hx - 0.25, 0.04, hz - 0.25, 3, FACE.py | FACE.ny);
  k.collide(cx, roof, cz, hx - 0.25, 0.06, hz - 0.25, 'grate', false);
  for (const s of [1, -1]) {
    k.beam(cx - hx, roof, cz + s * (hz - 0.25), cx + hx, roof, cz + s * (hz - 0.25), 0.08, 0.12, 'steelDark');
    k.beam(cx + s * (hx - 0.25), roof, cz - hz, cx + s * (hx - 0.25), roof, cz + hz, 0.08, 0.12, 'steelDark');
  }
  const side = (x0: number, x1: number, z0: number, z1: number) => {
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, ex = Math.max(0.04, (x1 - x0) / 2), ez = Math.max(0.04, (z1 - z0) / 2);
    g.use('panel').tint(0.3, 0.34, 0.4).bevel(mx, y + 0.57, mz, ex, 0.55, ez, 0.03);
    g.use('steelDark').tint(0.4).bevel(mx, y + 1.16, mz, ex + 0.02, 0.05, ez + 0.02, 0.02);
    g.use('grate').tint(0.55).slab(mx, (y + 1.2 + roof) / 2, mz, Math.max(0.01, ex - 0.03), (roof - y - 1.2) / 2, Math.max(0.01, ez - 0.03), 3, ex < ez ? FACE.px | FACE.nx : FACE.pz | FACE.nz);
    k.collide(mx, (y + roof) / 2, mz, ex, (roof - y) / 2, ez, 'metal', false);
  };
  side(LIFT.x0 + 0.5, LIFT.x1 - 0.5, LIFT.z0 + 0.21, LIFT.z0 + 0.29);
  side(LIFT.x0 + 0.5, LIFT.x1 - 0.5, LIFT.z1 - 0.29, LIFT.z1 - 0.21);
  side(LIFT.x0 + 0.21, LIFT.x0 + 0.29, LIFT.z0 + 0.5, LIFT.z1 - 0.5);

  // East side: the doors (G8). Their leaves part into a pocket either side, under one track.
  const door = GATES.liftDoors;
  const dz0 = door.at[2] - door.width / 2, dz1 = door.at[2] + door.width / 2, dh = door.height, dx = door.at[0];
  const pocket = door.width / 2 + 0.2;
  for (const [a, b] of [[dz0 - pocket, dz0], [dz1, dz1 + pocket]] as const) {
    for (const s of [1, -1]) {
      g.use('panel').tint(0.3, 0.34, 0.4).bevel(dx + s * 0.27, y + dh / 2, (a + b) / 2, 0.035, dh / 2, (b - a) / 2, 0.02);
      g.use('hazard').tint(0.8).box(dx + s * 0.306, y + 0.6, (a + b) / 2, 0.002, 0.45, (b - a) / 2 - 0.1, s > 0 ? FACE.px : FACE.nx);
    }
    k.collide(dx, y + dh / 2, (a + b) / 2, 0.31, dh / 2, (b - a) / 2, 'metal', false);
  }
  g.use('steelDark').tint(0.4, 0.44, 0.5).bevel(dx, y + dh + 0.25, door.at[2], 0.36, 0.25, door.width / 2 + pocket, 0.04);
  g.tint(1).use('emissiveWhite').box(dx + 0.362, y + dh + 0.08, door.at[2], 0.004, 0.02, door.width / 2 - 0.3, FACE.px);
  g.use('steel').tint(0.46, 0.5, 0.56).bevel(dx, y + 0.012, door.at[2], 0.4, 0.012, door.width / 2, 0.006);
  g.tint(1);
  sign(k, 'THE LIFT IS UNDER REVIEW', dx + 0.45, y + dh + 0.95, door.at[2], Math.PI / 2, 4.4, true);
  spec.plan?.doors.push({ x: dx, z: door.at[2], dx: 1, dz: 0, w: door.width });
  spec.plan?.gates.push({ x: dx, z: door.at[2], yaw: door.yaw, w: door.width, bay: true });

  // Cold white, the one thing to be seen from the top: two lamps in the car, a line of light along the top of each
  // roof beam and a beacon on the head of every column.
  for (const s of [1, -1]) {
    lamp(k, cx + s * 2.2, roof - 0.25, cz, Math.PI / 2, 3, 'white', 56, 21);
    g.use('emissiveWhite');
    g.box(cx, roof + 0.13, cz + s * (hz - 0.25), hx - 0.6, 0.012, 0.03, FACE.py | FACE.pz | FACE.nz);
    g.box(cx + s * (hx - 0.25), roof + 0.13, cz, 0.03, 0.012, hz - 0.6, FACE.py | FACE.px | FACE.nx);
    for (const t of [1, -1]) g.box(cx + s * (hx - 0.25), head + 0.3, cz + t * (hz - 0.25), 0.07, 0.05, 0.07, FACE.all);
  }
  k.light(cx, head + 1.4, cz, COLD_WHITE, 26, 16);
}

/** Two great sheaves silhouette the lift from the pier. The four load lines
 * meet the car frame below. */
function windingGear(k: Kit): void {
  const g = k.geo;
  const [cx, , cz] = LIFT.centre;
  const axle = TOP - 3.7;
  for (const z of [cz - 2.4, cz + 2.4]) k.truss(S.x0, axle, z, S.x1, axle, z, 1.7, 0.7, 'steelDark', 0.15);
  g.use('rust').tint(0.63).cyl(cx, axle, cz - 3, cx, axle, cz + 3, 0.42, 0.42, 16, true, true);
  for (const side of [-1, 1]) {
    const z = cz + side * 1.4;
    g.use('steel').tint(0.45, 0.5, 0.56).cyl(cx, axle, z - 0.45, cx, axle, z + 0.45, 0.78, 0.78, 16, true, true);
    for (let i = 0; i < 20; i++) {
      const a = i * Math.PI / 10, b = (i + 1) * Math.PI / 10;
      const x0 = cx + 2.8 * Math.cos(a), y0 = axle + 2.8 * Math.sin(a);
      const x1 = cx + 2.8 * Math.cos(b), y1 = axle + 2.8 * Math.sin(b);
      k.beam(x0, y0, z, x1, y1, z, 0.2, 0.35, 'steelDark');
      if (i % 2 === 0) k.ibeam(cx, axle, z, x0, y0, z, 0.3, 0.18, 'rust');
      if (i % 5 === 0) k.beam(x0, y0, z + side * 0.36, x1, y1, z + side * 0.36, 0.04, 0.02, 'emissiveRed');
    }
    for (const x of [cx - 2.8, cx + 2.8]) {
      g.use('rubber').tint(0.25).cyl(x, B + 9, z, x, axle, z, 0.085, 0.085, 8, false, false);
      if (side > 0) k.ibeam(x, B + 9, cz - 4.75, x, B + 9, cz + 4.75, 0.35, 0.22);
    }
    lamp(k, cx, axle + 2.4, cz + 4.5 * side, 0, 5, 'red', 16, 9, 1.1);
  }
  // A scale on the pier, readable across the darkness. The last white band
  // turns onto the concrete and takes the player round to the east doors.
  for (const depth of [8, 16, 24, 32]) {
    k.push(-48, 2.2 - depth, LANDINGS.top.z0 - 0.05, Math.PI);
    numerals(k, String(depth), 0, 0, 0, 2.8, [0.76, 0.84, 0.9]);
    for (const side of [-1, 1]) g.use('emissiveCyan').tint(0.65).box(side * 2.8, 0, 0, 0.55, 0.04, 0.01, FACE.pz);
    k.light(0, -1, 2.2, 0x5997b0, 12, 8);
    k.pop();
  }
  for (const side of [-1, 1]) {
    const x = -54 + side * 1.35, z = cz - side * 1.35;
    k.stripLine([x, B, -38.4, x, B, z, LIFT.x1, B, z], 0.075, 'emissiveWhite');
  }
  g.tint(1);
}

/** How deep it is: cold work light down the middle of the void, dark between, runs down all four walls and cable hanging free. */
function depth(k: Kit): void {
  const g = k.geo;
  // Bulkhead lamps in the west and north walls, a storey apart, each with its own patch of streaked concrete.
  for (const [x, y, z, yaw] of [
    [S.x0, 1.5, -44, Math.PI / 2], [S.x0, -19, -44, Math.PI / 2], [S.x0, -25, -58, Math.PI / 2],
    [-64, -0.5, S.z0, 0], [-76, -10, S.z0, 0], [-52, -7, S.z0, 0], [-66, -20, S.z0, 0],
    [S.x1, -4, -62, -Math.PI / 2], [S.x1, -17, -46, -Math.PI / 2], [-70, -13, S.z1, Math.PI], [-62, -24, S.z1, Math.PI],
  ] as const) {
    k.push(x, y, z, yaw);
    g.use('steelDark').tint(0.8).bevel(0, 0, 0.1, 0.5, 0.14, 0.1, 0.04);
    g.use('emissiveWhite').tint(0.55).box(0, -0.03, 0.205, 0.4, 0.06, 0.004, FACE.pz | FACE.ny);
    k.light(0, -0.8, 1.9, 0xa9c8e6, 27, 10);
    k.pop();
  }
  for (const y of [-6, -15, -24]) k.light(MID_X, y, MID_Z, 0x6f93bd, 42, 22);
  // The way in at the top, and the two sides of the floor the lift car shades.
  for (const [x, y, z] of [[-48, 3.4, -31], [-60, -28, -60], [-74, -28, -40]] as const) k.light(x, y, z, 0x7f9cc0, 40, 16);
  for (const [x, z, yaw, w] of [[S.x0, -48, Math.PI / 2, 42], [S.x1, -55, -Math.PI / 2, 28], [-64, S.z0, 0, 38], [-68, S.z1, Math.PI, 30]] as const) {
    for (const [y0, y1] of [[-9, 4], [-20, -8], [B + 0.5, -18]] as const) {
      // The painted panel stays clean: it is the one thing here that has to read as an instruction.
      if (x === S.x0 && y0 === -9) continue;
      drips(k, rng, x, z, yaw, w, y0, y1, 34, rng() < 0.5 ? RUST_RUN : GREASE);
    }
  }
  g.use('rubber').tint(0.14);
  for (const [x0, z0, x1, z1, y, sag] of [[-79, -36, -60, -64, 2.6, 6], [-50, -62, -78, -52, 0.6, 8], [-70, -64, -58, -38, 3.4, 5]] as const) {
    const p: number[] = [];
    for (let i = 0; i <= 10; i++) { const f = i / 10; p.push(x0 + (x1 - x0) * f, y - sag * 4 * f * (1 - f), z0 + (z1 - z0) * f); }
    g.tube(p, 0.05, 5);
  }
  for (let i = 0; i < 18; i++) stain(k, rng, S.x0 + 8 + rng() * 28, B, S.z0 + 6 + rng() * 34, 0.6 + rng() * 1.5, i % 4 ? GREASE : BLOOD, 1.4, rng() * 3);
  g.tint(1);
}

export function authorDrop(k: Kit, spec: MapSpec): void {
  // Steam climbing the void: what the depth is measured by from the top.
  for (const [x, z] of [[-70, -56], [-57, -42]] as const) plume(k, x, SHAFT.floorY + 1, z, { smoke: 2.4, rise: 22, pale: 0.35, cover: 0.2 });
  rng = mulberry32(0xd209);
  lockRoom(k, spec);
  shell(k, spec);
  pier(k, spec);
  ramps(k, spec);
  wallRun(k);
  stairTower(k, spec);

  // The three perches, each turned out of the wall it is on.
  const A = SUMP_WORKS_ANCHORS;
  for (const [x, y] of [A.drop_spitter_perch_1.at, A.drop_spitter_perch_3.at]) perch(k, x, y, S.z0, 0);
  const [, y, z] = A.drop_spitter_perch_2.at;
  perch(k, S.x1, y, z, -Math.PI / 2);
  // The vent mouths are behind the two landing spawns and the clinging silhouettes.
  for (const [i, [x, height, az]] of LEAPER_HOLDS.entries()) {
    const cy = height + (i === 0 || i === 2 ? 1.3 : 0);
    if (i === 2 || az - S.z0 < 1) vent(k, x, cy, S.z0 + 0.03, 0, 2.2, 1.4);
    else if (S.x1 - x < 1) vent(k, S.x1 - 0.03, cy, az, -Math.PI / 2, 2.2, 1.4);
    else vent(k, S.x0 + 0.03, cy, az, Math.PI / 2, 2.2, 1.4);
  }
  windingGear(k);
  lift(k, spec);

  // Two mains down the east wall, floor to roof, to give the dark some depth.
  const pz = (LANDINGS.top.z0 + LANDINGS.northEast.z1) / 2;
  pipe(k, [S.x1 - 0.36, TOP - 0.2, pz, S.x1 - 0.36, B, pz], 0.24, 'steel', 8);
  pipe(k, [S.x1 - 0.24, TOP - 0.2, pz + 0.7, S.x1 - 0.24, B, pz + 0.7], 0.12, 'rust', 8);
  depth(k);
  age(k);
}
