/**
 * The way in: the Bulkhead Landing, the Throat's quarter turn down into the gold, the cache alcove on the outside of the
 * bend, and the Kettle door's passage through the wall. Every number is from plan.ts.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { GATES, LV, SUMP_KETTLE_RACKS, THROAT } from './plan';
import { SUMP_RACKS } from '../../../campaign/sump/ids';
import { ALCOVE, face, faceTri, GLOW, LANDING, type P3, PASSAGE, patch, RAD, Sheet, THROAT_SECTION, TINT, use } from './shared';

/** Stations down the Throat: 2.8 degrees of the bend each, 1.25 m along the centre line. */
const N = 32;
/** The alcove opens between these two stations, either side of the middle one. */
const ALCOVE_A = 14, ALCOVE_B = 18;
const T = THROAT_SECTION;

const angleAt = (i: number): number => (90 - (90 * i) / N) * RAD;
const floorAt = (i: number): number => THROAT.topY + ((THROAT.bottomY - THROAT.topY) * i) / N;
/** The point at station `i`, `s` metres out from the centre line, `h` above the floor. */
function at(i: number, s: number, h: number): P3 {
  const a = angleAt(i), r = THROAT.radius + s;
  return [THROAT.cx - r * Math.cos(a), floorAt(i) + h, THROAT.cz + r * Math.sin(a)];
}

/** The tunnel's section, inside of the bend first: wall, haunch, crown, haunch, wall. */
const SECTION: readonly (readonly [number, number])[] = [
  [-T.half, 0], [-T.half, T.wallTop], [-T.crownHalf, T.crown], [T.crownHalf, T.crown], [T.half, T.wallTop], [T.half, 0],
];

function tunnel(k: Kit): void {
  const g = k.geo;
  // The route graph gets one hit a collider from each ray it drops, the highest. So the floor is a collider of its own,
  // and the shell carries a flat cap in the rock above the tunnel: that is what a ray from above meets, never the crown.
  const floor = new Sheet(), sheet = new Sheet();
  const cap = THROAT.topY + 7;
  sheet.quad([-T.half - 3, cap, THROAT.cz + 0.6], [THROAT.cx - 0.1, cap, THROAT.cz + 0.6], [THROAT.cx - 0.1, cap, THROAT.cz + THROAT.radius + 6], [-T.half - 3, cap, THROAT.cz + THROAT.radius + 6], [0, cap + 9, 50]);
  for (let i = 0; i < N; i++) {
    const mid = at(i + 0.5, 0, 2);
    const inAlcove = i >= ALCOVE_A && i < ALCOVE_B;
    const strip = (s0: number, h0: number, s1: number, h1: number, nu = 1) =>
      patch(g, at(i, s0, h0), at(i, s1, h1), at(i + 1, s1, h1), at(i + 1, s0, h0), mid, nu, 1);

    // Floor: a steel runner down the middle, concrete either side. One face for the feet.
    use(k, 'concrete', TINT.floor, 0.9 + ((i * 7) % 5) * 0.03);
    strip(-T.half, 0, -1.3, 0);
    strip(1.3, 0, T.half, 0);
    use(k, 'steel', TINT.steel, i % 2 ? 0.9 : 1);
    strip(-1.3, 0, 1.3, 0);
    floor.quad(at(i, -T.half, 0), at(i, T.half, 0), at(i + 1, T.half, 0), at(i + 1, -T.half, 0), mid);

    // Walls: a dark plinth and one lift of concrete. The outside wall stops for the alcove.
    for (const side of [-1, 1]) {
      if (side > 0 && inAlcove) continue;
      const s = side * T.half;
      use(k, 'concreteDark', TINT.wallDark, 0.9);
      strip(s, 0, s, 1.1);
      use(k, 'concrete', TINT.wall, 0.86 + ((i * 5 + side) % 4) * 0.05);
      strip(s, 1.1, s, T.wallTop);
      sheet.quad(at(i, s, 0), at(i, s, T.wallTop), at(i + 1, s, T.wallTop), at(i + 1, s, 0), mid);
      // The gold line that leads down: thin, just under the haunch.
      g.use('lava').tint(1);
      const e = side * (T.half - 0.03);
      face(g, at(i, e, 2.5), at(i, e, 2.62), at(i + 1, e, 2.62), at(i + 1, e, 2.5), mid);
    }

    use(k, 'concreteDark', TINT.dome, 1);
    for (let p = 1; p < 4; p++) {
      const [s0, h0] = SECTION[p]!, [s1, h1] = SECTION[p + 1]!;
      strip(s0, h0, s1, h1, p === 2 ? 2 : 1);
      sheet.quad(at(i, s0, h0), at(i, s1, h1), at(i + 1, s1, h1), at(i + 1, s0, h0), mid);
    }
  }
  g.tint(1);

  // Steel hoops every fourth station: the tunnel is a lined bore, not a corridor.
  for (let i = 0; i <= N; i += 4) {
    if (i === ALCOVE_A + 2) continue;
    for (let p = 0; p < SECTION.length - 1; p++) {
      const [s0, h0] = SECTION[p]!, [s1, h1] = SECTION[p + 1]!;
      const a = at(i, s0 * 0.97, h0 === 0 ? 0 : h0 - 0.1), b = at(i, s1 * 0.97, h1 === 0 ? 0 : h1 - 0.1);
      use(k, 'steelDark', TINT.steelDark);
      k.beam(a[0], a[1], a[2], b[0], b[1], b[2], 0.13, 0.13, 'steelDark');
    }
  }
  g.tint(1);

  // Both ends: the corners a square doorway leaves over the haunches, and at the foot the strip up to the passage's ceiling.
  for (const [i, toward] of [[0, [THROAT.cx + 1, LV.throatTop + 2, THROAT.cz + THROAT.radius] as P3], [N, [0, 2, THROAT.cz - 1] as P3]] as const) {
    use(k, 'concreteDark', TINT.wallDark, 0.8);
    for (const side of [-1, 1]) {
      const a = at(i, side * T.half, T.wallTop), b = at(i, side * T.half, T.crown), c = at(i, side * T.crownHalf, T.crown);
      faceTri(g, a, b, c, toward);
      sheet.tri(a, b, c, toward);
    }
    if (i === N) {
      const a = at(i, -T.half, T.crown), b = at(i, T.half, T.crown), c = at(i, T.half, PASSAGE.ceil), d = at(i, -T.half, PASSAGE.ceil);
      face(g, a, b, c, d, toward);
      sheet.quad(a, b, c, d, toward);
    }
  }
  g.tint(1);

  alcove(k, floor, sheet);
  floor.build(k, 'metal');
  sheet.build(k, 'concrete');

  // The last production line is growing into the roof. Clumps form between the steel hoops, never in the cache.
  for (const i of [2, 6, 10, 21, 25, 29]) {
    const side = i % 3 === 0 ? -1 : 1;
    for (let j = 0; j < 7; j++) {
      const t = i + j * 0.25, s = side * (1.9 - j * 0.35);
      const root = at(t, s, 4.83), knee = at(t + 0.1, s - side * 0.26, 4.05 + 0.16 * Math.sin(j));
      const tip = at(t + 0.36, s - side * 0.52, 2.92 + ((i + j * 3) % 5) * 0.22);
      use(k, 'rust', j % 2 ? [0.45, 0.16, 0.11] : TINT.soot);
      g.cyl(...root, ...knee, 0.42, 0.21, 7, false, true);
      g.cyl(...knee, ...tip, 0.21, 0.024, 7, false, true);
    }
    for (const s of [-1, 1]) {
      const points = [];
      for (let j = -4; j <= 4; j++) points.push(...at(i + j / 4, s * (2.95 - Math.cos(j / 2) * 0.24), 3.15 + Math.sin(j) * 0.17));
      use(k, 'rubber', TINT.soot).tube(points, 0.16, 7);
    }
  }
  g.tint(1);
  // Gold coming up: dim at the top, strong at the door, in pools a stride apart.
  for (let i = 2; i < N; i += 4) {
    const p = at(i, 0, 3.5);
    k.light(p[0], p[1], p[2], i === 10 || i === 22 ? GLOW.moon : i % 8 === 2 ? GLOW.ember : GLOW.gold, 14 + (20 * i) / N, 6.5);
  }
}

/** The last cache: a square room off the outside wall, its floor the Throat's own slope carried outward. */
function alcove(k: Kit, floor: Sheet, sheet: Sheet): void {
  const g = k.geo;
  const s0 = T.half, s1 = ALCOVE.depth, h = ALCOVE.height;
  const mid = at((ALCOVE_A + ALCOVE_B) / 2, (s0 + s1) / 2, 1.5);
  for (let i = ALCOVE_A; i < ALCOVE_B; i++) {
    const quad = (a: P3, b: P3, c: P3, d: P3, nu = 1, nv = 1, into = sheet) => {
      patch(g, a, b, c, d, mid, nu, nv);
      into.quad(a, b, c, d, mid);
    };
    use(k, 'steel', TINT.steel, 0.85);
    quad(at(i, s0, 0), at(i, s1, 0), at(i + 1, s1, 0), at(i + 1, s0, 0), 2, 1, floor);
    use(k, 'concreteDark', TINT.dome, 0.9);
    quad(at(i, s0, h), at(i, s1, h), at(i + 1, s1, h), at(i + 1, s0, h), 2, 1);
    use(k, 'concrete', TINT.wall, 0.8);
    quad(at(i, s1, 0), at(i, s1, h), at(i + 1, s1, h), at(i + 1, s1, 0), 1, 2);
  }
  use(k, 'concrete', TINT.wall, 0.74);
  for (const i of [ALCOVE_A, ALCOVE_B]) {
    const a = at(i, s0, 0), b = at(i, s1, 0), c = at(i, s1, h), d = at(i, s0, h);
    patch(g, a, b, c, d, mid, 2, 1);
    sheet.quad(a, b, c, d, mid);
  }
  g.tint(1);

  // Dressing, in a frame whose +X runs out through the alcove and +Z down the tunnel. The floor falls 0.2 m a metre along Z.
  const rack = SUMP_KETTLE_RACKS[SUMP_RACKS.throatCache].at;
  const fall = (THROAT.topY - THROAT.bottomY) / ((THROAT.radius + (s0 + s1) / 2) * (Math.PI / 2));
  k.push(THROAT.cx, rack[1], THROAT.cz, -0.75 * Math.PI);
  const back = THROAT.radius + s1;
  // Lockers on the back wall, feet sunk in the slope so none of them floats.
  for (const z of [-1.75, 0, 1.75]) {
    use(k, 'steelDark', TINT.steelDark, z === 0 ? 1.1 : 0.95);
    g.bevel(back - 0.42, 0.75 - z * fall * 0.5, z, 0.38, 1.55, 0.78, 0.05);
    k.collide(back - 0.42, 0.75, z, 0.38, 1.6, 0.78, 'metal');
    use(k, 'hazard', [1, 1, 1], 0.8).box(back - 0.81, 1.9, z, 0.004, 0.06, 0.6, FACE.nx);
    g.use('emissiveOrange').tint(1).box(back - 0.81, 0.5, z, 0.004, 0.02, 0.5, FACE.nx);
  }
  // The lamp over the rack: the one warm white light on the way down.
  use(k, 'steelDark', TINT.steelDark).bevel(THROAT.radius + 6, h - 0.18, 0, 0.9, 0.08, 0.22, 0.03);
  g.use('emissiveDim').tint(1).box(THROAT.radius + 6, h - 0.28, 0, 0.8, 0.02, 0.14, FACE.ny | FACE.pz | FACE.nz);
  k.light(THROAT.radius + 5.6, h - 1.2, 0, GLOW.warm, 34, 9);
  // A hazard sill across the mouth, on the floor's own slope.
  k.push(THROAT.radius + s0 + 0.3, 0, 0, 0, 0, Math.atan(fall));
  use(k, 'hazard', [1, 1, 1], 0.8).box(0, 0.014, 0, 0.22, 0.001, 2.7, FACE.py);
  k.pop();
  g.tint(1);
  k.pop();
}

/** Where the Press Hall's bulkhead lets out: a plain concrete room, grey light, the gold showing in the tunnel mouth. */
function landing(k: Kit): void {
  const g = k.geo;
  const L = LANDING, B = GATES.bulkhead;
  const wall = { thick: 1, mat: 'concrete', backing: 'concreteDark', bay: 5.5, lift: 2.6 } as const;
  const tz0 = THROAT.cz + THROAT.radius - T.half, tz1 = THROAT.cz + THROAT.radius + T.half;
  k.floor('concrete', THROAT.cx, L.z0 - 0.5, L.x1 + 1, L.z1 + 0.5, L.y, 0.8, 2.5);
  k.mass('concreteDark', THROAT.cx, L.ceil, L.z0 - 0.5, L.x1 + 1, L.ceil + 0.8, L.z1 + 0.5, 2.5, true, FACE.ny);
  k.wall(THROAT.cx, L.z0 - 0.5, L.x1 + 1, L.z0 - 0.5, L.y, L.ceil, wall);
  k.wall(L.x1 + 1, L.z1 + 0.5, THROAT.cx, L.z1 + 0.5, L.y, L.ceil, wall);
  // West wall, with the Throat's mouth in it. `u` runs north from the south corner.
  k.wall(L.x0 - 0.5, L.z1 + 0.5, L.x0 - 0.5, L.z0 - 0.5, L.y, L.ceil, {
    ...wall, openings: [{ u0: L.z1 + 0.5 - tz1, u1: L.z1 + 0.5 - tz0, v0: L.y, v1: L.y + T.crown }],
  });
  // East wall, with the bulkhead's opening. `u` runs south from the north corner.
  const bz0 = B.at[2] - B.width / 2, bz1 = B.at[2] + B.width / 2;
  k.wall(L.x1 + 0.5, L.z0 - 0.5, L.x1 + 0.5, L.z1 + 0.5, L.y, L.ceil, {
    ...wall, openings: [{ u0: bz0 - (L.z0 - 0.5), u1: bz1 - (L.z0 - 0.5), v0: L.y, v1: L.y + B.height }],
  });
  // The lintels a wall leaves open underneath.
  use(k, 'concreteDark', TINT.wallDark, 0.8);
  g.box(L.x0 - 0.5, L.y + T.crown + 0.01, (tz0 + tz1) / 2, 0.5, 0.01, T.half, FACE.ny);
  g.box(L.x1 + 0.5, L.y + B.height + 0.01, B.at[2], 0.5, 0.01, B.width / 2, FACE.ny);

  // The bulkhead itself, shut for good: two leaves behind the opening, so the room is sealed with no door from the mission.
  const bx = L.x1 + 0.55;
  k.collide(bx + 0.3, L.y + B.height / 2, B.at[2], 0.3, B.height / 2, B.width / 2 + 0.2, 'metal');
  for (const side of [-1, 1]) {
    use(k, 'steelDark', TINT.steelDark, 0.9).bevel(bx + 0.25, L.y + B.height / 2, B.at[2] + side * (B.width / 4), 0.22, B.height / 2, B.width / 4 - 0.03, 0.06);
    use(k, 'steel', TINT.steel, 0.8);
    for (const y of [1.1, 2.5, 3.9]) g.bevel(bx + 0.03, L.y + y, B.at[2] + side * (B.width / 4), 0.05, 0.16, B.width / 4 - 0.35, 0.03);
    use(k, 'hazard', [1, 1, 1], 0.75).box(bx + 0.02, L.y + 0.4, B.at[2] + side * (B.width / 4), 0.004, 0.28, B.width / 4 - 0.2, FACE.nx);
  }
  g.use('emissiveRed').tint(1).box(bx + 0.02, L.y + B.height - 0.35, B.at[2], 0.004, 0.035, 1.6, FACE.nx);
  g.tint(1);

  // Pipes along the north wall and a painted line to the tunnel: the only things in the room.
  use(k, 'steelDark', TINT.steelDark);
  for (const y of [3.6, 4.1]) g.cyl(L.x0, L.y + y, L.z0 + 0.35, L.x1, L.y + y, L.z0 + 0.35, 0.14, 0.14, 8, false, false);
  for (let x = L.x0 + 2; x < L.x1; x += 3.4) g.bevel(x, L.y + 3.85, L.z0 + 0.2, 0.08, 0.5, 0.18, 0.02);
  use(k, 'hazard', [1, 1, 1], 0.75).box((L.x0 + L.x1 - 4) / 2, L.y + 0.012, B.at[2], (L.x1 - 4 - L.x0) / 2, 0.001, 0.12, FACE.py);
  g.tint(1);
  for (const x of [31, 37.5]) k.lampBar(x, L.ceil - 0.2, B.at[2], 0, 2.4, 'white', 20, 11);
}

/** The Kettle door: a flat portal block in the round wall, and the passage from the foot of the Throat through it. */
function door(k: Kit): void {
  const g = k.geo;
  const P = PASSAGE, D = GATES.kettleDoor;
  // The chord across the three wall faces the portal takes the place of.
  const half = 36 / Math.cos(3.75 * RAD) * Math.sin(11.25 * RAD), zFace = 36 / Math.cos(3.75 * RAD) * Math.cos(11.25 * RAD);
  const top = 7.2;
  k.wall(half, zFace + 0.6, -half, zFace + 0.6, 0, top, {
    thick: 1.2, mat: 'concrete', backing: 'concreteDark', bay: half * 2, lift: 3.6, pilasters: false,
    openings: [{ u0: half - P.half, u1: half + P.half, v0: 0, v1: D.height }],
  });

  // Passage: thick walls and a thick ceiling, so nothing can be reached through them.
  for (const side of [-1, 1]) {
    use(k, 'concrete', TINT.wall, 0.82);
    const x0 = side * P.half, x1 = side * (P.half + 2);
    k.mass('concrete', Math.min(x0, x1), 0, P.z0, Math.max(x0, x1), P.ceil + 1.4, P.z1, 1.6, true, side > 0 ? FACE.nx : FACE.px);
  }
  use(k, 'concreteDark', TINT.dome, 0.9);
  k.mass('concreteDark', -P.half - 2, P.ceil, P.z0, P.half + 2, P.ceil + 1.4, P.z1, 1.6, true, FACE.ny);
  // Floor, from under the wall to the foot of the Throat: a steel threshold laid a hair over the Kettle's floor.
  k.collide(0, -1, (P.z0 + P.z1) / 2 + 0.6, P.half + 2, 1, (P.z1 - P.z0) / 2 + 0.7, 'metal', false);
  use(k, 'steel', TINT.steel, 0.9).slab(0, 0.006, (zFace - 1.2 + P.z1) / 2, P.half, 0.006, (P.z1 - zFace + 1.2) / 2, 1.8, FACE.py);
  use(k, 'hazard', [1, 1, 1], 0.8);
  for (const z of [zFace - 0.9, D.at[2]]) g.box(0, 0.016, z, P.half, 0.001, 0.16, FACE.py);

  // The frame on the Kettle's side: steel jambs and lintel standing proud, a gold line inside each.
  use(k, 'steelDark', TINT.steelDark);
  for (const side of [-1, 1]) {
    g.bevel(side * (P.half + 0.42), D.height / 2 + 0.2, zFace - 0.2, 0.42, D.height / 2 + 0.2, 0.26, 0.07);
    g.bevel(side * (P.half + 1.5), 3.3, zFace - 0.12, 0.3, 3.3, 0.16, 0.05);
  }
  g.bevel(0, D.height + 0.45, zFace - 0.2, P.half + 0.84, 0.45, 0.26, 0.07);
  g.use('emissiveOrange').tint(1);
  for (const side of [-1, 1]) g.box(side * (P.half + 0.42), D.height / 2, zFace - 0.47, 0.05, D.height / 2 - 0.4, 0.004, FACE.nz);
  g.box(0, D.height + 0.45, zFace - 0.47, P.half - 0.3, 0.05, 0.004, FACE.nz);
  // The track the leaves run in, where the mission's door stands.
  use(k, 'steelDark', TINT.steelDark, 0.8);
  for (const side of [-1, 1]) g.bevel(side * (P.half - 0.07), D.height / 2, D.at[2], 0.07, D.height / 2, 0.3, 0.02);
  g.bevel(0, D.height - 0.07, D.at[2], P.half, 0.07, 0.3, 0.02);
  g.tint(1);
  k.light(0, 3.6, D.at[2] - 0.5, GLOW.gold, 24, 6);
}

export function authorThroat(k: Kit): void {
  landing(k);
  tunnel(k);
  door(k);
}
