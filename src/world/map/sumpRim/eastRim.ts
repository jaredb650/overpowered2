/**
 * The east side: the Slurry Trench with its two banks, outfalls and the weir it spills over into the pit, and the East Rim
 * above it: TIAMAT's deck, the breach he holds, the east stack and the plant along the far wall.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { loader, pipe, rubble, tank, truck } from '../../kit/props';
import type { MapSpec } from '../spec';
import { WALL_H, WEIR_Y } from './layout';
import { beacon, buttress, chimney, crater, floodTower, mass, outfall, paint, patch, quadTo, scree, TONE, WORN } from './parts';
import {
  EAST_RIM, PIT, SLURRY_TRENCH, SPAWN_ZONES, STACKS, SUMP_RIM_ANCHORS, SUMP_RIM_BOUNDS, SUMP_RIM_PLACES,
} from './plan';
import { SUMP_ANCHORS } from '../../../campaign/sump/ids';

const A = SUMP_ANCHORS.rim;
const B = SUMP_RIM_BOUNDS;
const T = SLURRY_TRENCH;
const WEST = -Math.PI / 2;

// ------------------------------------------------------------------------------------------------
// The trench
// ------------------------------------------------------------------------------------------------

function banks(k: Kit): void {
  const g = k.geo;
  mass(k, T.x0, T.floorY - 2, T.z0, T.x1, T.floorY, T.z1);
  mass(k, T.x0 - 1.4, T.floorY - 2, T.z0, T.x0, -2.3, T.z1);

  // West bank: precast lagging from the slurry up to a kerb at the lane's edge. The kerb is real, and keeps the
  // squad's feet a pace back from the drop.
  k.wall(T.x0 - 0.3, T.z1, T.x0 - 0.3, T.z0, T.floorY, 0, { thick: 0.6, collide: false, bay: 8, lift: 3, pilasters: false, plinth: false });
  // Keep the kerb flush to the bank. A metre-wide collider here extended
  // into the ramp boom even though there was no visible obstruction.
  k.collide(T.x0 - 0.16, 0.19, (T.z0 + T.z1) / 2, 0.22, 0.19, (T.z1 - T.z0) / 2);
  for (let z = T.z0 + 2; z < T.z1; z += 4) {
    g.use('concreteDark').tint(0.54).bevel(T.x0 - 0.16, 0.19, z, 0.22, 0.19, 1.99, 0.045);
    g.use('hazard').tint(0.82).box(T.x0 - 0.16, 0.385, z, 0.14, 0.004, 1.9, FACE.py);
  }
  g.tint(1);
  k.along(T.x0, 0, T.z1, T.x0, 0, T.z0, len => {
    for (let u = 8; u < len; u += 16) buttress(k, u, T.floorY, -0.5, 1.4, 1.1, 0.25, TONE.concDark);
  });

  // East bank: the revetment. Fifteen metres of lagging between battered piers, two steel walers with their tie-back
  // heads, lamps on brackets under the deck edge.
  k.noClimb(() => {
    k.wall(T.x1 + 0.3, T.z0, T.x1 + 0.3, T.z1, T.floorY, EAST_RIM.y, { thick: 0.6, collide: false, bay: 8, lift: 3.75, pilasters: false, plinth: false, trim: 'concreteDark' });
    k.along(T.x1, 0, T.z0, T.x1, 0, T.z1, len => {
      for (let u = 8; u < len; u += 16) {
        buttress(k, u, T.floorY, EAST_RIM.y - 0.7, 2.4, 2.7, 0.55, TONE.conc);
        k.collide(u, (T.floorY + EAST_RIM.y) / 2, 0.8, 1.2, (EAST_RIM.y - T.floorY) / 2 - 0.35, 0.8);
        g.use('hazard').tint(1).box(u, EAST_RIM.y - 1.5, 0.83, 1.0, 0.3, 0.01, FACE.pz);
      }
      for (const y of [-1.4, 2.9]) {
        for (let u = 0; u < len; u += 16) {
          const a = u === 0 ? 0 : u - 8 + 1.25, b = Math.min(len, u + 8 - 1.25);
          g.use('steelDark').tint(1).box((a + b) / 2, y, 0.16, (b - a) / 2, 0.2, 0.14, FACE.pz | FACE.py | FACE.ny);
          g.use('steel').tint(0.6, 0.64, 0.72);
          for (let t = a + 1.2; t < b - 0.5; t += 3.2) g.cyl(t, y, 0.28, t, y, 0.42, 0.16, 0.11, 7, false, true);
        }
      }
      // Weep stains under the upper waler.
      for (let u = 3; u < len; u += 5.5) {
        const w = 0.25 + k.rng() * 0.5, d = 1.5 + k.rng() * 3.5;
        paint(g.use('rust'), [0.42, 0.34, 0.28], 0.7 + k.rng() * 0.3);
        quadTo(g, [u - w, 2.7, 0.15], [u + w, 2.7, 0.15], [u + w * 0.4, 2.7 - d, 0.15], [u - w * 0.4, 2.7 - d, 0.15], 0, 0, 1);
      }
      g.tint(1);
    });
  });
  // Bracket lamps: they light the trench and the east of the lane, and the cliff from underneath.
  for (let z = T.z0 + 6; z < T.z1; z += 24) {
    g.use('steelDark').tint(1);
    k.beam(T.x1 - 0.1, EAST_RIM.y - 0.5, z, T.x1 - 2.2, EAST_RIM.y - 0.9, z, 0.07, 0.1);
    k.beam(T.x1 - 0.1, EAST_RIM.y - 2.6, z, T.x1 - 2.1, EAST_RIM.y - 1.0, z, 0.05, 0.05);
    g.bevel(T.x1 - 2.3, EAST_RIM.y - 1.05, z, 0.26, 0.16, 0.8, 0.04);
    g.use('emissiveWhite').box(T.x1 - 2.36, EAST_RIM.y - 1.22, z, 0.2, 0.01, 0.7, FACE.ny);
    k.light(T.x1 - 7, EAST_RIM.y - 2.2, z, 'white', 72, 36);
  }

  // The head of the trench: the south wall it comes out of.
  k.wall(T.x1, T.z1 + 0.3, T.x0, T.z1 + 0.3, T.floorY, 0, { thick: 0.6, collide: false, bay: 6, lift: 3, pilasters: false, plinth: false, cap: false });
  for (const x of [T.x0 + 4.5, T.x0 + 9, T.x0 + 13.5]) outfall(k, x, -2.2, T.z1, 0, -1, 1.15, T.surfaceY);
  // Outfalls down the east bank, and two dead ones on the west.
  for (let z = T.z0 + 16; z < T.z1 - 8; z += 32) outfall(k, T.x1, -1.7, z, -1, 0, 1.0, T.surfaceY);
  outfall(k, T.x0, -2.9, 31, 1, 0, 0.55, T.surfaceY, false);
  outfall(k, T.x0, -2.9, 87, 1, 0, 0.55, T.surfaceY);
}

function slurry(k: Kit): void {
  const g = k.geo;
  const cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2, hx = T.width / 2, y = T.surfaceY;
  // The surface. Nothing stands on it: what goes in is gone.
  paint(g.use('asphalt'), TONE.slurry).slab(cx, y - 0.05, cz, hx, 0.05, (T.z1 - T.z0) / 2, 4.5, FACE.py);
  // Rafts of scum, drifting north toward the weir, thicker along the banks: each a few overlapping skins.
  for (let i = 0; i < 46; i++) {
    const z = T.z0 + 3 + k.rng() * (T.z1 - T.z0 - 6);
    const x = T.x0 + (k.rng() < 0.5 ? k.rand(0.8, 3.2) : k.rand(3.2, T.width - 1)), r = k.rand(0.5, 1.7);
    for (let j = 0; j < 3; j++) {
      const ox = x + k.rand(-r, r) * 0.7, oz = z + k.rand(-r, r) * 1.1, rr = r * k.rand(0.45, 1), e = 0.006 + j * 0.006 + (i % 4) * 0.001;
      paint(g.use('paintWhite'), TONE.froth, k.rand(0.42, 0.72) + j * 0.12).cyl(ox, y + e, oz, ox, y + e + 0.012, oz, rr, rr * 0.82, 9, false, true);
    }
  }
  // Where it boils: low domes breaking the skin.
  for (let i = 0; i < 26; i++) {
    const x = T.x0 + k.rand(1.5, T.width - 1.5), z = T.z0 + k.rand(4, T.z1 - T.z0 - 4), r = k.rand(0.22, 0.6);
    paint(g.use('asphalt'), TONE.slurry, 1.2).cyl(x, y, z, x, y + r * 0.42, z, r, r * 0.3, 8, false, true);
  }
  // Things it has not finished with.
  g.use('rust').tint(0.5, 0.46, 0.44);
  k.ibeam(T.x0 + 3, y - 0.6, 62, T.x0 + 7.4, y + 1.5, 64.5, 0.4, 0.3, 'rust');
  for (const [x, z, tilt] of [[T.x0 + 12, 22, 0.5], [T.x0 + 5, 104, -0.7], [T.x0 + 14.5, 78, 0.9], [T.x0 + 8, 44, 0.2]] as const) {
    k.push(x, y + 0.12, z, k.rand(0, 3), tilt, 0.3);
    g.use('rust').tint(0.52, 0.44, 0.4).cyl(0, -0.45, 0, 0, 0.45, 0, 0.3, 0.3, 10, true, true);
    k.pop();
  }
  g.tint(1);

  // The weir at the pit end, and the fall: a sheet that leaves the lip, steepens and drops to the pit floor.
  paint(g, TONE.concDark, 0.8);
  k.block('concreteDark', T.x0, T.floorY, T.z0, T.x1, WEIR_Y, T.z0 + 1.3, 0.1);
  const sheet: readonly (readonly [number, number])[] = [[T.z0 + 1.3, y], [T.z0 + 0.2, y - 0.05], [T.z0 - 0.5, y - 0.5], [T.z0 - 1.0, y - 2.2], [T.z0 - 1.5, y - 7], [T.z0 - 1.9, PIT.floorY + 0.05]];
  for (let i = 0; i + 1 < sheet.length; i++) {
    const [za, ya] = sheet[i]!, [zb, yb] = sheet[i + 1]!;
    const parts = 6, w = (T.width - 1.6) / parts;
    for (let j = 0; j < parts; j++) {
      const xa = T.x0 + 0.8 + j * w, xb = xa + w;
      paint(g.use('asphalt'), TONE.slurry, 0.9 + ((i + j) % 3) * 0.12);
      quadTo(g, [xa, ya, za], [xb, ya, za], [xb, yb, zb], [xa, yb, zb], 0, 0.3, -1);
    }
  }
  // Froth where it breaks over, and where it lands.
  for (let x = T.x0 + 1.4; x < T.x1 - 1; x += 1.7) {
    paint(g.use('paintWhite'), TONE.froth, k.rand(0.7, 1)).bevel(x + k.rand(-0.3, 0.3), y - 0.02, T.z0 + 0.3, k.rand(0.4, 0.8), 0.07, k.rand(0.25, 0.5), 0.06);
    const h = k.rand(2.5, 7);
    paint(g, TONE.froth, 0.6);
    quadTo(g, [x - 0.12, y - 0.6, T.z0 - 0.62], [x + 0.12, y - 0.6, T.z0 - 0.62], [x + 0.05, y - 0.6 - h, T.z0 - 1.45], [x - 0.05, y - 0.6 - h, T.z0 - 1.45], 0, 0.3, -1);
  }
  const fz = T.z0 - 2.4;
  paint(g.use('asphalt'), TONE.slurry, 1.1).cyl(cx, PIT.floorY + 0.02, fz - 6, cx, PIT.floorY + 0.06, fz - 6, 8.6, 8.1, 20, false, true);
  paint(g.use('paintWhite'), TONE.froth, 0.8).cyl(cx, PIT.floorY + 0.06, fz, cx, PIT.floorY + 0.16, fz, 7.5, 5, 16, false, true);
  paint(g, TONE.froth, 1).cyl(cx, PIT.floorY + 0.16, fz + 0.4, cx, PIT.floorY + 0.5, fz + 0.4, 4.2, 1.6, 12, false, true);
  g.tint(1);
}

// ------------------------------------------------------------------------------------------------
// The East Rim
// ------------------------------------------------------------------------------------------------

function deck(k: Kit, spec: MapSpec): void {
  const g = k.geo, y = EAST_RIM.y;
  // One mass from the trench to the edge of the map, from the pit floor to the deck.
  k.noClimb(() => mass(k, EAST_RIM.x0, B.y0 + 2, B.z0, B.x1, y, B.z1));
  paint(g.use('concrete'), TONE.concDark).slab((EAST_RIM.x0 + EAST_RIM.x1) / 2, y - 0.5, (EAST_RIM.z0 + EAST_RIM.z1) / 2, (EAST_RIM.x1 - EAST_RIM.x0) / 2, 0.5, (EAST_RIM.z1 - EAST_RIM.z0) / 2, 5, FACE.py);
  paint(g.use('concreteDark'), TONE.concDark, 0.7);
  g.slab((EAST_RIM.x1 + B.x1) / 2, y - 0.5, (B.z0 + B.z1) / 2, (B.x1 - EAST_RIM.x1) / 2, 0.5, (B.z1 - B.z0) / 2, 8, FACE.py);
  g.slab((EAST_RIM.x0 + EAST_RIM.x1) / 2, y - 0.5, (B.z0 + EAST_RIM.z0) / 2, (EAST_RIM.x1 - EAST_RIM.x0) / 2, 0.5, (EAST_RIM.z0 - B.z0) / 2, 8, FACE.py);
  g.slab((EAST_RIM.x0 + EAST_RIM.x1) / 2, y - 0.5, (EAST_RIM.z1 + B.z1) / 2, (EAST_RIM.x1 - EAST_RIM.x0) / 2, 0.5, (B.z1 - EAST_RIM.z1) / 2, 8, FACE.py);
  g.tint(1);
  // The step up from the North Rim, outside the wall.
  k.wall(EAST_RIM.x0 - 0.3, B.z0, EAST_RIM.x0 - 0.3, EAST_RIM.z0, 0, y, { thick: 0.6, collide: false, pilasters: false });

  // Slab joints and the haul lane painted down the deck.
  paint(g.use('concreteDark'), TONE.soot, 2.2);
  for (let z = EAST_RIM.z0 + 12; z < EAST_RIM.z1; z += 12) g.box((EAST_RIM.x0 + EAST_RIM.x1) / 2, y + 0.008, z, (EAST_RIM.x1 - EAST_RIM.x0) / 2, 0.003, 0.05, FACE.py);
  for (const x of [52.5, 65, 77.5]) g.box(x, y + 0.008, (EAST_RIM.z0 + EAST_RIM.z1) / 2, 0.05, 0.003, (EAST_RIM.z1 - EAST_RIM.z0) / 2, FACE.py);
  paint(g.use('paintYellow'), WORN, 0.7);
  for (let z = EAST_RIM.z0 + 6; z < EAST_RIM.z1 - 6; z += 7) g.box(46, y + 0.011, z + 1.6, 0.09, 0.003, 1.6, FACE.py);
  g.tint(1);

  // The wall round his ground. The east wall is breached where the south-east surge comes through.
  const surge = SPAWN_ZONES.eastSurge1, b0 = surge.min[2] + 4, b1 = surge.max[2] - 4, top = y + WALL_H;
  k.wall(EAST_RIM.x1 + 0.5, EAST_RIM.z0, EAST_RIM.x1 + 0.5, EAST_RIM.z1, y, top, {
    thick: 1, strip: { mat: 'emissiveDim', y: top - 0.7 }, openings: [{ u0: b0 - EAST_RIM.z0, u1: b1 - EAST_RIM.z0, v0: y, v1: top }],
  });
  k.wall(EAST_RIM.x0, EAST_RIM.z0 - 0.5, EAST_RIM.x1 + 1, EAST_RIM.z0 - 0.5, y, top, { thick: 1 });
  k.wall(EAST_RIM.x1 + 1, EAST_RIM.z1 + 0.5, EAST_RIM.x0, EAST_RIM.z1 + 0.5, y, top, { thick: 1 });

  // The breach: the wall's ends torn down in steps, rebar, the slabs it was made of thrown inward, fire beyond.
  const bx = EAST_RIM.x1 + 0.5;
  for (const [z, s] of [[b0, 1], [b1, -1]] as const) {
    for (let i = 0; i < 3; i++) {
      const h = WALL_H * (0.72 - i * 0.24), zz = z + s * (0.7 + i * 1.35);
      paint(g, TONE.concDark, 0.8 + k.rng() * 0.2);
      k.block('concrete', bx - 0.5, y, Math.min(zz - 0.65, zz + 0.65), bx + 0.5, y + h, Math.max(zz - 0.65, zz + 0.65), 0.09);
    }
    g.tint(1);
    k.push(bx, y + WALL_H * 0.5, z, s > 0 ? 0 : Math.PI);
    for (let i = 0; i < 6; i++) g.use('rust').tube([k.rand(-0.4, 0.4), k.rand(-2, 2), 0, k.rand(-0.5, 0.5), k.rand(-2, 2) - 0.3, k.rand(0.8, 1.9)], 0.028, 4);
    k.pop();
  }
  rubble(k, bx - 3, y, (b0 + b1) / 2, 5.5, 34, 'concrete');
  rubble(k, bx - 7, y, (b0 + b1) / 2 + 2, 3.2, 14, 'concreteDark');
  for (const [dx, dz, yaw, roll] of [[-4.5, -2.5, 0.4, 0.5], [-6.2, 3, 1.3, -0.3], [-2.4, 1.2, 2.2, 0.8]] as const) {
    k.push(bx + dx, y + 0.5, (b0 + b1) / 2 + dz, yaw, 0.1, roll);
    paint(g.use('concrete'), TONE.conc, 0.7).bevel(0, 0, 0, 1.9, 0.24, 1.3, 0.07);
    k.pop();
    k.collide(bx + dx, y + 0.35, (b0 + b1) / 2 + dz, 1.5, 0.35, 1.2);
  }
  g.tint(1);
  patch(k, 'concreteDark', TONE.soot, bx - 11, b0 - 2, bx, b1 + 2, y + 0.012);
  g.use('emissiveOrange').box(B.x1 - 0.3, y + 1.2, (b0 + b1) / 2, 0.05, 1.2, (b1 - b0) / 2 + 3, FACE.nx);
  k.light(bx + 1.5, y + 3.5, (b0 + b1) / 2, 'orange', 110, 30);
  spec.plan?.doors.push({ x: bx, z: (b0 + b1) / 2, dx: -1, dz: 0, w: b1 - b0 });

  // Where he holds, and where each surge meets him: the deck is burnt and broken there already.
  for (const id of [A.tiamatEastAnchor, A.tiamatEastSurge1, A.tiamatEastSurge2]) {
    const [ax, , az] = SUMP_RIM_ANCHORS[id].at;
    for (let i = 0; i < 4; i++) crater(k, ax + k.rand(-9, 9), az + k.rand(-9, 9), k.rand(1.4, 3), y);
    scree(k, ax + k.rand(-6, 6), y, az + k.rand(-6, 6), 4, 12, TONE.concDark);
  }
  // The wreck's standing: scorched, with the skid it will leave when he throws it.
  const wreck = SUMP_RIM_PLACES.tiamatWreck.at;
  patch(k, 'concreteDark', TONE.soot, wreck[0] - 4, wreck[2] - 3.2, wreck[0] + 4, wreck[2] + 3.2, y + 0.013);
  crater(k, wreck[0] + 1, wreck[2] - 0.5, 2.4, y);
}

/** A collapsed ventilation raise beside the north-east surge: a kerbed shaft, its cover torn off and hanging. */
function ventRaise(k: Kit, x: number, z: number): void {
  const g = k.geo, y = EAST_RIM.y, r = 2.6;
  paint(g.use('concrete'), TONE.conc, 0.8);
  for (const [dx, dz, hx, hz] of [[0, -r, r + 0.4, 0.4], [0, r, r + 0.4, 0.4], [-r, 0, 0.4, r - 0.4], [r, 0, 0.4, r - 0.4]] as const) {
    g.bevel(x + dx, y + 0.45, z + dz, hx, 0.45, hz, 0.1);
    k.collide(x + dx, y + 0.45, z + dz, hx, 0.45, hz);
  }
  paint(g.use('rubber'), TONE.soot, 0.3).box(x, y + 0.06, z, r - 0.4, 0.02, r - 0.4, FACE.py);
  g.use('emissiveDim').tint(1).box(x, y + 0.085, z, 0.05, 0.004, r - 0.8, FACE.py);
  k.collide(x, y + 0.3, z, r - 0.4, 0.3, r - 0.4, 'grate', false);
  k.push(x - r - 0.6, y + 0.7, z + 0.5, 0.3, 0, 0.75);
  g.use('grate').slab(0, 0, 0, 2.1, 0.04, 2.1, 1.4, FACE.py | FACE.ny);
  g.use('steelDark').bevel(0, 0, 2.1, 2.2, 0.07, 0.07, 0.02);
  g.bevel(0, 0, -2.1, 2.2, 0.07, 0.07, 0.02);
  k.pop();
  g.use('hazard').box(x, y + 0.5, z - r - 0.405, r, 0.3, 0.005, FACE.nz);
  beacon(k, x + r, y + 0.9, z + r, 'emissiveRed', 0.2);
  beacon(k, x - r, y + 0.9, z - r, 'emissiveRed', 0.2);
  scree(k, x - 4, y, z - 1, 2.6, 10, TONE.concDark);
}

function plant(k: Kit): void {
  const g = k.geo, y = EAST_RIM.y;
  for (const s of STACKS) {
    if (s.x0 < EAST_RIM.x0) continue;
    chimney(k, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, s.y0, s.y1);
    k.light((s.x0 + s.x1) / 2 - 8, 21, (s.z0 + s.z1) / 2 + 4, 'orange', 150, 46);
  }
  const surge2 = SPAWN_ZONES.eastSurge2;
  ventRaise(k, surge2.max[0] + 4, (surge2.min[2] + surge2.max[2]) / 2);

  // Tallow tanks along the east wall, clear of his leash and of both surges, and the pipe bridge that ties them.
  for (const [z, r, h] of [[-58, 3.4, 11], [-4, 3, 9], [6, 3.6, 12], [108, 3.6, 11], [118, 3, 8]] as const) tank(k, EAST_RIM.x1 - 5, z, y, r, h, 'panel', { ladder: true, seg: 20 });
  const py = y + WALL_H + 2.4, px = EAST_RIM.x1 - 0.7;
  g.tint(0.62, 0.64, 0.72);
  pipe(k, [px, py, EAST_RIM.z0 + 2, px, py, 62], 0.4, 'steel', 9, 10);
  pipe(k, [px, py, 104, px, py, EAST_RIM.z1 - 2], 0.4, 'steel', 9, 10);
  g.tint(1).use('steelDark');
  for (let z = EAST_RIM.z0 + 6; z < EAST_RIM.z1; z += 12) {
    if (z > 64 && z < 102) continue;
    k.beam(px - 0.7, y, z, px - 0.7, py - 0.4, z, 0.1, 0.1);
    k.beam(px - 0.9, py - 0.45, z, px + 0.8, py - 0.45, z, 0.1, 0.1);
  }
  // Dead plant: a loader and a hauler pushed to the edges.
  g.tint(0.5, 0.48, 0.46);
  loader(k, 56, y, 112, 0.5);
  truck(k, 79, y, -64, 1.2, 0.04);
  g.tint(1);
  // Floods on the east wall, looking west across the deck: he is lit from behind as the lane sees him.
  for (const z of [-48, 14, 58, 104]) floodTower(k, EAST_RIM.x1 - 1.6, y, z, WEST, 14, 'white', 120, 46, 13);
  // Flare beacons on the wall top, and far ones out past it.
  for (let z = EAST_RIM.z0 + 10; z < EAST_RIM.z1; z += 20) beacon(k, EAST_RIM.x1 + 0.5, y + WALL_H + 0.4, z, 'emissiveRed', 0.24);
}

export function authorRimEast(k: Kit, spec: MapSpec): void {
  banks(k);
  slurry(k);
  deck(k, spec);
  plant(k);
}
