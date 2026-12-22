/**
 * The Receiving Hall (plan.ts: `hall`), 60 m by 34 m and 10 m tall: the arena where Batch 7712-O, "The Misprint", hangs.
 *
 *   - Three crane rails at HANG.craneRail run from the three winch stations (FEED west, REPAIR north, TETHER east) to a
 *     hub over the drop mark. The stations here are the steel a winch bolts to: a braced shelf, a backing plate, a number.
 *     The winches and their shutters are the boss's own models.
 *   - Two hook rails along the long walls carry the dormant clones (plan.CLONE_HOOKS).
 *   - Three conveyor lanes are let into the floor, flush, so a boss can be slung down them. Cover is low and stands
 *     between the lanes, never on one.
 *   - Both shutters are frames only: G3 is cut in the Sorting Yard's north wall (yard.ts), G4 in the east wall here.
 */
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import { glow } from '../../kit/glow';
import type { Kit } from '../../kit/kit';
import { plume } from '../../kit/plume';
import { barrier, pipe } from '../../kit/props';
import { clone, wrapped } from '../../kit/remains';
import { inRoom } from '../../kit/rooms';
import { floorStencil, stencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { CEIL, CLONE_HOOKS, COVER_LINES, GATES, HALL, HALL_LANES, HANG, LV, SPACES, SUMP_WORKS_ANCHORS, SUMP_WORKS_PLACES, WINCHES } from './plan';
import { BLOOD, crate, drips, FILL, GREASE, lamp, lid, mark, portal, type Rgb, RUST_RUN, sign, slabFloor, stain, wall } from './shell';

const F = LV.floor;
const LINK = SPACES.find(s => s.id === 'link')!;
const PAINT: Rgb = [0.8, 0.66, 0.2];
/** Its own stream: the kit's also places crates that have colliders. */
let rng = mulberry32(0);
/** Half the width of a floor lane. */
const LANE = 1.2;

/**
 * The steel a winch bolts to. Local frame: origin on the wall under the winch, +Z into the hall. The anchor is the
 * winch's middle, a metre off the wall at HANG.winch.
 */
function winchStation(k: Kit, x: number, z: number, yaw: number, n: number): void {
  const g = k.geo;
  const wy = F + HANG.winch, shelf = wy - 1.0, rail = F + HANG.craneRail;
  k.push(x, 0, z, yaw);
  // Backing plate with a recessed bay, bolted through.
  g.use('steelDark').tint(0.7, 0.78, 0.88).bevel(0, wy + 0.2, 0.07, 2.3, 2.3, 0.07, 0.03);
  // Hazard down both sides of the plate: from anywhere on the floor there are three of these and they are the same thing.
  g.use('hazard').tint(0.95);
  for (const u of [-2.42, 2.42]) g.box(u, wy + 0.2, 0.09, 0.14, 2.3, 0.05, FACE.pz | FACE.sides);
  g.use('steel').tint(0.5, 0.55, 0.62).bevel(0, wy + 0.3, 0.16, 1.7, 1.3, 0.03, 0.02);
  g.use('steel').tint(0.6, 0.65, 0.7);
  for (const u of [-2.05, 2.05]) for (let v = -1.8; v <= 2.21; v += 0.8) g.box(u, wy + v, 0.15, 0.04, 0.04, 0.012, FACE.pz);
  // The shelf: a deck on two box brackets, each with a strut down to the wall.
  g.use('steel').tint(0.46, 0.5, 0.57).bevel(0, shelf - 0.11, 1.0, 1.95, 0.11, 1.0, 0.03);
  g.use('paintYellow').tint(0.78, 0.6, 0.12).box(0, shelf - 0.11, 2.004, 1.95, 0.07, 0.004, FACE.pz);
  for (const u of [-1.5, 1.5]) {
    g.use('steelDark').tint(0.4, 0.44, 0.5).bevel(u, shelf - 0.4, 1.0, 0.11, 0.18, 0.98, 0.03);
    k.beam(u, shelf - 0.5, 1.85, u, shelf - 2.5, 0.14, 0.09, 0.11, 'steelDark');
    g.use('steelDark').tint(0.4, 0.44, 0.5).bevel(u, shelf - 2.5, 0.1, 0.2, 0.24, 0.1, 0.03);
  }
  // Rail foot: the crane rail lands on a stop block over the shelf, and a conduit feeds it from below.
  g.use('steelDark').tint(0.4, 0.44, 0.5).bevel(0, rail, 0.55, 0.5, 0.36, 0.55, 0.05);
  g.use('hazard').tint(0.8).box(0, rail - 0.2, 1.104, 0.42, 0.1, 0.004, FACE.pz);
  g.use('steel').tint(0.4, 0.44, 0.5);
  for (const u of [-1.9, 1.9]) g.box(u, (shelf + rail) / 2 + 0.6, 0.2, 0.06, (rail - shelf) / 2 + 0.5, 0.06, FACE.sides);
  // Number, and a red tell under the shelf.
  stencil(k, String(n) as '1', 0, shelf - 1.5, 0.15, 1.3, PAINT);
  g.tint(1).use('emissiveRed').box(0, shelf - 0.3, 2.004, 0.9, 0.02, 0.004, FACE.pz);
  k.light(0, shelf - 0.9, 1.9, 0xff2a24, 6, 5);
  // Two work lamps on arms, turned back at the winch.
  for (const u of [-2.9, 2.9]) {
    k.beam(u, wy + 1.9, 0, u, wy + 2.1, 1.7, 0.04, 0.04, 'steelDark');
    k.push(u, wy + 2.05, 1.8, 0, 0, -0.5);
    g.use('steelDark').tint(0.6).bevel(0, 0, 0, 0.32, 0.12, 0.16, 0.03);
    g.use('emissiveWhite').tint(0.7).box(0, -0.02, -0.165, 0.26, 0.07, 0.004, FACE.nz);
    k.pop();
  }
  k.light(0, wy + 1.5, 2.6, 0xd4e8ff, 30, 8);
  k.collide(0, shelf - 0.11, 1.0, 1.95, 0.11, 1.0, 'metal');
  k.pop();
}

/** A steel offal tub on a frame: a metre of cover that reads as part of the line. */
function tub(k: Kit, spec: MapSpec, x: number, z: number, yaw: number, w = 2.6, d = 1.3, h = 1.05): void {
  const g = k.geo;
  k.push(x, F, z, yaw);
  g.use('steel').tint(0.56, 0.62, 0.7).bevel(0, 0.3 + (h - 0.3) / 2, 0, w / 2 - 0.04, (h - 0.3) / 2, d / 2 - 0.04, 0.1);
  g.use('steelDark').tint(0.42, 0.46, 0.53).bevel(0, h - 0.04, 0, w / 2, 0.04, d / 2, 0.02);
  g.bevel(0, 0.62, 0, w / 2 - 0.02, 0.04, d / 2 - 0.02, 0.02);
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    g.box(sx * (w / 2 - 0.12), 0.17, sz * (d / 2 - 0.12), 0.04, 0.17, 0.04, FACE.sides);
    g.use('rubber').tint(0.3).cyl(sx * (w / 2 - 0.12) - 0.04, 0.07, sz * (d / 2 - 0.12), sx * (w / 2 - 0.12) + 0.04, 0.07, sz * (d / 2 - 0.12), 0.07, 0.07, 8);
    g.use('steelDark').tint(0.42, 0.46, 0.53);
  }
  g.use('rubber').tint(0.14, 0.05, 0.05).box(0, h - 0.07, 0, w / 2 - 0.1, 0.005, d / 2 - 0.1, FACE.py);
  g.tint(1);
  k.collide(0, h / 2, 0, w / 2, h / 2, d / 2, 'metal');
  k.pop();
  const r = Math.max(w, d) / 2;
  spec.plan?.blocks.push({ x0: x - r, z0: z - r, x1: x + r, z1: z + r });
}

/** A lane's control desk: a sloped console on a plinth, a screen and a stop button. */
function desk(k: Kit, spec: MapSpec, x: number, z: number, yaw: number): void {
  const g = k.geo;
  k.push(x, F, z, yaw);
  g.use('concreteDark').tint(0.5).bevel(0, 0.08, 0, 1.25, 0.08, 0.55, 0.03);
  g.use('panel').tint(0.3, 0.35, 0.42).bevel(0, 0.6, 0, 1.15, 0.44, 0.45, 0.06);
  g.use('steelDark').tint(0.34, 0.38, 0.44);
  g.quad(-1.15, 1.04, 0.45, 1.15, 1.04, 0.45, 1.15, 1.22, -0.45, -1.15, 1.22, -0.45);
  g.quad(1.15, 1.04, -0.45, -1.15, 1.04, -0.45, -1.15, 1.22, -0.45, 1.15, 1.22, -0.45);
  g.tri(1.15, 1.04, 0.45, 1.15, 1.04, -0.45, 1.15, 1.22, -0.45);
  g.tri(-1.15, 1.04, -0.45, -1.15, 1.04, 0.45, -1.15, 1.22, -0.45);
  g.use('paintYellow').tint(0.74, 0.58, 0.12).box(0, 0.34, 0.452, 1.1, 0.05, 0.004, FACE.pz);
  g.tint(1).use('screen').quad(-0.8, 1.075, 0.3, 0.1, 1.075, 0.3, 0.1, 1.185, -0.25, -0.8, 1.185, -0.25);
  g.use('emissiveRed').quad(0.55, 1.08, 0.24, 0.8, 1.08, 0.24, 0.8, 1.13, -0.01, 0.55, 1.13, -0.01);
  k.collide(0, 0.6, 0, 1.2, 0.6, 0.5, 'metal');
  k.pop();
  spec.plan?.blocks.push({ x0: x - 1.2, z0: z - 1.2, x1: x + 1.2, z1: z + 1.2 });
}

/** A pair of HOLDFAST crates side by side with a third on top of one: 1.0 m of cover, 2.0 at one end. */
function cratePair(k: Kit, spec: MapSpec, x: number, z: number, yaw: number): void {
  k.push(x, F, z, yaw);
  crate(k, -0.64, 0, 0, k.rand(-0.06, 0.06));
  crate(k, 0.64, 0, 0, k.rand(-0.06, 0.06));
  crate(k, 0.62, 1.0, k.rand(-0.08, 0.08), k.rand(-0.3, 0.3), { sy: 0.9 });
  k.pop();
  spec.plan?.blocks.push({ x0: x - 1.3, z0: z - 1.3, x1: x + 1.3, z1: z + 1.3 });
}

/** An extractor fan high on a wall. Local +Z out of the wall. */
function fan(k: Kit, x: number, y: number, z: number, yaw: number, r = 1.5): void {
  const g = k.geo;
  k.push(x, y, z, yaw, 0, Math.PI / 2);
  // Rolled a quarter turn: local +Y now points out of the wall, so a lathe makes the cowl.
  g.use('steelDark').tint(0.36, 0.4, 0.46).lathe([r + 0.25, 0, r + 0.25, 0.22, r, 0.3, r, 0.02], 0, 0, 0, 16, false);
  g.use('rubber').tint(0.04).lathe([r, 0.03, 0.01, 0.03], 0, 0, 0, 16, false);
  g.use('steel').tint(0.36, 0.4, 0.46);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    k.push(0, 0.12, 0, a, 0, 0.5);
    g.box(r * 0.52, 0, 0, r * 0.42, 0.012, r * 0.2, FACE.py | FACE.ny);
    k.pop();
  }
  g.use('steelDark').tint(0.3).cyl(0, 0.05, 0, 0, 0.26, 0, r * 0.2, r * 0.16, 10, false, true);
  for (const a of [0, Math.PI / 2]) {
    k.push(0, 0.27, 0, a);
    g.box(0, 0, 0, r, 0.02, 0.03, FACE.py | FACE.pz | FACE.nz);
    k.pop();
  }
  g.tint(1);
  k.pop();
}

function shell(k: Kit, spec: MapSpec): void {
  const { x0, x1, z0, z1 } = HALL;
  const top = F + CEIL.hall;
  slabFloor(k, 'tile', [0.86, 0.9, 0.92], x0 - 1, z0 - 1.5, x1 + 1, z1, F);
  wall(k, spec, { axis: 'x', at: z0 - 0.75, thick: 1.5, from: x0 - 1, to: x1 + 1, y0: F, y1: top + 1, hi: 'tile' });
  wall(k, spec, { axis: 'z', at: x0 - 0.5, thick: 1, from: z0 - 1.5, to: z1 + 2, y0: F, y1: top + 1, hi: 'tile' });
  // East wall, with the exit shutter (G4). The leaf runs on the hall's face, so its frame stands proud into the hall.
  const exit = portal(k, spec, GATES.hallExit, { lo: x1 - 0.45, hi: x1 + 1.25, sign: 'GATE 4', housing: -1 });
  const east = { axis: 'z', at: x1 + 0.5, thick: 1, y0: F, y1: top + 1, lo: 'tile' } as const;
  wall(k, spec, { ...east, from: z0 - 1.5, to: LINK.z0 });
  wall(k, spec, { ...east, from: LINK.z0, to: LINK.z1, hi: 'gallery', hiClip: [F, F + CEIL.gallery], holes: [exit] });
  wall(k, spec, { ...east, from: LINK.z1, to: z1 + 2 });
  lid(k, x0 - 1, z0 - 1.5, x1 + 1, z1 + 0.5, top, [0.17, 0.2, 0.25]);
}

/** Dormant stock on the return rail, on two straps. The active FEED drops use the central crane. */
function dormantClone(k: Kit, x: number, y: number, z: number): void {
  const yaw = (z > 0 ? Math.PI : 0) + 0.28 * Math.sin(x), c = Math.cos(yaw), s = Math.sin(yaw);
  clone(inRoom(k, 'hall'), x, y, z, yaw, { rng, goggles: 0.55, suit: [0.34, 0.38, 0.43], missing: rng() < 0.3 ? 1 : 0, far: true });
  k.geo.use('steelDark').tint(0.4);
  for (const e of [-1, 1]) k.geo.tube([x + e * 0.2 * c, y + 1.42, z - e * 0.2 * s, x, F + HANG.craneRail - 0.66, z], 0.022, 5);
}

function cranes(k: Kit): void {
  const g = k.geo;
  const { x0, x1, z0, z1 } = HALL;
  const top = F + CEIL.hall, rail = F + HANG.craneRail;
  // Roof trusses across the short span, and a wall pilaster under each end.
  for (const tx of [-24, -12, 0, 12, 24]) {
    k.truss(tx, top - 0.65, z0, tx, top - 0.65, z1, 1.1, 0.8, 'steelDark', 0.1);
    for (const [z, s] of [[z0, 1], [z1, -1]] as const) {
      g.use('steelDark').tint(0.66, 0.74, 0.84).bevel(tx, F + (top - 1.2) / 2, z + s * 0.14, 0.3, (top - 1.2) / 2, 0.14, 0.04);
    }
  }
  g.tint(1);

  // The three crane rails, winch to hub, each hung from the trusses it passes under.
  const hub = SUMP_WORKS_PLACES.misprintFloor.at;
  for (const w of Object.values(WINCHES)) {
    const [a, b] = w.rail;
    k.ibeam(a[0], a[1], a[2], b[0], b[1], b[2], 0.55, 0.42, 'steelDark');
    for (const f of [0.22, 0.5, 0.78]) {
      const hx = a[0] + (b[0] - a[0]) * f, hz = a[2] + (b[2] - a[2]) * f;
      g.use('steelDark').tint(0.42).box(hx, (rail + 0.27 + top) / 2, hz, 0.035, (top - rail - 0.27) / 2, 0.035, FACE.sides);
    }
  }
  // Hub: a slewing ring under a drum, where the three cables go down to what hangs here.
  g.use('steelDark').tint(0.38, 0.42, 0.48).lathe([1.7, -0.32, 1.9, -0.26, 1.9, 0.26, 1.7, 0.32], hub[0], rail, hub[2], 20, false);
  g.lathe([1.7, 0.32, 0.9, 0.5, 0.9, top - rail], hub[0], rail, hub[2], 12, false);
  g.lathe([0.01, -0.3, 1.7, -0.32], hub[0], rail, hub[2], 20, false);
  g.use('hazard').tint(0.8).lathe([1.905, -0.14, 1.905, 0.14], hub[0], rail, hub[2], 20, false);
  g.tint(1).use('emissiveRed').lathe([1.91, -0.24, 1.91, -0.2], hub[0], rail, hub[2], 20, false);

  // Hook rails down both long walls. The clones hang with their feet at the plan's hooks, so the hook is a body higher.
  const rows = [...new Set(CLONE_HOOKS.map(h => h[2]))];
  for (const z of rows) {
    k.ibeam(x0 + 1.5, rail, z, x1 - 1.5, rail, z, 0.4, 0.3, 'steelDark');
    g.use('steelDark').tint(0.42);
    for (let x = x0 + 2; x <= x1 - 2; x += 8) g.box(x, (rail + 0.2 + top) / 2, z, 0.03, (top - rail - 0.2) / 2, 0.03, FACE.sides);
    for (let x = x0 + 4; x <= x1 - 4; x += 2) {
      const on = CLONE_HOOKS.some(h => h[2] === z && Math.abs(h[0] - x) < 0.5);
      g.use('steel').tint(0.55, 0.6, 0.66).bevel(x, rail - 0.28, z, 0.11, 0.08, 0.07, 0.02);
      g.use('steelDark').tint(on ? 0.62 : 0.45).box(x, rail - 0.5, z, 0.016, 0.14, 0.016, FACE.sides);
      g.bevel(x + 0.05, rail - 0.66, z, 0.08, 0.03, 0.022, 0.01);
    }
  }
  for (const [x, y, z] of CLONE_HOOKS) dormantClone(k, x, y, z);
  // Between the clones, wrapped stock, hung by the feet: a rail of it going away down each wall.
  for (const z of rows) for (let x = x0 + 4; x <= x1 - 4; x += 2) {
    if (CLONE_HOOKS.some(h => h[2] === z && Math.abs(h[0] - x) < 2.5) || Math.abs(x) < 4 || rng() < 0.3) continue;
    k.push(x, rail - 0.72, z, rng() * 6.28, 0, Math.PI);
    wrapped(inRoom(k, 'hall'), 1.7 + rng() * 0.25, rng, rng() < 0.4 ? [0.42, 0.44, 0.46] : [0.66, 0.63, 0.58], rng() < 0.7, true, true);
    k.pop();
  }
  g.tint(1);
}

function floorWork(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const mid = SUMP_WORKS_PLACES.misprintFloor;
  const [cx, , cz] = mid.at, R = mid.radius;

  // The drop mark: an eight-sided steel plate under The Misprint, a hazard ring round it, a drain in the middle.
  g.use('hazard').tint(0.82).lathe([R, 0.012, R - 0.45, 0.012], cx, F, cz, 8, false);
  g.use('steel').tint(0.6, 0.66, 0.74).lathe([R - 0.45, 0.014, 1.1, 0.014], cx, F, cz, 8, false);
  g.use('grate').tint(0.6).lathe([1.1, 0.016, 0.01, 0.016], cx, F, cz, 8, false);
  g.use('steelDark').tint(0.3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.box(cx + Math.cos(a) * (R - 0.9), F + 0.02, cz + Math.sin(a) * (R - 0.9), 0.07, 0.006, 0.07, FACE.py | FACE.sides);
  }
  g.tint(1);
  // The batch number, sprayed where the squad comes in.
  ['7', '7', '1', '2'].forEach((d, i) => floorStencil(k, d as '7', cx + (i - 1.5) * 1.05, cz + R + 1.9, 0, 1.5, PAINT));

  // Three lanes let into the floor: a belt, a steel curb either side, slats across, and a drive box at each end.
  for (const lane of HALL_LANES) {
    const z = lane.from[2], a = lane.from[0], b = lane.to[0];
    const runs: [number, number][] = Math.abs(z - cz) < 0.5 ? [[a, cx - R - 0.2], [cx + R + 0.2, b]] : [[a, b]];
    for (const [u0, u1] of runs) {
      g.use('rubber').tint(0.7).slab((u0 + u1) / 2, F + 0.005, z, (u1 - u0) / 2, 0.005, LANE - 0.12, 3, FACE.py);
      g.use('steel').tint(0.46, 0.5, 0.56);
      for (const s of [1, -1]) g.box((u0 + u1) / 2, F + 0.02, z + s * (LANE - 0.06), (u1 - u0) / 2, 0.02, 0.06, FACE.py | FACE.pz | FACE.nz);
      g.use('steelDark').tint(0.2);
      for (let u = u0 + 0.6; u < u1 - 0.3; u += 1.2) g.box(u, F + 0.012, z, 0.035, 0.001, LANE - 0.14, FACE.py);
    }
    for (const [x, s] of [[a, -1], [b, 1]] as const) {
      const bx = x + s * 0.75;
      // Not in front of the exit shutter.
      if (Math.hypot(bx - GATES.hallExit.at[0], z - GATES.hallExit.at[2]) < 7) continue;
      g.use('panel').tint(0.3, 0.35, 0.42).bevel(bx, F + 0.3, z, 0.7, 0.3, LANE + 0.15, 0.06);
      g.use('paintYellow').tint(0.74, 0.58, 0.12).box(bx, F + 0.44, z, 0.704, 0.05, LANE + 0.154, FACE.sides);
      g.use('emissiveOrange').tint(0.7).box(bx - s * 0.704, F + 0.2, z - LANE + 0.3, 0.004, 0.04, 0.09, s > 0 ? FACE.nx : FACE.px);
      k.collide(bx, F + 0.3, z, 0.7, 0.3, LANE + 0.15, 'metal');
    }
  }
  g.tint(1);

  // Floor hatches along the north wall, where the Husks come up, and the gutter behind them.
  for (const x of [-16, 0, 16]) {
    mark(k, 'steelDark', 0.5, x - 1.2, HALL.z0 + 1.8, x + 1.2, HALL.z0 + 4.2, F + 0.012);
    mark(k, 'grate', 0.5, x - 1, HALL.z0 + 2, x + 1, HALL.z0 + 4, F + 0.014);
    for (const [a, b] of [[HALL.z0 + 1.6, HALL.z0 + 1.8], [HALL.z0 + 4.2, HALL.z0 + 4.4]] as const) mark(k, 'hazard', 0.8, x - 1.4, a, x + 1.4, b, F + 0.012);
  }
  // Steam off the hatches and the gutter: thin, and out of the lanes.
  for (const [x, dz] of [[-16, 3], [16, 3], [-25, 0.7], [8, 0.7], [26, 0.7]] as const) plume(k, x, F + 0.1, HALL.z0 + dz, { smoke: 0.5, rise: 3.4, pale: 0.6, cover: 0.17 });
  mark(k, 'grate', 0.6, HALL.x0 + 1, HALL.z0 + 0.5, HALL.x1 - 1, HALL.z0 + 0.9, F + 0.011);
  mark(k, 'hazard', 0.8, -4.6, HALL.z1 - 1.2, 4.6, HALL.z1 - 0.7, F + 0.012);

  // Low cover between the lanes. The middle, the FEED drops, the hatches and the way to G4 stay clear.
  tub(k, spec, -24, -2, 0.1);
  cratePair(k, spec, -10.5, -2, -0.08);
  tub(k, spec, -26.5, 8, Math.PI / 2);
  desk(k, spec, -12.5, 8, Math.PI);
  tub(k, spec, 11, -2, -0.06);
  cratePair(k, spec, 26, -0.4, Math.PI / 2 + 0.05);
  tub(k, spec, 21, 9, 0.12);
  // A barrier in front of each place a Bailiff stands along the south wall.
  for (const [sx, , sz] of COVER_LINES.hallSouth.slots) {
    const near = Math.abs(sx) < 8;
    const bx = sx === -19 ? -18.3 : near ? sx + Math.sign(sx) * 0.7 : sx;
    barrier(k, bx, F, sz - 1.5, 0, near ? 1.8 : 2.4, 'concreteDark');
    spec.plan?.blocks.push({ x0: bx - 1.2, z0: sz - 1.9, x1: bx + 1.2, z1: sz - 1.1 });
  }
}

function dressing(k: Kit): void {
  const { x0, x1, z0, z1 } = HALL;
  const top = F + CEIL.hall;
  fan(k, -15, F + 6.9, z0 + 0.03, 0);
  fan(k, 15, F + 6.9, z0 + 0.03, 0);
  pipe(k, [x0 + 0.4, F + 4.2, z0 + 0.4, x0 + 0.4, F + 4.2, 4], 0.22, 'steel', 7);
  pipe(k, [x0 + 0.34, F + 3.6, z0 + 0.4, x0 + 0.34, F + 3.6, 4], 0.1, 'rust', 7);
  pipe(k, [x1 - 0.4, F + 5.4, 0.5, x1 - 0.4, F + 5.4, 5.6], 0.22, 'steel', 7);
  pipe(k, [x1 - 0.4, F + 5.4, 14.4, x1 - 0.4, F + 5.4, z1 - 0.4], 0.22, 'steel', 7);
  sign(k, 'CRUSH ZONE', -14, F + 4.2, z1 - 0.13, Math.PI, 3.2);
  sign(k, 'SMILE: YOU ARE BEING AUDITED', 14, F + 4.2, z1 - 0.13, Math.PI, 5);
  sign(k, 'CRANE 04', x1 - 0.13, F + 4.3, 16, -Math.PI / 2, 2.6);
  sign(k, 'THANK YOU FOR YOUR COMPLIANCE', x0 + 0.13, F + 4.3, -6, Math.PI / 2, 5);

  // Cold pools down both long walls to stand the hanging line against, dark between them, and sodium over the two ways through.
  for (const x of [-22, 22]) lamp(k, x, top - 1.6, -11.6, 0, 4, 'white', 80, 21, 1.4);
  for (const x of [-12, 12]) lamp(k, x, top - 1.6, 15.4, 0, 3, 'white', 66, 19, 1.4);
  for (const x of [-15, 0, 15]) k.light(x, F + 5.5, 6, FILL, 78, 24);
  for (const x of [-26, 26]) k.light(x, F + 4.5, 10, 0x7f9cc0, 70, 18);
  // Inside the door, where the fight starts: the floor at the player's own feet.
  for (const x of [-9, 9]) k.light(x, F + 4.4, 14.6, 0x7f9cc0, 44, 15);
  for (const x of [-26, 26]) k.light(x, F + 3.6, -4, 0x7fa6c4, 32, 14);
  k.light(HALL.x1 - 2.4, F + 4.2, GATES.hallExit.at[2], 0xffa347, 34, 12);
  k.light(0, F + 4.6, HALL.z1 - 1.6, 0xffa347, 20, 10);
  booth(k, -9.6);
  booth(k, 9.6);
  hallStory(k);
  const mid = SUMP_WORKS_PLACES.misprintFloor.at;
  for (const s of [1, -1]) lamp(k, mid[0] + s * 3.4, top - 0.5, mid[2], Math.PI / 2, 2.4, 'white', 62, 17);
}

/**
 * A quality-assurance booth high on the north wall, either side of the winch: a lit window the width of a lorry, and the
 * people who watch. They do not move. Its only light is behind them.
 */
function booth(k: Kit, x: number): void {
  const g = k.geo, y = F + 5.1, hw = 2.5, h = 1.9, d = 0.85;
  k.push(x, y, HALL.z0, 0);
  g.use('panel').tint(0.62, 0.7, 0.8);
  g.bevel(0, -0.32, d / 2, hw + 0.2, 0.32, d / 2, 0.06);
  g.bevel(0, h + 0.2, d / 2, hw + 0.2, 0.2, d / 2, 0.06);
  for (const s of [-1, 1]) g.bevel(s * (hw + 0.1), h / 2, d / 2, 0.1, h / 2, d / 2, 0.03);
  glow(k, 0.5, 0.33, 0.16).box(0, h / 2, 0.06, hw, h / 2, 0.01, FACE.pz);
  glow(k, 3, 2.2, 1.2).box(0, h - 0.12, 0.09, hw - 0.4, 0.03, 0.02, FACE.pz);
  // Three of them, one at the glass.
  for (const [u, s, z] of [[-1.5, 1, 0.3], [-0.9, 0.96, 0.26], [1.35, 1.04, 0.52]] as const) {
    k.push(u, 0, z, 0);
    g.use('rubber').tint(0.05).lathe([0.21, 0, 0.21, 0.5, 0.25, 0.86, 0.2, 0.98, 0.07, 1.03, 0.065, 1.09, 0.1, 1.14, 0.112, 1.26, 0.085, 1.36, 0.01, 1.4].map(v => v * s), 0, 0, 0, 9, true);
    k.pop();
  }
  g.use('steelDark').tint(0.5);
  for (let i = 0; i <= 4; i++) g.box(-hw + (i * hw) / 2, h / 2, d - 0.06, 0.035, h / 2, 0.04, FACE.all);
  g.box(0, h * 0.72, d - 0.06, hw, 0.025, 0.035, FACE.all);
  g.use('glass').tint(0.7, 0.8, 0.85).box(0, h / 2, d - 0.05, hw, h / 2, 0.005, FACE.pz);
  for (const s of [-1, 1]) k.beam(s * hw, -0.6, d - 0.1, s * hw, -1.7, 0.03, 0.06, 0.08, 'steelDark');
  k.light(0, 0.9, d + 0.9, 0xffc98a, 7, 6);
  k.pop();
  sign(k, 'PLEASE QUEUE', x, y - 1.05, HALL.z0 + 0.13, 0, 2.6);
  g.tint(1);
}

/** What the hall has had through it: runs under every rail and pipe, drag marks from the hatches to the belts, wet tile. */
function hallStory(k: Kit): void {
  const g = k.geo;
  const { x0, x1, z0, z1 } = HALL, top = F + CEIL.hall;
  for (const x of [-25, -6, 6, 25]) drips(k, rng, x, z0, 0, 9, F + 0.2, F + 3, 16, BLOOD);
  for (const [x, w] of [[-20, 16], [20, 16]] as const) drips(k, rng, x, z0, 0, w, F + 3.1, F + 8.6, 24, RUST_RUN);
  for (const z of [-6, 14]) drips(k, rng, x0, z, Math.PI / 2, 10, F + 0.2, F + 3.4, 22, GREASE);
  drips(k, rng, x1, 13, -Math.PI / 2, 10, F + 0.2, F + 5.2, 22, RUST_RUN);
  for (const x of [-20, 20]) drips(k, rng, x, z1, Math.PI, 16, F + 0.2, F + 3, 24, BLOOD);
  // Under the hanging line, and from each hatch to the nearest belt.
  for (const z of [-9, 17]) for (let x = x0 + 4; x < x1 - 3; x += 2.6) if (rng() < 0.75) stain(k, rng, x + rng() - 0.5, F, z + rng() * 1.2 - 0.6, 0.25 + rng() * 0.7, BLOOD, 1 + rng() * 0.7, rng() * 3);
  for (const hx of [-16, 0, 16]) for (let i = 0; i < 6; i++) stain(k, rng, hx + 0.5 * Math.sin(i * 1.1), F, z0 + 4.4 + i * 0.42, 0.3 + rng() * 0.2, BLOOD, 1.7, 1.57);
  for (const [x, z, r] of [[-7, 6, 1.7], [8, 0.4, 1.4], [17, 5.6, 2], [-19, 3, 1.6], [4, 10.4, 1.5], [-6, -4, 1.5], [24, -8.6, 1.6], [0, 15, 1.3]] as const) stain(k, rng, x, F, z, r, GREASE, 1.5, rng() * 3);
  for (let i = 0; i < 9; i++) stain(k, rng, (rng() - 0.5) * 6, F, 3 + (rng() - 0.5) * 6, 0.4 + rng(), BLOOD, 1.2, rng() * 3);
  // Ducts across the roof between the trusses, and slack cable from the hub out to the walls.
  for (const x of [-18, 18]) {
    g.use('panel').tint(0.66, 0.74, 0.84).box(x, top - 0.5, (z0 + z1) / 2, 0.7, 0.36, (z1 - z0) / 2, FACE.noBottom | FACE.ny);
    g.use('steelDark').tint(0.7);
    for (let z = z0 + 2; z < z1; z += 3) g.box(x, top - 0.5, z, 0.78, 0.44, 0.05, FACE.all);
  }
  g.use('rubber').tint(0.12);
  for (const [x, z] of [[-29.6, 4], [29.6, 0], [-10, -13.7], [12, 19.7]] as const) g.tube([0, top - 0.6, 3, x * 0.4, top - 2.1, 3 + (z - 3) * 0.4, x * 0.75, top - 1.7, 3 + (z - 3) * 0.75, x, top - 0.7, z], 0.045, 5);
  g.tint(1);
}

export function authorReceiving(k: Kit, spec: MapSpec): void {
  rng = mulberry32(0x7712);
  shell(k, spec);
  cranes(k);
  const A = SUMP_WORKS_ANCHORS;
  // Each station sits on the wall its winch is a metre off, facing the way the plan says the winch faces.
  const feed = A.winch_feed.at, repair = A.winch_repair.at, tether = A.winch_tether.at;
  winchStation(k, HALL.x0, feed[2], Math.PI / 2, 1);
  winchStation(k, repair[0], HALL.z0, 0, 2);
  winchStation(k, HALL.x1, tether[2], -Math.PI / 2, 3);
  floorWork(k, spec);
  dressing(k);
}
