/**
 * The vertical end of the mission: the Stack, the War Room at the top of it and the Comms Roof over everything. The Stack is one well
 * with galleries round it at each level, so men on three floors can all see each other and the player. Two stairs climb it in opposite
 * directions, which is the loop, and the north-east shaft is the way up for those who have learned to kick.
 */
import { DOORS } from '../../../campaign/missions/outpost.places';
import { FACE } from '../../kit/geo';
import { banner, coffee, drain, firePoint, notices, papers } from './fittings';
import { cable, machine, pipe, vent } from '../../kit/props';
import {
  carveAll, COMMS, LEVEL, rect, type Rect, ROOF, ROOF_PLANT, ROOF_STAIR, type Rgb, SKIN, SKY, STACK, STACK_ROOM, WAR, WAR_CEIL, WAR_ROOM,
} from './plan';
import type { Site } from './site';

const { x0: SX0, x1: SX1, north: SN, south: SS, well, shaft, stairW } = STACK;
const ALARM: Rgb = [0.95, 0.16, 0.12];

/** Slits look into the Stack from the rooms around it, so the player keeps catching sight of the thing they are circling. */
function shell(s: Site): void {
  const slit = (at: number) => ({ at, w: 3, y0: 1.5, y1: 1.9 });
  s.wall({ x0: SX0 - 2, z0: SN - 2, x1: SX0, z1: SS + 2, y1: ROOF, openings: [slit(-32), slit(-56)] });
  s.wall({ x0: SX1, z0: SN - 2, x1: SX1 + 2, z1: SS + 2, y1: ROOF, openings: [{ at: -30, w: 3, y1: 3 }, { at: -36, w: 3, y1: 3 }, slit(-56)] });
  s.wall({ x0: SX0, z0: SS, x1: SX1, z1: SS + 2, y1: ROOF });
  s.wall({ x0: SX0, z0: SN - 2, x1: SX1, z1: SN, y1: WAR.floor });
}

/** Where each level's floor is cut for the flight rising through it. */
const SLOTS: Readonly<Record<number, readonly Rect[]>> = {
  [LEVEL.upper]: [rect(SX0, -46, SX0 + stairW, -36), rect(SX1 - stairW, -56, SX1, -46)],
  [LEVEL.command]: [rect(SX0, -58, SX0 + stairW, -48), rect(SX1 - stairW, -44, SX1, -34)],
};

/** A grated floor round the well at `y`. Nothing under it blocks the light, so each level is lit by the one below as well. */
function gallery(s: Site, y: number): void {
  const k = s.k, g = k.geo;
  const holes = [well, shaft, ...SLOTS[y]!];
  const floor = carveAll(rect(SX0, SN, SX1, SS), holes);
  for (const r of floor) {
    g.use('grate').slab((r.x0 + r.x1) / 2, y - 0.04, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, 0.04, (r.z1 - r.z0) / 2, 3, FACE.py | FACE.ny);
    s.solid(r.x0, y - 0.3, r.z0, r.x1, y, r.z1, 'grate', false);
    s.plan.decks.push({ ...r });
  }
  g.use('steelDark');
  for (const z of [well.z0 - 0.1, well.z1 + 0.1]) g.bevel(0, y - 0.16, z, (well.x1 - well.x0) / 2 + 0.1, 0.14, 0.1, 0.02);
  for (const x of [well.x0 - 0.1, well.x1 + 0.1]) g.bevel(x, y - 0.16, (well.z0 + well.z1) / 2, 0.1, 0.14, (well.z1 - well.z0) / 2, 0.02);
  k.rail([well.x0, y, well.z0, well.x1, y, well.z0, well.x1, y, well.z1, well.x0, y, well.z1, well.x0, y, well.z0]);
}

function floors(s: Site): void {
  const g = s.k.geo;
  // Ground level is solid to the bottom of the well, so the men at the base have nowhere to go but the two stairs.
  for (const r of carveAll(rect(SX0, SN, SX1, SS), [well])) {
    s.solid(r.x0, LEVEL.gallery - 1, r.z0, r.x1, 0, r.z1);
    s.paintFloor('concreteDark', r, 0, STACK_ROOM.floorTint);
  }
  s.solid(well.x0, LEVEL.gallery - 1, well.z0, well.x1, LEVEL.gallery, well.z1);
  s.paintFloor('concreteDark', well, LEVEL.gallery, [0.6, 0.6, 0.64]);
  g.use('concrete').tint(0.48, 0.5, 0.54);
  const d = -LEVEL.gallery / 2;
  g.box(0, -d, well.z0 + 0.002, (well.x1 - well.x0) / 2, d, 0.001, FACE.pz);
  g.box(0, -d, well.z1 - 0.002, (well.x1 - well.x0) / 2, d, 0.001, FACE.nz);
  g.box(well.x0 + 0.002, -d, (well.z0 + well.z1) / 2, 0.001, d, (well.z1 - well.z0) / 2, FACE.px);
  g.box(well.x1 - 0.002, -d, (well.z0 + well.z1) / 2, 0.001, d, (well.z1 - well.z0) / 2, FACE.nx);
  g.tint(1);
  s.stairs(0, -44, LEVEL.gallery, 0, -34, 0, 3, 'concrete', true);
  s.stairs(0, -48, LEVEL.gallery, 0, -58, 0, 3, 'concrete', true);
  s.k.rail([well.x0, 0, well.z0, -1.5, 0, well.z0]);
  s.k.rail([1.5, 0, well.z0, well.x1, 0, well.z0, well.x1, 0, well.z1, 1.5, 0, well.z1]);
  s.k.rail([-1.5, 0, well.z1, well.x0, 0, well.z1, well.x0, 0, well.z0]);
  gallery(s, LEVEL.upper);
  gallery(s, LEVEL.command);
  const west = SX0 + stairW / 2, east = SX1 - stairW / 2;
  s.k.stairs(west, -36, 0, west, -46, LEVEL.upper, stairW);
  s.k.stairs(west, -48, LEVEL.upper, west, -58, LEVEL.command, stairW);
  s.k.stairs(east, -56, 0, east, -46, LEVEL.upper, stairW);
  s.k.stairs(east, -44, LEVEL.upper, east, -34, LEVEL.command, stairW);
}

/** Two pairs of walls, 5 m apart, with nothing else on them. A kick from one reaches the next all the way to the top landing. */
function kickShaft(s: Site): void {
  const { x0, z1 } = shaft;
  const k = s.k;
  // Open at the foot on the south side, so the way in is a doorway off the ground floor.
  s.wall({ x0: x0 - 0.4, z0: SN, x1: x0, z1: z1 + 0.4, y1: LEVEL.command });
  s.wall({ x0, z0: z1, x1: SX1, z1: z1 + 0.4, y1: LEVEL.command, openings: [{ at: (x0 + SX1) / 2, w: 3, y1: 3 }] });
  for (const y of [2, 4.5, 7]) k.geo.use('emissiveCyan').box(x0 + 0.03, y, (SN + z1) / 2, 0.012, 0.03, 2, FACE.px);
  k.light((x0 + SX1) / 2, 5, (SN + z1) / 2, 'cyan', 30, 11);
  s.words('EYES UP', (x0 + SX1) / 2, 3.4, z1 + 0.41, 0.5, 1, [0.14, 0.82, 0.9]);
}

function dress(s: Site): void {
  const k = s.k, g = k.geo;
  // A riser up the middle of the well's north end, for scale. It touches nothing a body can reach.
  pipe(k, [SX0 + 0.5, -4.6, SN + 0.5, SX0 + 0.5, 13, SN + 0.5], 0.3, 'steelDark', 6, 8);
  pipe(k, [SX1 - 6, -4.6, SS - 0.6, SX1 - 6, 13, SS - 0.6], 0.22, 'steel', 6, 8);
  for (const y of [1.6, 6.6]) s.k.geo.use('emissiveRed').box(SX0 + 0.02, y + 0.4, -38, 0.012, 0.04, 6, FACE.px);
  s.words('STACK', 0, 3.2, SS - SKIN, 1.6, -1, ALARM);
  s.words('WAR ROOM', 0, 7.6, SN + SKIN, 1.5, 1, ALARM);
  const gold: Rgb = [1, 0.64, 0.14];
  s.floorWords('ARROW', 0, 0, -31, Math.PI / 2, 2, gold);
  for (const side of [-1, 1]) {
    const x = side * (SX1 - stairW / 2), yaw = side < 0 ? 0 : Math.PI;
    for (const [y, z] of [[0, -46 - side * 10], [5, -46 + side * 2]] as const) {
      s.floorWords('CHEVRON', x, y, z - side, yaw, 1.25, gold);
      k.beam(side * 9.88, y + 0.55, z, side * 9.88, y + 5.55, z + side * 10, 0.042, 0.036, 'emissiveOrange');
    }
    s.floorWords('CHEVRON', side * 5.6, 10, -54, 0, 1.5, gold);
  }
  s.floorWords('ARROW', -3, 10, -75.5, Math.PI / 2, 1.6, gold);
  s.floorWords('CHEVRON', -13.7, 10, -76.2, Math.PI, 1.2, gold);
  // White at the bottom, red at the top: the climb is toward him.
  s.fill(0, -2.2, -46, 46, 13, 'orange');
  s.fill(-7, 3.4, -32, 40, 13, 'white');
  s.fill(7, 3.4, -46, 36, 12, 'white');
  s.fill(-7, 3.4, -56, 36, 12, 'white');
  s.fill(7, 8.2, -38, 40, 13, 'orange');
  s.fill(-7, 8.2, -50, 40, 13, 'orange');
  s.fill(0, 12, -36, 44, 14, 'red');
  s.fill(0, 12, -56, 54, 15, 'red');
  for (const [x, z] of [[-9.9, -34], [9.9, -40], [-9.9, -56]] as const) {
    s.lamp(x, 3.4, z, x > 0 ? -Math.PI / 2 : Math.PI / 2, 'white', 0);
    s.lamp(x, 8.4, z, x > 0 ? -Math.PI / 2 : Math.PI / 2, 'orange', 0);
    s.lamp(x, 12.6, z, x > 0 ? -Math.PI / 2 : Math.PI / 2, 'red', 0);
  }
  g.use('emissiveRed').box(0, 12.9, SS - SKIN, 8, 0.04, 0.01, FACE.nz);
  s.spec.pickup(-6.5, LEVEL.upper + 0.3, -54);
  s.spec.pickup(7, 0.3, -37);
}

/** He sits behind this. Solid but for the middle pane, which the mission takes out when the fight starts. */
function glass(s: Site): void {
  const k = s.k, g = k.geo;
  const pane = DOORS.warGlass!;
  const z = pane.at[2], half = pane.width / 2, top = pane.at[1] + pane.height;
  const y0 = WAR.floor;
  for (const [a, b] of [[SX0, -half], [half, SX1]] as const) {
    s.solid(a, y0, z - 0.1, b, WAR_CEIL, z + 0.1, 'glass');
    g.use('glass').slab((a + b) / 2, (y0 + WAR_CEIL) / 2, z, (b - a) / 2, (WAR_CEIL - y0) / 2, 0.04, 3, FACE.pz | FACE.nz);
    for (let x = a; x <= b + 0.01; x += (b - a) / 2) g.use('steelDark').bevel(x, (y0 + WAR_CEIL) / 2, z, 0.07, (WAR_CEIL - y0) / 2, 0.11, 0.02);
  }
  g.use('steelDark').bevel(0, y0 + 0.05, z, SX1, 0.06, 0.12, 0.02);
  s.solid(-half, top, z - 0.15, half, WAR_CEIL, z + 0.15, 'metal');
  g.use('steelDark').bevel(0, (top + WAR_CEIL) / 2, z, half, (WAR_CEIL - top) / 2, 0.14, 0.02);
  for (const x of [-half, half]) g.use('steelDark').bevel(x, (y0 + top) / 2, z, 0.09, (top - y0) / 2, 0.14, 0.02);
  // The two bays beyond the Stack's width are wall, and the room's corners close on them.
  s.wall({ x0: WAR.x0 - 2, z0: z - 1, x1: SX0, z1: z + 1, y0, y1: WAR_CEIL });
  s.wall({ x0: SX1, z0: z - 1, x1: WAR.x1, z1: z + 1, y0, y1: WAR_CEIL });
}

function warRoom(s: Site): void {
  const r = WAR_ROOM, k = s.k, g = k.geo;
  s.plan.fills.push({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, rgb: r.paint, label: '' });
  s.paintFloor('concreteDark', rect(WAR.bayEdge, r.z0, r.x1, r.z1), r.y, r.floorTint);
  s.paintFloor('concrete', rect(r.x0, r.z0, WAR.bayEdge, r.z1), r.y, [0.6, 0.6, 0.64]);
  glass(s);
  s.mass('concreteDark', WAR.x0 - 2, r.y, r.z0 - 2, WAR.x0, WAR_CEIL, r.z1, 0.62, 3);
  // The partition that hides the stairs to the roof. He opens it himself when he runs.
  const door = DOORS.warRoomStairs!;
  s.wall({ x0: WAR.bayEdge - 0.4, z0: r.z0, x1: WAR.bayEdge, z1: r.z1, y0: r.y, y1: WAR_CEIL, openings: [{ at: door.at[2], w: door.width, y1: r.y + door.height, scripted: true }], tone: 0.8 });
  // Consoles flush with the north wall, and two plotting tables either side of where he stands.
  for (const x of [-6, 2, 10]) {
    g.use('steelDark').bevel(x, r.y + 0.6, -77.5, 2.8, 0.6, 0.44, 0.04);
    g.use('emissiveRed').box(x, r.y + 1.24, -77.4, 2.5, 0.02, 0.2, FACE.py);
    for (const dx of [-1.8, 0, 1.8]) {
      g.use('steelDark').box(x + dx, 11.52, -77.72, 0.74, 0.31, 0.07);
      s.monitor(x + dx, 11.52, -77.64, 0.68, 0.26);
      for (let i = 0; i < 3; i++) g.use(i ? 'emissiveDim' : 'emissiveOrange').box(x + dx - 0.6 + i * 0.11, 11.24, -77.13, 0.04, 0.014, 0.025);
    }
    s.solid(x - 2.8, r.y, -78, x + 2.8, r.y + 1.2, -77.06, 'metal');
  }
  for (const x of [-7, 7]) {
    g.use('steelDark').bevel(x, r.y + 0.48, -72, 2.2, 0.48, 1.3, 0.04);
    g.use('paintWhite').tint(0.05, 0.26, 0.34).box(x, r.y + 0.97, -72, 2, 0.01, 1.1, FACE.py);
    g.tint(1).use('emissiveCyan').box(x, r.y + 0.98, -72, 1.7, 0.004, 0.03, FACE.py);
    for (let i = -3; i <= 3; i++) {
      g.use('emissiveDim').box(x + i * 0.47, 10.982, -72, 0.008, 0.002, 1, FACE.py);
      g.use(i < 0 ? 'emissiveRed' : 'emissiveCyan').box(x + i * 0.38, 11.015, -72 + 0.55 * Math.sin(i + x), 0.072, 0.03, 0.072);
    }
    g.use('paintWhite').tint(0.7).box(x - 1.72, 10.99, -71.36, 0.22, 0.008, 0.32, FACE.py);
    g.tint(1);
    s.cover(x - 2.2, -73.3, x + 2.2, -70.7, 0.96, r.y, 'metal');
  }
  commandPost(s);
  for (const x of [-6, 2, 10]) s.bar(x, WAR_CEIL, -72, 0, 4, 'red', 44, 14);
  s.fill(0, 12, -68, 25, 13, 'red');
  s.fill(1.6, 12.45, -66.38, 10, 5, 'white');
  // The way to the roof.
  const { x, w, foot, top } = ROOF_STAIR;
  s.stairs(x, foot, r.y, x, top, ROOF, w, 'concrete');
  s.fill(x, 12, -76.2, 20, 9, 'white');
  for (const side of [-1, 1]) {
    const u = x + side * (w / 2 - 0.078);
    k.beam(u, r.y + 0.065, foot, u, ROOF + 0.065, top, 0.058, 0.046, 'paintYellow');
    for (let i = 0; i < 4; i++) g.use('emissiveOrange').box(u, 10.64 + i, foot + 1 + i * 2, 0.061, 0.038, 0.115);
  }
}

/** The end of the climb: open sky, the whole apron burning to the south, and the mast he calls his mortars from. */
function roof(s: Site): void {
  const k = s.k, g = k.geo;
  const { x0, z0, x1, z1 } = COMMS;
  const { x, w, foot, top } = ROOF_STAIR;
  const hole = rect(x - w / 2, Math.min(foot, top), x + w / 2, Math.max(foot, top));
  for (const r of carveAll(COMMS, [hole])) {
    g.use('concreteDark').tint(0.6, 0.62, 0.66).slab((r.x0 + r.x1) / 2, ROOF - 0.25, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, 0.25, (r.z1 - r.z0) / 2, 3, FACE.py | FACE.ny);
    g.tint(1);
    s.solid(r.x0, ROOF - 0.5, r.z0, r.x1, ROOF, r.z1);
  }
  s.plan.decks.push({ ...COMMS });
  // Parapet, then a barrier above it. Off this roof there is nothing but wings no one can get back from.
  const p = 0.5, h = ROOF + 1.1;
  s.wall({ x0, z0, x1, z1: z0 + p, y0: ROOF, y1: h, outside: 'poured', tone: 0.68 });
  s.wall({ x0, z0: z1 - p, x1, z1, y0: ROOF, y1: h, outside: 'poured', tone: 0.68 });
  s.wall({ x0, z0: z0 + p, x1: x0 + p, z1: z1 - p, y0: ROOF, y1: h, outside: 'poured', tone: 0.68 });
  s.wall({ x0: x1 - p, z0: z0 + p, x1, z1: z1 - p, y0: ROOF, y1: h, outside: 'poured', tone: 0.68 });
  s.barrier(x0, h, z0, x1, SKY, z0 + p);
  s.barrier(x0, h, z1 - p, x1, SKY, z1);
  s.barrier(x0, h, z0, x0 + p, SKY, z1);
  s.barrier(x1 - p, h, z0, x1, SKY, z1);
  k.rail([hole.x0, ROOF, hole.z1, hole.x0, ROOF, hole.z0, hole.x1, ROOF, hole.z0, hole.x1, ROOF, hole.z1]);
  deckLights(s);
  // The mast stands just north of the mark he runs to, so he fights with it behind him.
  const mx = 0, mz = -74;
  g.use('concreteDark').bevel(mx, ROOF + 0.4, mz, 1.4, 0.4, 1.4, 0.06);
  s.solid(mx - 1.4, ROOF, mz - 1.4, mx + 1.4, ROOF + 0.8, mz + 1.4);
  g.use('steelDark').cyl(mx, ROOF, mz, mx, ROOF + 22, mz, 0.26, 0.08, 8, false, false);
  for (const y of [8, 14, 19]) g.use('steelDark').box(mx, ROOF + y, mz, 1.8 - y * 0.05, 0.03, 0.03, FACE.py | FACE.ny | FACE.pz | FACE.nz);
  g.use('emissiveRed').box(mx, ROOF + 22.2, mz, 0.12, 0.12, 0.12, FACE.all);
  // Braced repeater tower. Its lights give the north end a distinct silhouette from anywhere on the apron.
  for (let side = 0; side < 4; side++) {
    k.push(mx, ROOF + 0.8, mz, side * Math.PI / 2);
    k.beam(-1, 0, 1, -0.2, 16, 0.2, 0.075, 0.075, 'steel');
    for (let i = 0; i < 8; i++) {
      const a = 1 - i / 10, b = a - 0.1, dir = i % 2 ? 1 : -1;
      k.beam(a * dir, i * 2, a, -b * dir, i * 2 + 2, b, 0.04, 0.04, 'steel');
      if (i % 3 === 0) g.use('emissiveRed').box(0, i * 2, a, a, 0.045, 0.05);
    }
    k.pop();
  }
  s.fill(0, ROOF + 1.6, -72, 48, 11, 'red');
  // Air plant and dishes: the only cover up here, three metres clear of everything so a mortar round has something to chase him from.
  for (const { cx, cz, hx, hz, h } of ROOF_PLANT) {
    g.use('panel').tint(0.64, 0.7, 0.76).bevel(cx, ROOF + h / 2, cz, hx, h / 2, hz, 0.06);
    g.tint(1).use('hazard').box(cx, ROOF + 0.18, cz, hx + 0.015, 0.12, hz + 0.015, FACE.sides);
    for (const side of [-1, 1]) {
      vent(k, cx, ROOF + h * 0.58, cz + side * (hz + 0.02), side === 1 ? 0 : Math.PI, hx * 1.35, h * 0.56);
      for (const sign of [-1, 1]) {
        const x = cx + sign * (hx - 0.16);
        g.use('steelDark').box(x, ROOF + h / 2, cz + side * hz, 0.09, h / 2, 0.04);
        g.use(h > 2 ? 'emissiveCyan' : 'emissiveOrange').box(x, ROOF + h - 0.28, cz + side * hz, 0.055, 0.18, 0.055);
      }
    }
    s.cover(cx - hx, cz - hz, cx + hx, cz + hz, h, ROOF, 'metal');
  }
  machine(k, 18, ROOF, -74, 0.3, 2.6, 1.4, 1.6);
  for (const [cx, cz, yaw] of [[-18, -74, 0.6], [19, -30, -2.2]] as const) dish(s, cx, cz, yaw);
  s.fill(0, ROOF + 2.6, -62, 44, 18, 'red');
  s.fill(0, ROOF + 2.6, -38, 40, 18, 'white');
}

/** A worn landing circle, service lanes, and matching lit collars on the three supply bays. */
function deckLights(s: Site): void {
  const k = s.k, g = k.geo;
  for (let i = 0; i < 64; i++) {
    k.push(0, ROOF, -50, Math.PI * i / 32);
    const tick = i % 8 === 0;
    g.use('paintWhite').tint(0.86, 0.75, 0.5).box(0, 0.015, 10, tick ? 0.16 : 0.477, 0.002, tick ? 0.76 : 0.13, FACE.py);
    g.tint(1);
    if (tick) g.use('emissiveOrange').box(0, 0.03, 9, 0.2, 0.025, 0.07);
    k.pop();
  }
  for (const sign of [-1, 1]) {
    const x = sign * 20;
    for (let z = -69; z < -33; z += 4) s.line(x - 0.08, z, x + 0.08, z + 2.6, [0.97, 0.68, 0.27], 14.015);
    for (let z = -74; z <= -30; z += 11) {
      g.use('steelDark').box(sign * 23.46, 14.82, z, 0.1, 0.14, 0.73);
      g.use('emissiveCyan').box(sign * 23.36, 14.82, z, 0.02, 0.065, 0.64);
      s.fill(sign * 22.4, 15, z, 20, 8, 'cyan');
    }
    for (const z of [-60, -36]) s.fill(sign * 10, 17.4, z + 2.4, 42, 13, 'white');
  }
  for (const [x, z] of [[-16, -50], [16, -50], [-18, -40]] as const) {
    g.use('steelDark').box(x, ROOF + 0.016, z, 1.25, 0.015, 1.25, FACE.py);
    for (let i = 0; i < 4; i++) {
      k.push(x, ROOF, z, Math.PI * i / 2);
      g.use('hazard').box(0, 0.034, 1.1, 0.94, 0.002, 0.13, FACE.py);
      g.use('emissiveWhite').box(0, 0.043, 1.11, 0.33, 0.006, 0.044);
      k.pop();
    }
    s.fill(x, 15.5, z, 22, 7, 'cyan');
  }
}

function dish(s: Site, x: number, z: number, yaw: number): void {
  const k = s.k, g = k.geo;
  k.push(x, ROOF, z, yaw);
  g.use('steelDark').cyl(0, 0, 0, 0, 2, 0, 0.14, 0.12, 6);
  k.push(0, 2.3, 0, 0, 0.8, 0);
  const r = 1.7, prof: number[] = [];
  for (let i = 0; i <= 5; i++) prof.push(Math.max(0.01, (i / 5) * r), (i / 5) * (i / 5) * 0.7);
  g.use('paintWhite').tint(0.6, 0.62, 0.66).lathe(prof, 0, 0, 0, 14, true);
  g.tint(1);
  k.pop();
  k.pop();
  s.solid(x - 0.3, ROOF, z - 0.3, x + 0.3, ROOF + 2, z + 0.3, 'metal', false);
}

export function authorStack(s: Site): void {
  shell(s);
  floors(s);
  kickShaft(s);
  dress(s);
  serviceCore(s);
  warRoom(s);
  roof(s);
  transmitters(s);
}

/** Tie the open galleries together with vertical services, level markings
 * and light at the landings. Keep the shaft and both stair loops clear. */
function serviceCore(s: Site): void {
  const k = s.k, g = k.geo;
  for (const side of [-1, 1]) {
    const x = side * 3.91;
    for (const z of [-56, -46, -36]) {
      k.ibeam(x, LEVEL.gallery, z, x, WAR_CEIL, z, 0.24, 0.27);
      for (const y of [0, LEVEL.upper, LEVEL.command]) {
        g.use('steel').box(x, y - 0.17, z, 0.21, 0.23, 0.21);
        g.use('paintYellow').box(x, y + 1.24, z, 0.15, 0.106, 0.15);
      }
    }
    for (const y of [0, LEVEL.upper, LEVEL.command]) {
      for (let z = -55; z < -34; z += 4) {
        g.use(y === 10 ? 'emissiveRed' : y === 5 ? 'emissiveOrange' : 'emissiveDim').box(x, y - 0.18, z, 0.08, 0.025, 1.28);
      }
    }
    // Pipe banks and end-wall returns.
    for (const dx of [0, 0.44, 0.88]) {
      const u = side * (6.46 + dx);
      pipe(k, [u, 0, -28.3, u, 13, -28.3, u, 13, -34], 0.15, dx ? 'steel' : 'paintRed', 2.4);
    }
    banner(s, side * 2.21, 13.21, -28.12, Math.PI, 2.4, 6.93);
    g.use('steelDark').box(side * 9.79, 12.91, -46, 0.16, 0.13, 12);
    for (const z of [-55, -48, -41]) cable(k, side * 9.75, 12.86, z, side * 9.75, 12.86, z + 7, 0.51, 0.046);
    for (const y of [0, 5, 10]) {
      const z = side < 0 ? -32 : -57.3;
      g.use('paintWhite').tint(0.39, 0.022, 0.014).box(side * 9.91, y + 1.79, z, 0.018, 1.3, 1.08);
      g.tint(1);
      s.sideWords(y === 0 ? '1' : y === 5 ? '2' : '3', side * 9.86, y + 1.79, z, 1.93, -side, [1, 0.89, 0.78]);
    }
    for (let z = -54; z <= -38; z += 4) {
      g.use('hazard').box(side * 3.97, -1.04, z, 0.02, 0.164, 1.8);
      g.use('panel').box(side * 3.95, -3, z, 0.048, 1.5, 1.82);
      vent(k, side * 3.89, -2.7, z, -side * Math.PI / 2, 2.68, 1.32);
    }
  }
  for (const z of [-52, -40]) {
    k.ibeam(-10, 13.03, z, 10, 13.03, z, 0.58, 0.4);
    for (const x of [-2.8, 2.8]) {
      g.use('steelDark').cyl(x, 12.74, z, x, 12.42, z, 0.12, 0.48, 12);
      g.use('emissiveRed').cyl(x, 12.42, z, x, 12.36, z, 0.38, 0.38, 12);
    }
  }
  for (const y of [0, 5, 10]) {
    firePoint(s, -5.41, y + 1.37, -28.11, Math.PI);
    s.fill(-4, y + 2.18, -30.61, 15, 9, y === 10 ? 'red' : 'white');
  }
  s.spec.breakable('rack', -8.92, 0, -62.52, Math.PI / 2);
  s.spec.breakable('rack', -8.92, 5, -62.52, Math.PI / 2);
  s.spec.breakable('fieldCase', 2.88, LEVEL.gallery, -46.3, 0.29);
  s.spec.breakable('carton', 2.93, LEVEL.gallery, -47.4);
  // Repeated height marks on the kick walls are paint, never footholds.
  for (let i = 1; i <= 19; i++) {
    g.use('paintYellow').box(6.13, i * 0.5, -63.92, i % 2 ? 0.16 : 0.41, 0.032, 0.003, FACE.pz);
    if (i % 4 === 0) s.words('CHEVRON', 7.5, i * 0.5, -63.9, 1.05, 1, [0.35, 0.86, 0.93]);
  }
}

/** The Commander's situation board mirrors the site: the walled keep, two
 * wings, road, gate and landing pad, viewed from the south. */
function commandPost(s: Site): void {
  const k = s.k, g = k.geo;
  k.push(1, 12.62, -77.88);
  g.use('steel').box(0, 0, 0, 6.4, 0.78, 0.076);
  g.use('paintWhite').tint(0.018, 0.036, 0.051).box(0, 0, 0.079, 6.29, 0.72, 0.01);
  g.tint(1).use('screen');
  for (let i = -12; i <= 12; i++) g.box(i * 0.48, 0, 0.091, 0.003, 0.66, 0.001, FACE.pz);
  for (let i = -3; i <= 3; i++) g.box(0, i * 0.2, 0.092, 5.86, 0.003, 0.001, FACE.pz);
  const outline = (x: number, y: number, w: number, h: number) => {
    for (const side of [-1, 1]) {
      g.box(x, y + h * side, 0.102, w, 0.014, 0.002, FACE.pz);
      g.box(x + w * side, y, 0.102, 0.014, h, 0.002, FACE.pz);
    }
  };
  g.use('screen');
  outline(0, 0.2, 2.14, 0.41);
  outline(0, 0.24, 0.5, 0.27);
  for (const side of [-1, 1]) outline(side * 1.12, 0.23, 0.5, 0.24);
  outline(-0.92, -0.52, 0.36, 0.085);
  g.box(0, -0.34, 0.1, 3, 0.012, 0.003);
  for (const x of [-2.14, -1.09, 0, 1.09, 2.14]) g.use('emissiveOrange').box(x, -0.21, 0.12, 0.061, 0.041, 0.004);
  for (const side of [-1, 1]) {
    s.monitor(side * 4.48, 0, 0.111, 1.23, 0.62);
    for (let i = 0; i < 6; i++) g.use('steelDark').box(side * (6.93 + i * 0.19), 0, 0, 0.068, 0.82, 0.12);
  }
  k.pop();
  for (const x of [-7, 7]) {
    const dir = Math.sign(x);
    s.spec.breakable('monitor', x + dir * 1.64, 10.98, -72.62, -dir * 0.64);
    s.spec.breakable('chair', x, 10, -70.02, Math.PI + dir * 0.48);
    papers(s, x + 0.83, 10.988, -71.37, 0.21);
    coffee(s, x - 0.68, 10.98, -71.29);
    s.fill(x, 12.08, -71.68, 12, 6, 'cyan');
  }
  for (const z of [-75.3, -74.35, -69.18]) s.spec.breakable('rack', 15.33, 10, z, -Math.PI / 2);
  notices(s, 15.9, 11.82, -71.95, -Math.PI / 2);
  papers(s, 12.7, 10.02, -72, 1.8, 9);
  s.spec.breakable('chair', 10.3, 10, -76.25, 3.64);
  s.spec.breakable('plant', 14.62, 10, -77.17);
  s.fill(13.46, 12.15, -73, 24, 9, 0xb0d5e2);
  firePoint(s, -10.9, 11.31, -73.95, Math.PI / 2);
  banner(s, -10.9, 13.38, -69.13, Math.PI / 2, 2.06, 3.07);
  s.fill(0, 12.51, -75.91, 12, 8, 0x85c4da);
}

/** Parapet comms arrays frame the skyline without entering the suit's movement area. */
function transmitters(s: Site): void {
  const k = s.k, g = k.geo;
  for (const side of [-1, 1]) {
    const x = side * 23.74;
    for (const z of [-71, -47, -33]) {
      const h = z === -47 ? 9 : 5.5;
      g.use('steelDark').cyl(x, ROOF, z, x, ROOF + h, z, 0.159, 0.08, 8);
      for (const dir of [-1, 1]) {
        g.box(x, ROOF + h - 1.75, z + dir * 0.41, 0.057, 0.063, 0.41);
        g.use('panel').bevel(x, ROOF + h - 1.69, z + dir * 0.81, 0.14, 1.18, 0.28, 0.06);
        g.use('steelDark');
      }
      g.use('emissiveRed').box(x, ROOF + h, z, 0.125, 0.13, 0.125);
    }
    for (const dz of [0, 0.16]) {
      cable(k, x, ROOF + 4.3, -71 + dz, x, ROOF + 6.5, -47 + dz, 1.15 + dz * 3, 0.036);
      cable(k, x, ROOF + 6.5, -47 + dz, x, ROOF + 4.3, -33 + dz, 0.88 + dz * 3, 0.036);
    }
    drain(s, side * 21.48, ROOF, -52.5, Math.PI / 2, 48);
    firePoint(s, side * 23.38, ROOF + 0.58, -54, -side * Math.PI / 2);
    s.spec.breakable('fieldCase', side * 6.8, ROOF, -78.86, 0.12);
    s.spec.breakable('carton', side * 8, ROOF, -78.96, 0.26);
    s.spec.breakable('fieldCase', side * 15, ROOF, -27.15, -0.16);
  }
  // Fan insets and isolators are flush to the existing plant cover.
  for (const { cx, cz, hx, hz, h } of ROOF_PLANT) {
    const y = ROOF + h;
    for (const side of [-1, 1]) {
      const x = cx + side * hx * 0.46, r = Math.min(hx * 0.39, hz * 0.74);
      g.use('steelDark').cyl(x, y, cz, x, y + 0.04, cz, r, r, 16);
      for (let i = 0; i < 6; i++) {
        g.push(x, y + 0.047, cz, i * Math.PI / 3);
        g.use('steel').box(r * 0.48, 0, 0, r * 0.4, 0.007, r * 0.12);
        g.pop();
      }
      g.use('grate').cyl(x, y + 0.058, cz, x, y + 0.067, cz, r, r, 16);
      g.use('steelDark').box(cx + side * hx, y - h * 0.44, cz, 0.047, 0.4, 0.33);
      for (let i = 0; i < 3; i++) g.use(i ? 'emissiveDim' : 'emissiveOrange').box(cx + side * hx, y - h * 0.44 + 0.17, cz - 0.16 + i * 0.16, 0.063, 0.048, 0.042);
    }
    s.frameFloor(rect(cx - hx - 0.38, cz - hz - 0.38, cx + hx + 0.38, cz + hz + 0.38), ROOF, 0, 0.06, [0.55, 0.54, 0.42]);
  }
  for (const y of [6, 11, 16]) {
    const side = y === 11 ? -1 : 1;
    g.use('steel').box(side * 0.91, ROOF + y, -74, 0.92, 0.09, 0.09);
    g.use('panel').cyl(side * 1.71, ROOF + y, -74, side * 1.71, ROOF + y, -73.38, 0.76, 0.94, 16);
    g.use('paintWhite').tint(0.47, 0.49, 0.5).cyl(side * 1.71, ROOF + y, -73.38, side * 1.71, ROOF + y, -73.34, 0.84, 0.84, 16);
    g.tint(1);
  }
  s.fill(0, ROOF + 8, -70, 90, 14, 'white');
}
