/**
 * The Decon Airlock, the Sorting Yard and the cull room off its east wall (plan.ts: `airlock`, `yard`, `cull`).
 *
 *   AIRLOCK   steel, 12 m by 16 m under a 4.5 m roof. Four yellow decon bars overhead, a sealed blast door behind and the
 *             inner gate ahead.
 *   YARD      four lines of conveyor in two halves with a cross aisle between them, HOLDFAST 7742-F crates on the belts
 *             and stacked behind their south ends, meat rails under the roof, sorting chutes in the west wall. An inspection
 *             bridge over the cross aisle lets the player switch flanks above the Butcher.
 *   CULL ROOM tiled, red-lit, 10 m by 12 m: the Hook Butcher's door.
 */
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import { glow } from '../../kit/glow';
import type { Kit } from '../../kit/kit';
import { pipe, vent } from '../../kit/props';
import { wrapped } from '../../kit/remains';
import { floorStencil, stencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { type Block, CEIL, CONVEYORS, FACE as HEADING, GATES, HALL, LV, SPACES, SUMP_WORKS_PLACES } from './plan';
import {
  BLOOD, COLD_WHITE, crate, crateStack, drips, FILL, GREASE, hook, hookRail, lamp, lid, mark, numerals, portal, type Rgb, RUST_RUN, sign, slabFloor, stain, wall,
} from './shell';

const F = LV.floor;
const space = (id: string) => SPACES.find(s => s.id === id)!;
const AIR = space('airlock'), YARD = space('yard'), CULL = space('cull');
const PAINT: Rgb = [0.8, 0.66, 0.2];
/** Its own stream: the kit's also places crates that have colliders. */
let rng = mulberry32(0);

function airlock(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const { x0, x1, z0, z1 } = AIR;
  const top = F + CEIL.airlock;
  slabFloor(k, 'steel', [0.56, 0.6, 0.66], x0 - 1, z0, x1 + 1, z1 + 0.8, F);

  // The outer gate: the Blast Gate's inner face. Its frame is here; behind where the leaf runs the way up is welded shut.
  const outer = portal(k, spec, GATES.deconOuter, { lo: z1 - 1.05, hi: z1 + 0.8, glow: 'emissiveRed' });
  wall(k, spec, { axis: 'x', at: z1, thick: 1.6, from: x0 - 1, to: x1 + 1, y0: F, y1: top + 1, lo: 'steel', holes: [outer] });
  const gw = GATES.deconOuter.width / 2, gh = GATES.deconOuter.height, pz = z1 + 0.3;
  k.block('steelDark', -gw, F, pz, gw, F + gh, z1 + 0.8, 0.04, 'metal');
  g.use('steel').tint(0.36, 0.4, 0.46);
  for (const v of [0.9, 2.0, 3.1]) g.bevel(0, F + v, pz - 0.05, gw - 0.2, 0.11, 0.05, 0.02);
  g.use('steelDark').tint(0.16).box(0, F + gh / 2, pz - 0.006, 0.03, gh / 2, 0.006, FACE.nz);
  g.use('hazard').tint(0.8).box(0, F + 0.3, pz - 0.006, gw - 0.1, 0.22, 0.006, FACE.nz);
  g.use('emissiveRed').tint(1);
  for (const u of [-1.5, 1.5]) g.box(u, F + 2.55, pz - 0.008, 0.5, 0.02, 0.008, FACE.nz);
  g.tint(1);

  wall(k, spec, { axis: 'z', at: x0 - 0.5, thick: 1, from: z0, to: z1 + 0.8, y0: F, y1: top + 1, hi: 'steel' });
  wall(k, spec, { axis: 'z', at: x1 + 0.5, thick: 1, from: z0, to: z1 + 0.8, y0: F, y1: top + 1, lo: 'steel' });
  lid(k, x0 - 1, z0 - 1, x1 + 1, z1 + 0.8, top, [0.26, 0.3, 0.36]);

  // Four decon bars: a yellow hoop wall to wall, nozzles along it and one thin line of cold light.
  for (let i = 0; i < 4; i++) {
    const z = z0 + 2.4 + i * 3.4;
    g.use('paintYellow').tint(0.86, 0.68, 0.14);
    for (const s of [1, -1]) {
      g.bevel(s * (x1 - 0.42), F + (top - 0.75) / 2, z, 0.09, (top - 0.75) / 2, 0.09, 0.025);
      g.bevel(s * (x1 - 0.72), top - 0.9, z, 0.3, 0.07, 0.07, 0.02);
    }
    g.bevel(0, top - 0.75, z, x1 - 0.36, 0.09, 0.09, 0.025);
    g.use('hazard').tint(0.8);
    for (const s of [1, -1]) g.box(s * (x1 - 0.42), F + 0.3, z, 0.1, 0.3, 0.1, FACE.sides);
    g.use('steel').tint(0.6, 0.66, 0.72);
    for (let u = -4.4; u <= 4.41; u += 1.1) g.cyl(u, top - 0.84, z, u, top - 1.0, z, 0.05, 0.035, 6, false, true);
    glow(k, 0.3, 1.5, 1.9).box(0, top - 0.85, z + 0.1, x1 - 0.9, 0.012, 0.012, FACE.ny | FACE.pz);
  }

  // Floor: a drain grating down the middle, hazard down both sides, the stand-here box where the squad arrives.
  mark(k, 'grate', 0.7, -1.5, z0 + 1.2, 1.5, z1 - 2.4, F + 0.012);
  for (const s of [1, -1]) mark(k, 'hazard', 0.8, s * (x1 - 0.7) - 0.15, z0 + 0.4, s * (x1 - 0.7) + 0.15, z1 - 1.3, F + 0.012);
  for (const [a, b] of [[-3.2, -3.08], [3.08, 3.2]] as const) mark(k, 'paintYellow', PAINT, a, z1 - 8.5, b, z1 - 1.6, F + 0.013);
  mark(k, 'paintYellow', PAINT, -3.2, z1 - 8.62, 3.2, z1 - 8.5, F + 0.013);

  // Pipes, vents and the cycle console by the inner gate.
  pipe(k, [x1 - 0.2, top - 0.5, z0 + 0.4, x1 - 0.2, top - 0.5, z1 - 1.2], 0.11, 'steel', 5);
  pipe(k, [x0 + 0.2, top - 0.42, z0 + 0.4, x0 + 0.2, top - 0.42, z1 - 1.2], 0.08, 'rust', 5);
  vent(k, x0 + 0.03, F + 3.0, z0 + 4.1, Math.PI / 2, 1.5, 0.8);
  vent(k, x1 - 0.03, F + 3.0, z0 + 11, -Math.PI / 2, 1.5, 0.8);
  k.push(x1 - 0.42, F, z0 + 0.9, -Math.PI / 2);
  g.use('panel').tint(0.3, 0.35, 0.42).bevel(0, 0.6, 0, 0.55, 0.6, 0.3, 0.05);
  g.use('steelDark').tint(0.3).bevel(0, 1.28, -0.04, 0.5, 0.1, 0.24, 0.03);
  g.tint(1).use('screen').box(0, 1.0, 0.305, 0.36, 0.14, 0.005, FACE.pz);
  g.use('emissiveOrange').box(0.32, 0.7, 0.305, 0.05, 0.05, 0.005, FACE.pz);
  k.collide(0, 0.7, 0, 0.55, 0.7, 0.3, 'metal');
  k.pop();
  // Signs sit in the bays between the decon hoops, and the gate's own beside it: its head is at the roof.
  sign(k, 'COMPLIANCE IS MANDATORY', x0 + 0.13, F + 2.2, z0 + 7.5, Math.PI / 2, 3);
  sign(k, 'NO SMOKING', x1 - 0.13, F + 2.2, z0 + 4.1, -Math.PI / 2, 2);
  sign(k, 'BLAST DOOR', x1 - 1.35, F + 2.5, z1 - 0.93, Math.PI, 2);
  sign(k, 'GATE 1', x0 + 1.35, F + 2.5, z1 - 0.93, Math.PI, 2);

  // Light: cold cyan under the bars, and the first sodium lamp over the inner gate.
  lamp(k, 0, top - 0.2, z0 + 11.2, Math.PI / 2, 1.8, 'white', 34, 12);
  lamp(k, 0, top - 0.2, z0 + 4.4, Math.PI / 2, 1.8, 'white', 26, 11);
  lamp(k, 0, top - 0.2, z0 + 1.3, 0, 2, 'sodium', 12, 6);

  // The last shift's aprons, still wet, on a rail down each side between the decon hoops.
  for (const [s, zc] of [[-1, z0 + 10.8], [1, z0 + 7.5], [-1, z0 + 4.1]] as const) {
    const x = s * (x1 - 0.16);
    k.beam(x, F + 1.95, zc - 1.2, x, F + 1.95, zc + 1.2, 0.03, 0.03, 'steel');
    for (let i = 0; i < 4; i++) {
      const z = zc - 0.93 + i * 0.62, d = -s * (0.05 + rng() * 0.05), len = 1.05 + rng() * 0.25;
      g.use('rubber').tint(...(i === 2 ? [0.5, 0.42, 0.12] as const : [0.3, 0.34, 0.36] as const));
      k.push(x + d, F + 1.93, z, (-s * Math.PI) / 2);
      g.quad(-0.24, -len, 0.05, 0.24, -len, 0.05, 0.2, -0.3, 0.03, -0.2, -0.3, 0.03);
      g.quad(-0.2, -0.3, 0.03, 0.2, -0.3, 0.03, 0.09, 0, 0, -0.09, 0, 0);
      if (rng() < 0.7) g.use('paintRed').tint(...BLOOD).quad(-0.17, -len + 0.06, 0.056, 0.15, -len + 0.12, 0.056, 0.1, -0.5, 0.045, -0.1, -0.42, 0.045);
      k.pop();
    }
  }
  g.tint(1);
  for (const s of [1, -1]) drips(k, rng, s * x1, z0 + 7, (-s * Math.PI) / 2, 13, F + 0.4, F + 3.6, 16, RUST_RUN);
  for (let i = 0; i < 7; i++) stain(k, rng, -3 + rng() * 6, F, z0 + 1.5 + rng() * 12, 0.4 + rng() * 0.7, i % 3 ? GREASE : BLOOD, 1.6, 1.5);
}

/** One half of a sorting line: frame, belt, rollers and a drive under the outer end. The crates ride on top. */
function conveyor(k: Kit, spec: MapSpec, b: Block): void {
  const g = k.geo;
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2;
  const y = b.y0, h = b.y1 - b.y0;
  k.collide(cx, y + h / 2, cz, hx, h / 2, hz, 'metal');
  spec.plan?.blocks.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
  for (const s of [1, -1]) {
    g.use('steelDark').tint(0.8, 0.88, 1).bevel(cx + s * (hx - 0.12), y + h - 0.2, cz, 0.12, 0.2, hz, 0.03);
    for (let i = 0; i < 5; i++) g.bevel(cx + s * (hx - 0.14), y + (h - 0.4) / 2, cz - hz + 0.5 + (i * (2 * hz - 1)) / 4, 0.09, (h - 0.4) / 2, 0.09, 0.02);
    // Skirt between the legs and a low guard along the belt.
    g.use('panel').tint(0.55, 0.62, 0.72).box(cx + s * (hx - 0.2), y + 0.36, cz, 0.015, 0.2, hz - 0.6, FACE.px | FACE.nx);
    g.use('paintYellow').tint(0.62, 0.5, 0.14).box(cx + s * (hx - 0.05), y + h + 0.11, cz, 0.03, 0.03, hz - 0.2, FACE.all);
    g.use('steelDark').tint(0.4);
    for (let i = 0; i < 5; i++) g.box(cx + s * (hx - 0.05), y + h + 0.04, cz - hz + 0.3 + (i * (2 * hz - 0.6)) / 4, 0.025, 0.05, 0.025, FACE.sides);
  }
  // Belt, its slats, and the return run underneath.
  g.use('rubber').tint(0.85).slab(cx, y + h - 0.03, cz, hx - 0.24, 0.03, hz - 0.2, 3, FACE.py);
  g.box(cx, y + 0.52, cz, hx - 0.28, 0.02, hz - 0.4, FACE.ny);
  g.use('steelDark').tint(0.22);
  for (let u = -hz + 0.6; u < hz - 0.3; u += 0.9) g.box(cx, y + h + 0.002, cz + u, hx - 0.26, 0.001, 0.03, FACE.py);
  g.use('steel').tint(0.5, 0.55, 0.6);
  for (const e of [1, -1]) g.cyl(cx - hx + 0.24, y + h - 0.3, cz + e * (hz - 0.3), cx + hx - 0.24, y + h - 0.3, cz + e * (hz - 0.3), 0.3, 0.3, 10, false, false);
  // Drive: a housing under the end away from the cross aisle, a hazard band and one red stop light.
  const out = cz > 42 ? 1 : -1;
  g.use('panel').tint(0.32, 0.37, 0.44).bevel(cx, y + 0.36, cz + out * (hz - 0.8), hx - 0.4, 0.34, 0.5, 0.06);
  g.use('paintYellow').tint(0.74, 0.58, 0.12).box(cx, y + 0.56, cz + out * (hz - 0.29), hx - 0.5, 0.05, 0.004, out > 0 ? FACE.pz : FACE.nz);
  g.tint(1).use('emissiveRed').box(cx + hx - 0.7, y + 0.3, cz + out * (hz - 0.29), 0.05, 0.05, 0.005, out > 0 ? FACE.pz : FACE.nz);

  // Between the freight, what the freight was for: bodies in sheeting, across the belt. Where they lay, it is still wet.
  for (const [i, v] of [-0.5, 0.5].entries()) {
    const u = v * (hz - 1.7) + (rng() - 0.5) * 0.3, side = rng() < 0.5 ? 1 : -1;
    g.use('paintRed').tint(...BLOOD).box(cx, y + h + 0.006, cz + u, hx - 0.4, 0.001, 0.34 + rng() * 0.3, FACE.py);
    if (i === 1 && rng() < 0.35) continue;
    for (let n = 0; n < (rng() < 0.4 ? 2 : 1); n++) {
      k.push(cx + side * 0.95, y + h + 0.16, cz + u + n * 0.52 - 0.1, (rng() - 0.5) * 0.3, (side * Math.PI) / 2);
      wrapped(k, 1.75 + rng() * 0.2, rng);
      k.pop();
    }
  }

  // HOLDFAST crates on the belt, labels to the aisles. Some gaps, a few doubled.
  for (let i = 0; i < 3; i++) {
    if (k.rng() < 0.2) continue;
    const u = -hz + 1.7 + (i * (2 * hz - 3.4)) / 2 + k.rand(-0.5, 0.5);
    const px = cx + k.rand(-0.45, 0.45), yaw = Math.PI / 2 + k.rand(-0.14, 0.14);
    const tall = k.rng() < 0.3 ? 1.2 : 1.0;
    crate(k, px, y + h, cz + u, yaw, { sy: tall });
    if (k.rng() < 0.3) crate(k, px + k.rand(-0.1, 0.1), y + h + tall, cz + u + k.rand(-0.1, 0.1), yaw + k.rand(-0.3, 0.3), { sy: 0.9 });
  }
}

/** A sorting chute in the west wall: a dark mouth behind a strip curtain, a steel hood over it and its number. */
function chute(k: Kit, x: number, z: number, n: number): void {
  const g = k.geo;
  g.use('rubber').tint(0.05).box(x + 0.03, F + 1.15, z, 0.006, 1.15, 1.15, FACE.px);
  g.use('steelDark').tint(0.4, 0.44, 0.5);
  for (const s of [1, -1]) g.bevel(x + 0.1, F + 1.2, z + s * 1.25, 0.1, 1.2, 0.1, 0.03);
  g.bevel(x + 0.1, F + 2.4, z, 0.1, 0.1, 1.35, 0.03);
  g.use('steel').tint(0.44, 0.49, 0.56);
  g.quad(x + 0.02, F + 3.1, z + 1.4, x + 0.95, F + 2.52, z + 1.4, x + 0.95, F + 2.52, z - 1.4, x + 0.02, F + 3.1, z - 1.4);
  g.quad(x + 0.02, F + 3.04, z - 1.4, x + 0.95, F + 2.46, z - 1.4, x + 0.95, F + 2.46, z + 1.4, x + 0.02, F + 3.04, z + 1.4);
  g.use('rubber').tint(0.3, 0.34, 0.3);
  for (let i = 0; i < 6; i++) g.box(x + 0.16, F + 1.55 + (i % 2) * 0.06, z - 1.0 + i * 0.4, 0.006, 0.75 - (i % 2) * 0.06, 0.17, FACE.px | FACE.nx);
  g.use('hazard').tint(0.8).box(x + 0.5, F + 0.012, z, 0.45, 0.001, 1.3, FACE.py);
  g.tint(1);
  k.push(x + 0.03, F + 3.75, z, Math.PI / 2);
  stencil(k, String(n) as '1', 0, 0, 0, 0.8, [0.84, 0.8, 0.62]);
  k.pop();
}

/** Sorting inspection. Enter up the west flight from decon, look straight
 * down the axes of the belts, then drop behind the east wave or take the
 * opposite stair to the shutter. Both long sightlines underneath stay open. */
function inspection(k: Kit, spec: MapSpec): void {
  const g = k.geo, y = LV.sorter, z = 42;
  k.catwalk(-16, z, 16, z, y, 3, 'none');
  spec.plan?.decks.push({ x0: -16, x1: 16, z0: z - 1.5, z1: z + 1.5 });
  for (const s of [-1, 1]) {
    const x = s * 14.5, head = z - s * 1.5, foot = head - s * 6.5;
    k.stairs(x, foot, F, x, head, y, 3);
    spec.plan?.decks.push({ x0: x - 1.5, x1: x + 1.5, z0: Math.min(head, foot), z1: Math.max(head, foot) });
    k.rail([16 * s, y, head, 16 * s, y, z + s * 1.5, 12.9 * s, y, z + s * 1.5]);
    // A sprint up the incline launches the player. Catch them on the landing.
    g.use('grate').tint(0.65).slab(x, y + 1.2, z + s * 1.5, 1.5, 1.2, 0.04, 2, FACE.nz | FACE.pz);
    k.collide(x, y + 1.2, z + s * 1.5, 1.5, 1.2, 0.05, 'grate', false);
    k.beam(x - 1.5, y + 2.4, z + s * 1.5, x + 1.5, y + 2.4, z + s * 1.5, 0.05, 0.06);
    k.rail([-13 * s, y, head, 13 * s, y, head]);
    mark(k, 'hazard', 0.9, x - 1.5, foot - 0.25, x + 1.5, foot + 0.25, F + 0.018);
    for (const edge of [-1, 1]) {
      const az = z + edge * 1.5;
      k.ibeam(s * 16, y - 0.23, az, s * 16, CEIL.yard, az, 0.14, 0.12);
      k.ibeam(0, y - 0.18, az, s * 16, y - 0.18, az, 0.35, 0.14);
      // A plated fascia with a painted edge: the bridge is a thing with weight, not two lines of light.
      g.use('panel').tint(0.66, 0.74, 0.84).box(s * 8, y - 0.28, az + edge * 0.09, 7.9, 0.24, 0.02, FACE.all);
      g.use('paintYellow').tint(0.62, 0.46, 0.09).box(s * 8, y - 0.09, az + edge * 0.112, 7.9, 0.05, 0.004, FACE.pz | FACE.nz);
      g.use('steelDark').tint(0.7);
      for (let u = 1; u < 16; u += 1.9) g.box(s * u, y - 0.28, az + edge * 0.12, 0.05, 0.24, 0.02, FACE.all);
    }
    // Shielded viewing stations flank the gap in the middle of the bridge.
    k.push(s * 4, y, z + s * 1.28);
    g.use('panel').tint(0.42, 0.5, 0.57).bevel(0, 0.52, 0, 1.8, 0.52, 0.19, 0.08);
    g.use('hazard').tint(0.8).box(0, 0.84, 0, 1.75, 0.08, 0.2, FACE.pz | FACE.nz);
    k.collide(0, 0.52, 0, 1.8, 0.52, 0.19, 'metal');
    k.pop();
    lamp(k, x, CEIL.yard - 1.1, foot - s, 0, 2.2, 'white', 40, 14, 0.9);
  }
  lamp(k, 0, y - 0.38, z, 0, 2.4, 'white', 13, 7);
  // Tracks left by the hooks going into the cull room.
  for (let i = 0; i < 18; i++) {
    const f = i / 17, x = 16 + f * 12, az = 41.2 - f + Math.sin(f * 8) * 0.25;
    g.use('paintRed').tint(0.32, 0.017, 0.021).lathe([0.12 + f * 0.4, 0.017, 0.01, 0.017], x, 0, az, 8, false);
  }
  g.tint(1);
  k.light(26.4, 2.6, 40, 'red', 15, 7);
}

function yard(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const { x0, x1, z0, z1 } = YARD;
  const top = F + CEIL.yard, hallTop = F + CEIL.hall;
  slabFloor(k, 'concrete', [0.84, 0.88, 0.94], x0 - 1, HALL.z1, x1 + 1, AIR.z0, F);

  // South wall, two metres thick, with the airlock's inner gate (G2) in the middle of it.
  const inner = portal(k, spec, GATES.deconInner, { lo: z1 - 0.25, hi: AIR.z0 + 0.25, sign: 'GATE 2' });
  const sAt = (z1 + AIR.z0) / 2, sThick = AIR.z0 - z1;
  wall(k, spec, { axis: 'x', at: sAt, thick: sThick, from: x0 - 1, to: AIR.x0 - 1, y0: F, y1: top + 1, lo: 'works' });
  wall(k, spec, {
    axis: 'x', at: sAt, thick: sThick, from: AIR.x0 - 1, to: AIR.x1 + 1, y0: F, y1: top + 1,
    lo: 'works', hi: 'steel', hiClip: [F, F + CEIL.airlock], holes: [inner],
  });
  wall(k, spec, { axis: 'x', at: sAt, thick: sThick, from: AIR.x1 + 1, to: x1 + 1, y0: F, y1: top + 1, lo: 'works' });

  // North wall, four metres thick: the Receiving Hall's shutter (G3) runs in the middle of it. Its far face is the hall's.
  const shutter = portal(k, spec, GATES.hallShutter, { lo: HALL.z1 - 0.25, hi: z0 + 0.25, sign: 'GATE 3', housing: 0 });
  wall(k, spec, {
    axis: 'x', at: (HALL.z1 + z0) / 2, thick: z0 - HALL.z1, from: HALL.x0 - 1, to: HALL.x1 + 1, y0: F, y1: hallTop + 1,
    lo: 'tile', hi: 'works', hiClip: [F, top], holes: [shutter],
  });

  // East wall with the cull room's door; west wall with the chutes.
  const door = SUMP_WORKS_PLACES.butcherDoor.at;
  const cullDoor = portal(k, spec, { at: [x1 + 0.5, F, door[2]], yaw: HEADING.west, width: 4, height: 3.4 }, {
    lo: x1 - 0.2, hi: x1 + 1.2, sign: 'NO ENTRY', signSide: -1, glow: 'emissiveRed',
  });
  const east = { axis: 'z', at: x1 + 0.5, thick: 1, y0: F, y1: top + 1, lo: 'works' } as const;
  wall(k, spec, { ...east, from: HALL.z1, to: CULL.z0 });
  wall(k, spec, { ...east, from: CULL.z0, to: CULL.z1, hi: 'tile', hiClip: [F, F + CEIL.airlock], holes: [cullDoor] });
  wall(k, spec, { ...east, from: CULL.z1, to: AIR.z0 });
  wall(k, spec, { axis: 'z', at: x0 - 0.5, thick: 1, from: HALL.z1, to: AIR.z0, y0: F, y1: top + 1, hi: 'works' });
  lid(k, x0 - 1, z0 - 0.5, x1 + 1, z1 + 0.5, top, [0.2, 0.23, 0.28]);

  for (const b of CONVEYORS) conveyor(k, spec, b);

  // Crate stacks: one behind the south end of each line, three against the east wall. Nothing stands in a lane.
  for (const x of [-20, -9, 9, 20]) {
    crateStack(k, x, F, z1 - 1.4, k.rand(-0.06, 0.06), Math.abs(x) > 10 ? 2 : 1);
    spec.plan?.blocks.push({ x0: x - 1.3, z0: z1 - 2.7, x1: x + 1.3, z1: z1 - 0.1 });
  }
  for (const [z, n] of [[30.6, 2], [50.2, 1], [53.9, 2]] as const) {
    crateStack(k, x1 - 1.6, F, z, Math.PI / 2 + k.rand(-0.05, 0.05), n);
    spec.plan?.blocks.push({ x0: x1 - 2.9, z0: z - 1.3, x1: x1 - 0.3, z1: z + 1.3 });
  }

  // Sorting chutes in the west wall, either side of the cross aisle.
  [32.5, 37, 47, 51.5].forEach((z, i) => chute(k, x0, z, i + 1));

  inspection(k, spec);

  // Roof: three trusses, four meat rails over the lines and one transfer rail over the cross aisle.
  for (const tz of [30, 42, 54]) k.truss(x0, top - 0.7, tz, x1, top - 0.7, tz, 1.0, 0.6, 'steelDark', 0.08);
  for (const rx of [-20, -9, 9, 20]) {
    hookRail(k, rx, z0 + 2, rx, 40, F + 6.3, top, 2.4, 0.48);
    hookRail(k, rx, 44, rx, z1 - 2, F + 6.3, top, 2.4, 0.48);
  }
  hookRail(k, x0 + 1, 42, x1 - 1, 42, F + 6.05, top, 3.2, 0);

  // Floor paint. The lanes: a line down both sides of every belt, a number and a chevron at the foot of each aisle.
  for (const b of CONVEYORS) {
    for (const x of [b.x0 - 0.5, b.x1 + 0.38]) mark(k, 'paintYellow', PAINT, x, b.z0 - 0.5, x + 0.12, b.z1 + 0.5, F + 0.012);
  }
  for (const z of [39.3, 44.55]) mark(k, 'hazard', 0.75, x0 + 0.6, z, x1 - 0.6, z + 0.15, F + 0.012);
  [-25, -14.5, 0, 14.5, 25].forEach((x, i) => {
    floorStencil(k, String(i + 1) as '1', x, 47.2, 0, 1.3, PAINT);
    floorStencil(k, 'CHEVRON', x, 49.4, 0, 1.2, PAINT);
  });
  floorStencil(k, 'LANES', 0, 54, 0, 0.9, PAINT);
  mark(k, 'hazard', 0.8, -4.6, z0 + 0.7, 4.6, z0 + 1.2, F + 0.012);
  mark(k, 'grate', 0.7, x0 + 1.2, 41.7, x1 - 1.2, 42.3, F + 0.011);

  // Signs and pipes.
  sign(k, 'PLEASE QUEUE', x0 + 0.13, F + 4.9, 42, Math.PI / 2, 3.6);
  sign(k, 'LOADING', x1 - 0.13, F + 4.4, 30.6, -Math.PI / 2, 3);
  sign(k, 'BREAKAGES ARE ITEMISED', 15, F + 3.6, z1 - 0.13, Math.PI, 4.4);
  sign(k, 'SECTOR 01', -15, F + 3.6, z1 - 0.13, Math.PI, 3);
  pipe(k, [x1 - 0.35, F + 5.6, HALL.z1 + 4.4, x1 - 0.35, F + 5.6, z1 - 0.4], 0.16, 'steel', 6);
  pipe(k, [x1 - 0.3, F + 5.1, HALL.z1 + 4.4, x1 - 0.3, F + 5.1, z1 - 0.4], 0.09, 'rust', 6);
  pipe(k, [x0 + 0.35, F + 6.4, HALL.z1 + 4.4, x0 + 0.35, F + 6.4, z1 - 0.4], 0.2, 'steel', 7);
  // The shutter's number, big, either side of it.
  for (const s of [1, -1]) numerals(k, '3', s * 6.6, F + 2.9, z0 + 0.03, 1.6, [0.8, 0.66, 0.2]);

  // Six cold work lamps, each a pool of its own with the dark between them. The one warm light is over the way on.
  for (const x of [-14.5, 0, 14.5]) for (const z of [34, 50.5]) lamp(k, x, top - 1.1, z, 0, 2.6, 'white', x === 0 ? 52 : 60, 18, 0.9);
  for (const x of [-13, 13]) k.light(x, F + 4.5, 42, FILL, 66, 24);
  k.light(0, F + 4.5, 57, FILL, 40, 16);
  // Low bulkheads on the belts' outer sides pick out the freight numbers.
  for (const x of [-25.5, 25.5]) for (const z of [31, 53]) k.light(x, F + 3.2, z, COLD_WHITE, 20, 9);
  lamp(k, 0, F + 6.5, z0 + 0.9, 0, 3, 'sodium', 26, 10);
  lamp(k, 0, F + 4.6, z1 - 0.7, 0, 2.2, 'sodium', 10, 6);
  yardStory(k);
  g.tint(1);
}

/** What the shift left: ducts and cable under the roof, runs down the walls, blood under every rail, a drain that gave up. */
function yardStory(k: Kit): void {
  const g = k.geo;
  const { x0, x1, z0, z1 } = YARD;
  const top = F + CEIL.yard;
  // Two square ducts the length of the room, flanged every three metres, each with a grille over the lanes.
  for (const x of [-14.5, 14.5]) {
    g.use('panel').tint(0.7, 0.78, 0.88).box(x, top - 0.42, (z0 + z1) / 2, 0.55, 0.3, (z1 - z0) / 2, FACE.noBottom | FACE.ny);
    g.use('steelDark').tint(0.75);
    for (let z = z0 + 1.5; z < z1; z += 3) g.box(x, top - 0.42, z, 0.62, 0.37, 0.05, FACE.all);
  }
  for (const x of [x0 + 0.5, x1 - 0.5]) for (let z = z0 + 4; z < z1 - 6; z += 6) {
    g.use('rubber').tint(0.12).tube([x, top - 0.1, z, x, top - 0.75 - rng() * 0.5, z + 3, x, top - 0.1, z + 6], 0.035, 5);
  }
  g.tint(1);
  drips(k, rng, x0, 42, Math.PI / 2, 34, F + 0.5, F + 6.6, 40, RUST_RUN);
  drips(k, rng, x1, 29, -Math.PI / 2, 9, F + 0.5, F + 6.6, 14, RUST_RUN);
  drips(k, rng, x1, 52, -Math.PI / 2, 13, F + 0.5, F + 6.6, 18, RUST_RUN);
  drips(k, rng, x0, 34.7, Math.PI / 2, 7, F, F + 2.6, 16, BLOOD);
  drips(k, rng, x0, 49.2, Math.PI / 2, 7, F, F + 2.6, 14, BLOOD);
  for (const x of [-16, 16]) drips(k, rng, x, z0, 0, 18, F + 0.3, F + 6.4, 20, RUST_RUN);
  // Under the rails: a line of drops and pools down the outside of every belt, and grease where the trolleys run.
  for (const x of [-23.6, -16.6, -12.4, -5.6, 5.6, 12.4, 16.6, 23.6]) for (let i = 0; i < 4; i++) {
    stain(k, rng, x + rng() * 0.8 - 0.4, F, z0 + 3 + rng() * (z1 - z0 - 6), 0.3 + rng() * 0.75, rng() < 0.6 ? BLOOD : GREASE, 1 + rng(), rng() * 3);
  }
  for (const [x, z, r] of [[-1.5, 36, 1.5], [2, 52.6, 1.2], [-14.6, 46, 1.4], [14.2, 33, 1.6], [25, 37, 1.3]] as const) stain(k, rng, x, F, z, r, GREASE, 1.5, rng() * 3);
  // One went past the end of its belt and was dragged to the shutter.
  for (let i = 0; i < 9; i++) stain(k, rng, 3.4 - i * 0.18, F, 30.4 - i * 0.62, 0.34 + rng() * 0.16, BLOOD, 1.9, 1.35);
}

/** A stainless table: a lipped top, a shelf and four legs. */
function table(k: Kit, x0: number, z0: number, x1: number, z1: number, h = 0.92): void {
  const g = k.geo;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  g.use('steel').tint(0.7, 0.76, 0.84).bevel(cx, F + h - 0.035, cz, hx, 0.035, hz, 0.012);
  g.use('steel').tint(0.56, 0.62, 0.7).bevel(cx, F + 0.26, cz, hx - 0.08, 0.02, hz - 0.08, 0.008);
  g.use('steelDark').tint(0.52, 0.56, 0.64);
  for (const sx of [1, -1]) for (const sz of [1, -1]) g.box(cx + sx * (hx - 0.06), F + (h - 0.07) / 2, cz + sz * (hz - 0.06), 0.03, (h - 0.07) / 2, 0.03, FACE.sides);
  g.tint(1);
  k.collide(cx, F + h / 2, cz, hx, h / 2, hz, 'metal');
}

function cull(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const { x0, x1, z0, z1 } = CULL;
  const top = F + CEIL.airlock;
  slabFloor(k, 'tile', [0.95, 0.95, 0.92], x0 + 1, z0 - 1, x1 + 1, z1 + 1, F, 1);
  wall(k, spec, { axis: 'x', at: z0 - 0.5, thick: 1, from: x0 + 1, to: x1 + 1, y0: F, y1: top + 1, hi: 'tile' });
  wall(k, spec, { axis: 'x', at: z1 + 0.5, thick: 1, from: x0 + 1, to: x1 + 1, y0: F, y1: top + 1, lo: 'tile' });
  wall(k, spec, { axis: 'z', at: x1 + 0.5, thick: 1, from: z0 - 1, to: z1 + 1, y0: F, y1: top + 1, lo: 'tile' });
  lid(k, x0 + 0.5, z0 - 1, x1 + 1, z1 + 1, top, [0.24, 0.24, 0.27]);

  // Two tables against the walls, a rail of hooks down the far wall, a drain and what did not go down it.
  table(k, x0 + 3, z0 + 0.3, x0 + 7.4, z0 + 1.5);
  table(k, x0 + 3.6, z1 - 1.5, x0 + 8, z1 - 0.3);
  hookRail(k, x1 - 0.9, z0 + 0.8, x1 - 0.9, z1 - 0.8, top - 0.7, top, 1.3, 0.55, 0.25);
  mark(k, 'grate', 0.6, x0 + 5, 39.5, x0 + 6, 40.5, F + 0.012);
  for (const [px, pz, r] of [[x0 + 5.6, 40.3, 1.7], [x0 + 7.6, 37.2, 0.8], [x0 + 3.4, 43.2, 0.6]] as const) stain(k, rng, px, F, pz, r, BLOOD);
  g.tint(1);
  pipe(k, [x0 + 1.4, top - 0.4, z0 + 0.3, x1 - 0.3, top - 0.4, z0 + 0.3], 0.07, 'steel', 4);
  // One surgical lamp over the drain: the walls stay red with what is on them, not with the light.
  lamp(k, x0 + 5.5, top - 0.2, 40, 0, 1.6, 'white', 44, 12);
  k.light(x0 + 1.6, top - 0.9, 40, 'red', 9, 5);
  for (const [cx, cz, seat] of [[x0 + 4.2, z0 + 0.9, 1], [x0 + 5, z1 - 0.9, -1]] as const) {
    k.push(cx, F + 1.08, cz, 0.06 * seat, -Math.PI / 2);
    wrapped(k, 1.8, rng, [0.6, 0.56, 0.5]);
    k.pop();
  }
  // Tools in a row on the north wall, and the biggest one missing from its painted outline.
  k.push(x0 + 8, F + 1.9, z0 + 0.05, 0);
  g.use('steelDark').tint(0.7).bevel(0, 0, 0, 1.1, 0.42, 0.03, 0.01);
  for (let i = 0; i < 5; i++) {
    const u = -0.86 + i * 0.34, h = 0.2 + (i % 3) * 0.05;
    g.use('rubber').tint(0.3).box(u, 0.24, 0.045, 0.02, 0.09, 0.015);
    g.use('steel').tint(1).quad(u - 0.035, 0.15 - h * 1.7, 0.045, u + 0.035, 0.15 - h * 1.5, 0.045, u + 0.03, 0.16, 0.045, u - 0.03, 0.16, 0.045);
  }
  g.use('paintRed').tint(0.7, 0.05, 0.04).box(0.86, 0.02, 0.034, 0.13, 0.32, 0.001, FACE.pz);
  k.pop();
  for (let z = z0 + 1.2; z < z1 - 0.6; z += 1.3) hook(k, x1 - 0.9, F + 2.95, z);
  drips(k, rng, x1, 40, -Math.PI / 2, 11, F, F + 2.7, 34, BLOOD);
  drips(k, rng, x0 + 6, z0, 0, 6, F, F + 2.2, 16, BLOOD);
  drips(k, rng, x0 + 6, z1, Math.PI, 6, F, F + 2.2, 16, BLOOD);
  for (let i = 0; i < 9; i++) stain(k, rng, x0 + 1.5 + rng() * 7.6, F, z0 + 1.6 + rng() * 8.6, 0.35 + rng() * 0.9, BLOOD, 1 + rng(), rng() * 3);
  g.tint(1);
}

export function authorYard(k: Kit, spec: MapSpec): void {
  rng = mulberry32(0x7742f);
  airlock(k, spec);
  yard(k, spec);
  cull(k, spec);
}
