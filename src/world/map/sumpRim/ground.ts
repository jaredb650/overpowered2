/**
 * The Rim's ground: the lane with its cuts, the land outside the wall, the perimeter wall with the convoy sally port and
 * the hound culverts, the tank roads, and the two west stacks with the works that feed them.
 */
import * as THREE from 'three';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { pipe, tank } from '../../kit/props';
import { floorStencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { CONVOY, DRAIN, GLACIS, PAD, RACK_ALCOVE, TRENCH, TRENCH_ENTRIES, WALL_H, WORKS } from './layout';
import { chimney, floodTower, ground, mass, paint, patch, rect, tiles, TONE, WORN, type Rgb } from './parts';
import { LANE, ROADS, SLURRY_TRENCH, SPAWN_ZONES, STACKS, SUMP_RIM_BOUNDS, SUMP_RIM_PLACES } from './plan';

const B = SUMP_RIM_BOUNDS;

function lane(k: Kit): void {
  // The Lip: a concrete apron. The Spoil and the line: slag. The yard: tarmac. The pad is its own slab.
  ground(k, 'concrete', TONE.apron, [rect(LANE.x0, LANE.z0, LANE.x1, 20)], 0);
  ground(k, 'dirt', TONE.slag, tiles(rect(LANE.x0, 20, LANE.x1, 66), [
    ...TRENCH, rect(GLACIS.x0, GLACIS.z0, GLACIS.x1, GLACIS.z1), DRAIN, ...TRENCH_ENTRIES, RACK_ALCOVE,
  ]), 0);
  ground(k, 'asphalt', TONE.yard, tiles(rect(LANE.x0, 66, LANE.x1, LANE.z1), [PAD]), 0);
}

/** A worn vehicle track along [x, z] points: packed dark ground and two tread lines. */
function track(k: Kit, pts: readonly (readonly [number, number])[], w: number, tone: Rgb): void {
  const g = k.geo;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
    k.along(ax, 0, az, bx, 0, bz, len => {
      paint(g.use('asphalt'), tone, 0.8).box(len / 2, 0.011, 0, len / 2 + w * 0.2, 0.004, w / 2, FACE.py);
      paint(g.use('dirt'), TONE.soot, 1.5);
      for (const s of [-1, 1]) g.box(len / 2, 0.016, s * w * 0.3, len / 2 + 0.4, 0.004, 0.42, FACE.py);
    });
  }
  g.tint(1);
}

function roads(k: Kit): void {
  const at = (r: (typeof ROADS)['tally1' | 'tally2']) => r.stops.map(s => [s.at[0], s.at[2]] as const);
  track(k, at(ROADS.tally1), 5.4, TONE.slagDark);
  // TALLY 2's stops at the drain and starts again past it: laid over the grating it would roof the hole.
  const west = at(ROADS.tally2), edge = 1.5;
  track(k, [...west.slice(0, 3), [-36, DRAIN.z1 + edge]], 5.4, TONE.slagDark);
  track(k, [[-35.7, DRAIN.z0 - edge], west[4]!], 5.4, TONE.slagDark);
  // The yard's lanes: an edge line up from the sally port, and where each Docket turns off it.
  const g = k.geo;
  for (const r of [ROADS.docketWest, ROADS.docketMid, ROADS.docketEast]) {
    const pts = r.stops.map(s => [s.at[0], s.at[2]] as const);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
      k.along(ax, 0, az, bx, 0, bz, len => {
        paint(g.use('paintYellow'), WORN, 0.7);
        for (let u = 1.5; u < len - 1.5; u += 4.2) g.box(u + 0.9, 0.012, 0, 0.9, 0.004, 0.07, FACE.py);
      });
    }
  }
  g.tint(1);
}

function outside(k: Kit): void {
  const g = k.geo;
  // West of the wall and under the works, down to below the gate lock.
  mass(k, B.x0, B.y0 + 4, LANE.z0, LANE.x0, 0, B.z1);
  paint(g.use('dirt'), TONE.slagDark).slab((B.x0 + LANE.x0) / 2, -0.5, (LANE.z0 + B.z1) / 2, (LANE.x0 - B.x0) / 2, 0.5, (B.z1 - LANE.z0) / 2, 6, FACE.py);
  // South of the wall, the trench's head included.
  mass(k, LANE.x0, SLURRY_TRENCH.floorY - 2, LANE.z1, SLURRY_TRENCH.x1, 0, B.z1);
  paint(g.use('asphalt'), TONE.yard, 0.7).slab((LANE.x0 + SLURRY_TRENCH.x1) / 2, -0.5, (LANE.z1 + B.z1) / 2, (SLURRY_TRENCH.x1 - LANE.x0) / 2, 0.5, (B.z1 - LANE.z1) / 2, 6, FACE.py);
  g.tint(1);
}

function perimeter(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const hounds = SPAWN_ZONES.spoilHoundsWest;
  const culverts = [hounds.min[2] + 4, (hounds.min[2] + hounds.max[2]) / 2, hounds.max[2] - 4];
  k.noClimb(() => {
    // West wall, lane side facing east. The culverts the Graft-Hounds come out of are cut through its foot.
    k.wall(LANE.x0 - 0.5, LANE.z1, LANE.x0 - 0.5, WORKS.z1, 0, WALL_H, {
      thick: 1, back: false, strip: { mat: 'emissiveDim', y: WALL_H - 0.7 },
      openings: culverts.map(z => ({ u0: LANE.z1 - z - 1.1, u1: LANE.z1 - z + 1.1, v0: 0, v1: 1.9 })).sort((a, b) => a.u0 - b.u0),
    });
    // South wall, with the convoy sally port.
    k.wall(SLURRY_TRENCH.x1, LANE.z1 + 0.5, LANE.x0 - 1, LANE.z1 + 0.5, 0, WALL_H, {
      thick: 1, strip: { mat: 'emissiveDim', y: WALL_H - 0.7 },
      openings: [{ u0: SLURRY_TRENCH.x1 - CONVOY.x1, u1: SLURRY_TRENCH.x1 - CONVOY.x0, v0: 0, v1: 5, frame: true }],
    });
    // The port: two side walls and the outer gate, shut.
    k.wall(CONVOY.x0 - 0.5, CONVOY.z1 + 1, CONVOY.x0 - 0.5, LANE.z1 + 1, 0, WALL_H, { thick: 1, pilasters: false });
    k.wall(CONVOY.x1 + 0.5, LANE.z1 + 1, CONVOY.x1 + 0.5, CONVOY.z1 + 1, 0, WALL_H, { thick: 1, pilasters: false });
    k.block('steelDark', CONVOY.x0, 0, CONVOY.z1, CONVOY.x1, 5.2, CONVOY.z1 + 0.5, 0.08);
  });
  // The outer gate's face: ribs, a hazard sill, a lamp line.
  for (let x = CONVOY.x0 + 1; x < CONVOY.x1; x += 1.6) g.use('steel').tint(0.5, 0.54, 0.62).bevel(x, 2.6, CONVOY.z1 - 0.06, 0.09, 2.5, 0.07, 0.03);
  g.tint(1).use('hazard').box((CONVOY.x0 + CONVOY.x1) / 2, 0.45, CONVOY.z1 - 0.02, (CONVOY.x1 - CONVOY.x0) / 2, 0.4, 0.01, FACE.nz);
  g.use('emissiveRed').box((CONVOY.x0 + CONVOY.x1) / 2, 4.9, CONVOY.z1 - 0.03, (CONVOY.x1 - CONVOY.x0) / 2 - 0.6, 0.04, 0.01, FACE.nz);
  // The inner leaves, swung back flat against the port's walls.
  for (const s of [-1, 1]) {
    const x = s < 0 ? CONVOY.x0 + 0.16 : CONVOY.x1 - 0.16;
    g.use('steelDark').bevel(x, 2.5, LANE.z1 + 3.4, 0.1, 2.4, 2.4, 0.04);
    g.use('hazard').box(x - s * 0.105, 1, LANE.z1 + 3.4, 0.005, 0.5, 2.2, s < 0 ? FACE.px : FACE.nx);
  }
  k.light((CONVOY.x0 + CONVOY.x1) / 2, 4.4, CONVOY.z1 - 2.5, 'red', 16, 12);
  floorStencil(k, 'GATE', SUMP_RIM_PLACES.convoyGate.at[0], LANE.z1 - 6, 0, 1.4, [0.7, 0.62, 0.3]);

  // Culvert mouths: a precast surround, a dark throat, a bent grille hanging off one hinge.
  for (const z of culverts) {
    const x = LANE.x0;
    paint(g.use('concrete'), TONE.conc, 0.8);
    g.bevel(x + 0.12, 2.05, z, 0.22, 0.16, 1.45, 0.05);
    g.bevel(x + 0.12, 0.95, z - 1.25, 0.22, 0.95, 0.16, 0.05);
    g.bevel(x + 0.12, 0.95, z + 1.25, 0.22, 0.95, 0.16, 0.05);
    paint(g.use('rubber'), TONE.soot, 0.35).box(x - 0.86, 0.95, z, 0.02, 0.95, 1.1, FACE.px);
    k.collide(x - 0.96, 0.95, z, 0.1, 0.95, 1.1, 'metal');
    k.push(x + 0.3, 0.1, z + 1.0, 0.5, 0, -0.9);
    g.use('steelDark').tint(1);
    for (let u = -0.8; u <= 0.81; u += 0.32) g.box(0, 0.8, u, 0.025, 0.8, 0.025, FACE.sides);
    g.box(0, 0.05, 0, 0.03, 0.03, 0.85, FACE.all);
    g.box(0, 1.55, 0, 0.03, 0.03, 0.85, FACE.all);
    k.pop();
    patch(k, 'dirt', TONE.soot, x + 0.1, z - 1.2, x + 3.4, z + 1.2, 0.013);
    spec.plan?.doors.push({ x, z, dx: 1, dz: 0, w: 2.2 });
  }
  g.tint(1);
  // Nothing leaves over the wall.
  k.containment(LANE.x0 - 1.6, 30, (LANE.z0 + B.z1) / 2, 0.5, 30, (B.z1 - LANE.z0) / 2);
  k.containment((LANE.x0 + SLURRY_TRENCH.x0) / 2, 30, B.z1 + 0.4, (SLURRY_TRENCH.x0 - LANE.x0) / 2 + 2, 30, 0.5);
}

/** What stands outside the west wall: the two stacks, the tank farm, a render shed and the pipe bridge between them. */
function westWorks(k: Kit): void {
  const g = k.geo;
  for (const s of STACKS) {
    if (s.x1 > LANE.x0) continue;
    chimney(k, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, s.y0, s.y1);
    // The stack mouths are above the light volume, so their glow on the ground is put here.
    k.light(LANE.x0 + 4, 20, (s.z0 + s.z1) / 2, 'orange', 150, 46);
    k.light((s.x0 + s.x1) / 2 + 6, 9, (s.z0 + s.z1) / 2 + 5, 'orange', 60, 26);
  }
  // Tank farm between the stacks.
  for (const [x, z, r, h] of [[-66, 28, 3.6, 9], [-74, 28, 3.6, 11], [-66, 60, 4.2, 12], [-76, 62, 3.2, 8], [-84, 44, 5, 14]] as const) {
    tank(k, x, z, 0, r, h, 'panel', { ladder: true, seg: 20 });
  }
  // Render shed: a long saw-toothed roof, lit slits under the eaves.
  const sx0 = -92, sx1 = -70, sz0 = 76, sz1 = 120, sh = 9;
  paint(g.use('panel'), TONE.sheet, 0.8);
  k.block('panel', sx0, 0, sz0, sx1, sh, sz1, 0.12);
  for (let z = sz0; z < sz1 - 0.1; z += 8.8) {
    paint(g.use('rust'), TONE.sheet, 0.6);
    g.quad(sx0, sh, z + 8.8, sx1, sh, z + 8.8, sx1, sh + 2.6, z, sx0, sh + 2.6, z);
    paint(g.use('glass'), [0.3, 0.4, 0.5]).quad(sx1, sh, z, sx0, sh, z, sx0, sh + 2.6, z, sx1, sh + 2.6, z);
    paint(g.use('panel'), TONE.sheet, 0.7);
    g.tri(sx1, sh, z, sx1, sh, z + 8.8, sx1, sh + 2.6, z);
    g.tri(sx0, sh, z + 8.8, sx0, sh, z, sx0, sh + 2.6, z);
  }
  g.tint(1).use('emissiveDim');
  for (let z = sz0 + 3; z < sz1; z += 8.8) g.box(sx1 + 0.02, sh - 1.4, z, 0.01, 0.35, 2.6, FACE.px);
  // Pipe bridge along the wall, from the shed to the winding house, dropping a leg to each stack.
  const py = WALL_H + 3.2, px = LANE.x0 - 3;
  for (let z = 24; z <= 118; z += 11.75) {
    g.use('steelDark');
    k.beam(px - 1.3, 0, z, px - 1.3, py, z, 0.14, 0.14);
    k.beam(px + 1.3, 0, z, px + 1.3, py, z, 0.14, 0.14);
    k.beam(px - 1.6, py - 0.15, z, px + 1.6, py - 0.15, z, 0.12, 0.14);
  }
  g.tint(0.62, 0.64, 0.72);
  pipe(k, [px - 0.7, py + 0.45, 120, px - 0.7, py + 0.45, WORKS.z1 - 2], 0.42, 'steel', 9, 10);
  g.tint(0.7, 0.5, 0.42);
  pipe(k, [px + 0.5, py + 0.38, 120, px + 0.5, py + 0.38, WORKS.z1 - 2], 0.34, 'rust', 9, 8);
  g.tint(0.62, 0.64, 0.72);
  for (const s of STACKS) {
    if (s.x1 > LANE.x0) continue;
    const z = (s.z0 + s.z1) / 2;
    pipe(k, [px - 0.7, py + 0.45, z + 5.6, px - 4, py + 0.45, z + 5.6, px - 4, 5, z + 1.5, s.x1 - 0.6, 5, z + 1.5], 0.42, 'steel', 9, 10);
  }
  g.tint(1);
  // Floods on the wall, looking east over the Spoil.
  for (const z of [30, 48]) floodTower(k, LANE.x0 - 1.8, 0, z, Math.PI / 2, WALL_H + 5, 'white', 70, 34, 7);
}

export function authorRimGround(k: Kit, spec: MapSpec): void {
  lane(k);
  roads(k);
  outside(k);
  perimeter(k, spec);
  westWorks(k);
  spec.lava.push(new THREE.Box3(
    new THREE.Vector3(SLURRY_TRENCH.x0, SLURRY_TRENCH.floorY - 0.5, SLURRY_TRENCH.z0),
    new THREE.Vector3(SLURRY_TRENCH.x1, SLURRY_TRENCH.surfaceY + 0.3, SLURRY_TRENCH.z1),
  ));
}
