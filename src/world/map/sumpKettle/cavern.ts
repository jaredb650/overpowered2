/**
 * The Kettle: the floor with its three intake trenches, the foundation pad, the 48 wall faces, the roof and the six pots.
 * The wall and the floor are boxes two metres thick, because the route graph only knows a wall it cannot stand inside.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { HANG, LID, LV, POTS, REMAINDER } from './plan';
import {
  DOME, face, FACET, GLOW, HALF, onRay, type P3, patch, RAD, ring, SEG, Sheet, TINT, toWorld, use, WALL_HALF, WALL_R,
} from './shared';

/** Wall faces the Kettle door's portal stands in, and the height it stands to. */
export const DOOR_FACES: readonly number[] = [23, 24, 25];
export const PORTAL_TOP = 7.2;
/** A chute's hole in its wall face: half its width, sill and head. The four are on faces 6, 18, 30 and 42. */
export const CHUTE_HOLE = { half: 1.7, y0: HANG.chute, y1: HANG.chute + 3.2 } as const;
export const chuteFace = (bearing: number): number => Math.round(bearing / FACET);
const CHUTE_FACES: readonly number[] = [45, 135, 225, 315].map(chuteFace);

/** The wall is boxed up past the roof's springing, so its top is no floor at the gantries' height. */
const WALL_TOP = 26;
const WALL_THICK = 2;
/** Where the concrete was poured in lifts. The terrace's slab is against the wall from 11.2 to 12. */
const LIFTS: readonly number[] = [0, 1.2, 4.4, 7.8, 11.2, 12, 16, 20];

// ------------------------------------------------------------------------------------------------
// Floor
// ------------------------------------------------------------------------------------------------

/** An intake trench, in the frame of its bearing: from the maw's lip out toward the wall. */
export const TRENCH = { half: 1.3, kerb: 2.4, r0: 13.5, r1: 27.5, depth: 0.7 } as const;
const FLOOR_RINGS: readonly number[] = [5.5, 8.5, 12, TRENCH.r0, 17, 20.5, 24, TRENCH.r1, 30, 33, 36.5];
const SECTOR_STEPS = 20;

function floor(k: Kit): void {
  const g = k.geo;
  // Four slabs turned an eighth each cover the round floor and stop inside the wall's thickness.
  const a = WALL_R + 1.2, b = a * Math.tan(22.5 * RAD);
  for (let i = 0; i < 4; i++) {
    k.push(0, 0, 0, (i * Math.PI) / 4);
    k.collide(0, -1, 0, a, 1, b, 'concrete', false);
    k.pop();
  }

  // Drawn in three sectors, each from one trench's kerb to the next one's, so the kerbs are straight and nothing overlaps.
  const up: P3 = [0, 50, 0];
  const bearings = REMAINDER.intakeBearings;
  const span = 360 / bearings.length;
  bearings.forEach((bt, t) => {
    for (let j = 0; j < FLOOR_RINGS.length - 1; j++) {
      const r0 = FLOOR_RINGS[j]!, r1 = FLOOR_RINGS[j + 1]!;
      const d0 = Math.asin(TRENCH.kerb / r0) / RAD, d1 = Math.asin(TRENCH.kerb / r1) / RAD;
      const dark = j % 2 === 1;
      for (let m = 0; m < SECTOR_STEPS; m++) {
        const f0 = m / SECTOR_STEPS, f1 = (m + 1) / SECTOR_STEPS;
        const shade = (dark ? 0.8 : 1) * (0.9 + (((m + j * 3 + t) * 7) % 5) * 0.035);
        use(k, dark ? 'concreteDark' : 'concrete', dark ? TINT.floorDark : TINT.floor, shade);
        face(
          g,
          ring(bt + d0 + (span - 2 * d0) * f0, r0, 0), ring(bt + d0 + (span - 2 * d0) * f1, r0, 0),
          ring(bt + d1 + (span - 2 * d1) * f1, r1, 0), ring(bt + d1 + (span - 2 * d1) * f0, r1, 0), up,
        );
      }
      // Between the kerbs, inside the trench's ends and beyond them, the floor carries straight across.
      if (r1 <= TRENCH.r0 || r0 >= TRENCH.r1) {
        use(k, 'steel', TINT.steel, 0.8);
        face(g, ring(bt - d0, r0, 0), ring(bt + d0, r0, 0), ring(bt + d1, r1, 0), ring(bt - d1, r1, 0), up);
      }
    }
    onRay(k, bt, () => trench(k));
  });
  g.tint(1);
}

/** One trench: steel kerbs, a channel of hot tallow, and a grating over it level with the floor. */
function trench(k: Kit): void {
  const g = k.geo;
  const T = TRENCH;
  const x0 = Math.sqrt(T.r0 * T.r0 - T.kerb * T.kerb), x1 = Math.sqrt(T.r1 * T.r1 - T.kerb * T.kerb);
  const cx = (x0 + x1) / 2, hx = (x1 - x0) / 2;
  use(k, 'steelDark', TINT.steelDark, 0.9);
  for (const s of [-1, 1]) {
    g.slab(cx, -0.01, s * (T.half + T.kerb) / 2, hx, 0.01, (T.kerb - T.half) / 2, 2.4, FACE.py);
    g.slab(cx, -T.depth / 2, s * T.half, hx, T.depth / 2, 0.001, 2.4, s > 0 ? FACE.nz : FACE.pz);
  }
  g.box(x0, -T.depth / 2, 0, 0.001, T.depth / 2, T.half, FACE.px);
  g.box(x1, -T.depth / 2, 0, 0.001, T.depth / 2, T.half, FACE.nx);
  g.use('lava').tint(1).slab(cx, -T.depth, 0, hx, 0.001, T.half, 2.4, FACE.py);
  // Grating: three bars along the trench and one across every half metre. Their tops are the floor.
  use(k, 'steelDark', TINT.steelDark, 0.7);
  for (const z of [-0.65, 0, 0.65]) g.box(cx, -0.05, z, hx, 0.05, 0.05, FACE.py | FACE.pz | FACE.nz);
  const bars = Math.round((x1 - x0) / 0.5);
  for (let i = 1; i < bars; i++) g.box(x0 + ((x1 - x0) * i) / bars, -0.04, 0, 0.045, 0.04, T.half, FACE.py | FACE.px | FACE.nx);
  // Hazard marks on the kerbs at both ends, and the glow that comes up through the bars.
  use(k, 'hazard', [1, 1, 1], 0.75);
  for (const s of [-1, 1]) for (const x of [x0 + 0.5, x1 - 0.5]) g.box(x, 0.012, s * (T.half + T.kerb) / 2, 0.4, 0.001, (T.kerb - T.half) / 2 - 0.08, FACE.py);
  g.tint(1);
  for (const x of [16, 20.5, 25]) k.light(x, 1, 0, GLOW.gold, 34, 7);
}

/** The foundation pad The Remainder stands on: a low steel plinth, low enough to walk onto. */
function pad(k: Kit): void {
  const g = k.geo;
  const r = 5.5, top = 0.35;
  k.collidePrism(0, 0, -0.5, top, r, 24, 'metal', false);
  use(k, 'steelDark', TINT.steelDark).lathe([r, 0, r, top - 0.1, r - 0.14, top, 0, top], 0, 0, 0, 48, false);
  use(k, 'hazard', [1, 1, 1], 0.75).lathe([r - 0.3, top + 0.012, r - 0.85, top + 0.012], 0, 0, 0, 48, false);
  use(k, 'steel', TINT.steel, 0.8).lathe([3.4, top + 0.012, 3.2, top + 0.012], 0, 0, 0, 48, false);
  for (let i = 0; i < 16; i++) {
    onRay(k, i * 22.5 + 11.25, () => {
      use(k, 'steel', TINT.steel).bevel(r - 1.2, top + 0.06, 0, 0.14, 0.06, 0.14, 0.03);
    });
  }
  g.use('emissiveOrange').tint(1).lathe([r + 0.01, 0.12, r + 0.01, 0.17], 0, 0, 0, 48, false);
  g.tint(1);
  // The gold under the column: it lights the thing from its feet.
  for (let i = 0; i < 6; i++) {
    const [x, , z] = ring(i * 60 + 30, r + 2.2, 0);
    k.light(x, 1.4, z, GLOW.gold, 58, 10);
  }
}

// ------------------------------------------------------------------------------------------------
// Wall and roof
// ------------------------------------------------------------------------------------------------

/** One piece of a wall face, in its frame: the box that stops things and the poured lifts that are looked at. */
function wallPiece(k: Kit, z0: number, z1: number, y0: number, y1: number, tone: number): void {
  const g = k.geo;
  k.collide(WALL_R + WALL_THICK / 2, (y0 + y1) / 2, (z0 + z1) / 2, WALL_THICK / 2, (y1 - y0) / 2, (z1 - z0) / 2 + 0.06, 'concrete', false);
  const toward: P3 = [0, (y0 + y1) / 2, 0];
  for (let j = 0; j < LIFTS.length - 1; j++) {
    const a = Math.max(y0, LIFTS[j]!), b = Math.min(y1, LIFTS[j + 1]!);
    if (b - a < 0.05) continue;
    // Plinth dark, the lifts under the terrace mid, the two above it dark and plain: they are what the hologram is read against.
    if (j === 0) use(k, 'concreteDark', TINT.wallDark, 0.85);
    else if (LIFTS[j]! >= LV.terrace) use(k, 'concrete', TINT.wallDark, tone * (j % 2 ? 0.96 : 1.04));
    else use(k, 'concrete', TINT.wall, tone * (0.9 + ((j * 5) % 3) * 0.06));
    patch(g, [WALL_R, a, z0], [WALL_R, a, z1], [WALL_R, b, z1], [WALL_R, b, z0], toward, z1 - z0 > 2.6 ? 2 : 1, b - a > 3.4 ? 2 : 1);
  }
}

function walls(k: Kit): void {
  const g = k.geo;
  for (let i = 0; i < SEG; i++) {
    const tone = 0.92 + ((i * 11) % 7) * 0.025;
    onRay(k, i * FACET, () => {
      // Behind the faces, one box up past the springing of the roof.
      k.collide(WALL_R + WALL_THICK / 2, (LV.gantry + WALL_TOP) / 2, 0, WALL_THICK / 2, (WALL_TOP - LV.gantry) / 2, WALL_HALF + 0.06, 'concrete', false);
      if (DOOR_FACES.includes(i)) {
        wallPiece(k, -WALL_HALF, WALL_HALF, PORTAL_TOP, LV.gantry, tone);
      } else if (CHUTE_FACES.includes(i)) {
        const C = CHUTE_HOLE;
        wallPiece(k, -WALL_HALF, -C.half, -1, LV.gantry, tone);
        wallPiece(k, C.half, WALL_HALF, -1, LV.gantry, tone);
        wallPiece(k, -C.half, C.half, -1, C.y0, tone);
        wallPiece(k, -C.half, C.half, C.y1, LV.gantry, tone);
      } else {
        wallPiece(k, -WALL_HALF, WALL_HALF, -1, LV.gantry, tone);
      }
      // The gold line along the top of the plinth, all the way round but for the door.
      if (!DOOR_FACES.includes(i)) g.use('lava').tint(1).box(WALL_R - 0.012, LIFTS[1]! + 0.08, 0, 0.004, 0.05, WALL_HALF - 0.3, FACE.nx);
    });
    // A rib at each joint between faces, heavier at every other one. It carries on up the roof.
    const joint = i * FACET + FACET / 2, main = i % 2 === 0;
    const doorJoint = joint > 172 && joint < 188;
    onRay(k, joint, () => {
      const rv = WALL_R / Math.cos(HALF), d = main ? 0.34 : 0.2, w = main ? 0.36 : 0.22;
      const y0 = doorJoint ? PORTAL_TOP + 0.3 : 0;
      use(k, main ? 'steelDark' : 'concrete', main ? TINT.steelDark : TINT.wallDark, 0.95);
      g.bevel(rv - d, (y0 + LV.gantry) / 2, 0, d, (LV.gantry - y0) / 2, w, 0.05);
      if (!main) return;
      for (let j = 0; j < DOME.length - 1; j++) {
        const [r0, h0] = DOME[j]!, [r1, h1] = DOME[j + 1]!;
        const c = Math.cos(HALF);
        k.beam(r0 / c - 0.1, h0 - 0.22, 0, r1 / c - 0.1, h1 - 0.22, 0, w * 0.8, 0.26, 'steelDark');
      }
    });
  }
  g.tint(1);
}

/** The roof: five bands from the wall in to the Lid's collar, one sheet of collider, a hoop where the arch breaks. */
function roof(k: Kit): void {
  const g = k.geo;
  const sheet = new Sheet();
  const t = Math.tan(HALF);
  for (let i = 0; i < SEG; i++) {
    const b = i * FACET;
    for (let j = 0; j < DOME.length - 1; j++) {
      const [r0, y0] = DOME[j]!, [r1, y1] = DOME[j + 1]!;
      const below: P3 = [0, y0 - 12, 0];
      use(k, 'concreteDark', TINT.dome, (j % 2 ? 0.92 : 1) * (0.94 + ((i * 5 + j) % 4) * 0.03));
      onRay(k, b, () => patch(g, [r0, y0, -r0 * t], [r0, y0, r0 * t], [r1, y1, r1 * t], [r1, y1, -r1 * t], below, 1, r0 - r1 > 4.6 ? 2 : 1));
      sheet.quad(toWorld(b, r0, y0, -r0 * t), toWorld(b, r0, y0, r0 * t), toWorld(b, r1, y1, r1 * t), toWorld(b, r1, y1, -r1 * t), below);
    }
    // Hoops at the two breaks nearest the Lid.
    for (const j of [3, 4]) {
      const [r, y] = DOME[j]!;
      onRay(k, b, () => use(k, 'steelDark', TINT.steelDark, 0.9).box(r, y - 0.2, 0, 0.2, 0.16, r * t, FACE.ny | FACE.px | FACE.nx));
    }
  }
  g.tint(1);
  // A flat cap in the rock over the whole roof, in the same collider. The route graph takes one hit a collider from each
  // ray it drops, the highest: with the cap that hit is flat and off every level, so the roof's back grows no nodes.
  const cap = HANG.lid + 4, r0 = LID.radius + 0.5, r1 = WALL_R + 1.5;
  for (let i = 0; i < SEG; i++) {
    const b = i * FACET;
    sheet.quad(toWorld(b, r0, cap, -r0 * t), toWorld(b, r0, cap, r0 * t), toWorld(b, r1, cap, r1 * t), toWorld(b, r1, cap, -r1 * t), [0, cap + 9, 0]);
  }
  sheet.build(k, 'concrete');
}

// ------------------------------------------------------------------------------------------------
// Pots
// ------------------------------------------------------------------------------------------------

/** A rendering pot: a banded steel kettle with a domed lid, a sight slit that glows and a drain into the floor. */
function pot(k: Kit, x: number, z: number, r: number, h: number, facing: number): void {
  const g = k.geo;
  k.collidePrism(x, z, 0, h, r, 12, 'metal');
  const s = r / 1.5, v = h / 3.5;
  use(k, 'rust', TINT.rust, 0.9).lathe(
    [1.22 * s, 0, 1.44 * s, 0.26 * v, 1.5 * s, 0.9 * v, 1.5 * s, 2.25 * v, 1.36 * s, 2.8 * v, 1.08 * s, 3.04 * v], x, 0, z, 16, true,
  );
  use(k, 'steelDark', TINT.steelDark).lathe(
    [1.08 * s, 3.04 * v, 1.16 * s, 3.04 * v, 1.16 * s, 3.2 * v, 0.72 * s, 3.42 * v, 0.26 * s, 3.5 * v, 0, 3.5 * v], x, 0, z, 16, false,
  );
  use(k, 'steel', TINT.steel, 0.9);
  for (const y of [0.9, 1.58, 2.25]) g.cyl(x, y * v - 0.07, z, x, y * v + 0.07, z, 1.54 * s, 1.54 * s, 16, false, false);
  g.cyl(x, 3.5 * v - 0.02, z, x, 3.5 * v + 0.16, z, 0.2 * s, 0.2 * s, 8, false, true);
  // In the pot's own frame: +X toward the column.
  k.push(x, 0, z, facing);
  g.use('emissiveOrange').tint(1);
  for (const a of [-0.5, 0.5]) {
    k.push(0, 0, 0, a);
    g.box(1.5 * s + 0.012, 1.58 * v, 0, 0.004, 0.42 * v, 0.035, FACE.px);
    k.pop();
  }
  // Drain: out of the back of the belly and down into the floor.
  use(k, 'steelDark', TINT.steelDark, 0.9);
  g.tube([-1.4 * s, 0.6 * v, 0, -2.1 * s, 0.6 * v, 0, -2.35 * s, 0.4 * v, 0, -2.35 * s, -0.1, 0], 0.16, 8);
  g.bevel(-2.35 * s, 0.03, 0, 0.3, 0.03, 0.3, 0.02);
  g.tint(1);
  k.light(2.4 * s, 1.1, 0, GLOW.amber, 12, 8);
  k.pop();
}

function pots(k: Kit): void {
  for (const p of POTS) {
    // Kit yaw whose +X looks from the pot at the centre.
    pot(k, p.at[0], p.at[2], p.radius, p.height, Math.atan2(p.at[2], -p.at[0]));
  }
}

/** A radial furnace behind each intake. The vanes close like teeth around a black flue.
 * Each has one, two or three pilot slits, repeated on its trench to identify it from across the room. */
function furnaces(k: Kit): void {
  const g = k.geo;
  REMAINDER.intakeBearings.forEach((b, index) => onRay(k, b, () => {
    const x = WALL_R - 0.8, y = 6.1;
    use(k, 'steelDark', TINT.steelDark).cyl(x - 0.28, y, 0, WALL_R + 0.22, y, 0, 4.16, 4.48, 36, true, false);
    use(k, 'rubber', TINT.soot, 0.32).cyl(x - 0.36, y, 0, x - 0.28, y, 0, 3.25, 3.4, 36, true, false);
    // The lip, annular pilot flame and twelve closing jaws, facing inward.
    k.push(x, y, 0, 0, Math.PI / 2);
    use(k, 'rust', TINT.rust, 0.8).lathe([4.28, 0, 4.28, 0.58, 4.08, 0.86, 3.55, 0.86, 3.4, 0.45], 0, 0, 0, 36);
    g.use('emissiveOrange').tint(1).lathe([3.4, 0.5, 3.07, 0.5], 0, 0, 0, 48);
    for (let j = 0; j < 12; j++) {
      k.push(0, 0, 0, Math.PI * j / 6);
      use(k, 'steelDark', TINT.steel).cyl(3.68, 0.96, 0, 1.4, 0.56, 0.49, 0.52, 0.04, 5, true, true);
      use(k, 'steel', TINT.cold).cyl(3.84, 0.77, 0, 3.84, 1.4, 0, 0.18, 0.15, 8, false, true);
      k.pop();
    }
    k.pop();
    // The flue is above head height. Its cheek pipes stand clear of the circular running lane.
    k.collide(x - 0.16, y, 0, 0.94, 3.7, 3.7, 'metal', false);
    for (const side of [-1, 1]) {
      const z = side * 4.9;
      use(k, 'rust', TINT.rust).cyl(x, 0, z, x, 11.3, z, 0.49, 0.49, 12, false, false);
      for (const h of [0.5, 3.5, 8.7, 10.6]) g.cyl(x, h, z, x, h + 0.24, z, 0.66, 0.66, 12, true, true);
      k.collide(x, 5.6, z, 0.53, 5.6, 0.53, 'metal');
    }
    for (let n = 0; n <= index; n++) {
      const offset = (n - index / 2) * 0.45;
      g.use('emissiveRed').tint(1).box(x - 0.43, y, offset, 0.02, 0.8, 0.058, FACE.nx);
      for (const side of [-1, 1]) {
        g.use('emissiveOrange').tint(1).box(26 + offset, 0.021, side * 1.86, 0.07, 0.004, 0.4, FACE.py);
      }
    }
    k.light(x - 3, y, 0, 0xff3413, 123, 15);
  }));
  g.tint(1);
}

/** The crown of return lines points down at the column. Sagging hoses, nested reducer bells and calcified drips.
 * Leave the south flight path, both brake bays and the entire radius of the Bore clear. */
function returnLines(k: Kit): void {
  const g = k.geo;
  for (const b of [18, 49, 66, 116, 142, 218, 244, 294, 311, 342]) {
    onRay(k, b, () => {
      const x = 20.8, bottom = b % 2 ? 20.8 : 23.2;
      for (const s of [-1, 1]) {
        const z = 0.84 * s;
        use(k, 'steelDark', TINT.coldDark).tube([32, 25.5, z, 28, 24.6, z, 25.5, 24.6, z, 23, 26, z, x, 26.4, z, x, 28.9, z], 0.32, 10);
        use(k, 'rust', TINT.soot).tube([32, 25.5, z, 29, 23.5, z * 2, 26.5, 23.3, z * 2, 23, 24, z, x, bottom + 1, 0], 0.11, 6);
      }
      use(k, 'steelDark', TINT.steel).lathe([
        0.82, 0.13, 1.28, 0, 1.48, 0.22, 1.48, 0.56, 0.92, 1.28, 0.92, 3.2, 1.23, 3.46, 1.23, 29 - bottom,
      ], x, bottom, 0, 16);
      g.use('emissiveRed').tint(1).lathe([1.49, 0.26, 1.49, 0.37], x, bottom, 0, 16);
      for (let j = 0; j < 9; j++) {
        const a = Math.PI * j * 2 / 9, dx = Math.cos(a), dz = Math.sin(a);
        use(k, 'rust', [0.56, 0.22, 0.16]).cyl(x + dx, bottom + 0.2, dz, x + dx * 0.78,
          bottom - 0.65 - ((j * 3 + b) % 7) * 0.33, dz * 0.78, 0.18, 0.014, 6, false, true);
      }
      // Prism vertices are already in world space, unlike the surrounding local geometry.
      const [px, , pz] = ring(b, x, 0);
      k.collidePrism(px, pz, bottom, 29, 1.12, 12, 'metal', false);
      k.light(x + 2.5, bottom + 1.3, 0, 0x6cacff, 62, 11);
    });
  }
  g.tint(1);
}

/** Pools of heat between the pots with dark between them, cold reflected light in the dome, shadow under the ledge. */
function glow(k: Kit): void {
  for (let i = 0; i < 6; i++) {
    const [x, , z] = ring(i * 60 + 30, 17, 0);
    k.light(x, 4.6, z, GLOW.gold, 72, 15.5);
  }
  for (let i = 0; i < 8; i++) {
    const [x, , z] = ring(i * 45 + 22.5, 23, 0);
    k.light(x, 21, z, GLOW.moon, 40, 15);
  }
}

export function authorCavern(k: Kit): void {
  floor(k);
  pad(k);
  walls(k);
  roof(k);
  pots(k);
  furnaces(k);
  returnLines(k);
  glow(k);
}
