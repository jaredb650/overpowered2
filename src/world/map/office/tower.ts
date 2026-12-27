/**
 * The tower: eleven real floors over the building's north-west corner (towerPlan.ts has the numbers). It is built of the same kinds
 * of member as the building under it, storey by storey, so a rocket opens a room on the ninth floor and too much of it gone from one
 * storey brings down all above that (fallingTower.ts). Outside: columns every 4 m, a band of cladding over each slab's edge, and a
 * sheet of glass in every bay.
 */
import * as THREE from 'three';
import { FACE, type Mat } from '../../kit/geo';
import { type Builder, CEILING, CLAD, CLAD_DAY, DRYWALL } from './build';
import { SKIN, T_OUT, type Rect, type Rgb, rect } from './plan';
import { STOREY, TOWER_FLOORS, towerY } from './planKit';
import { faceLooks, type Paint } from './wallLook';
import { type Facade, FACADES, BAY, bayOf, LIFT2, ROOF_DOOR, STAIR_T, TOWER, TOWER_CORE, TOWER_WALLS, WIN_T } from './towerPlan';

/** Half a column's width along the face, and how deep it stands either side of the wall's line. */
const PIER = 0.35, DEEP = T_OUT / 2;
/** A band runs from this far under a floor to the foot of its windows. */
const UNDER = STOREY - WIN_T[1];
/** Half the thickness of a band. */
const BAND = 0.2;
/** How far out of the wall's line the glass stands: near enough the face that nobody gets a foothold on the sill outside it. */
const GLASS = 0.16;

/** What every floor of the tower is open to: the lift, and the stairs but for the landing at their door. */
export const TOWER_HOLES: readonly Rect[] = [
  rect(LIFT2.x0, LIFT2.z0, LIFT2.x1, LIFT2.z1),
  rect(STAIR_T.land, STAIR_T.z0, STAIR_T.x1, STAIR_T.z1),
];

/** A box on a face of the tower: `u` along it, `d` out from the wall's line. */
function put(b: Builder, f: Facade, mat: Mat, tint: Rgb, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, bev = 0, faces?: number): void {
  const a = f.at + f.out * d0, c = f.at + f.out * d1, lo = Math.min(a, c), hi = Math.max(a, c), x = f.axis === 'x';
  const g = b.g.use(mat).tint(...tint), cu = (u0 + u1) / 2, hu = (u1 - u0) / 2, cy = (y0 + y1) / 2, hy = (y1 - y0) / 2, cd = (lo + hi) / 2, hd = (hi - lo) / 2;
  const all = faces ?? FACE.all;
  if (bev) { if (x) g.bevel(cu, cy, cd, hu, hy, hd, bev); else g.bevel(cd, cy, cu, hd, hy, hu, bev); }
  else if (x) g.slab(cu, cy, cd, hu, hy, hd, 3, all); else g.slab(cd, cy, cu, hd, hy, hu, 3, all);
  g.tint(1);
}
const outer = (f: Facade): number => (f.axis === 'x' ? (f.out > 0 ? FACE.pz : FACE.nz) : f.out > 0 ? FACE.px : FACE.nx);
const inner = (f: Facade): number => (f.axis === 'x' ? (f.out > 0 ? FACE.nz : FACE.pz) : f.out > 0 ? FACE.nx : FACE.px);
const ends = (f: Facade): number => (f.axis === 'x' ? FACE.px | FACE.nx : FACE.pz | FACE.nz);

function solid(b: Builder, f: Facade, u0: number, u1: number, y0: number, y1: number, d: number): void {
  if (f.axis === 'x') b.solid(u0, y0, f.at - d, u1, y1, f.at + d); else b.solid(f.at - d, y0, u0, f.at + d, y1, u1);
}

/** The inside of a stretch of the outside, as the rooms it looks into have it: their wall, their band, or a shaft's bare block. */
function lining(b: Builder, f: Facade, a: number, c: number, y0: number, y1: number, d: number): void {
  for (let n = 1; n <= TOWER_FLOORS + 1; n++) {
    const from = Math.max(y0, towerY(n)), to = Math.min(y1, towerY(n + 1)), rail = towerY(n) + 1.05;
    if (to - from < 0.01) continue;
    if (n > TOWER_FLOORS) { put(b, f, 'concrete', [0.55, 0.55, 0.57], a, c, from, to, -d, d, 0, inner(f)); continue; }
    for (const l of faceLooks(f.axis, f.at, -f.out, a, c, from + 0.02)) {
      const paint = (p: Paint, v0: number, v1: number) => { if (v1 - v0 > 0.01) put(b, f, p.mat, p.tint, l.from, l.to, v0, v1, -d, d, 0, inner(f)); };
      if (l.bare) { paint(l.wall, from, to); continue; }
      paint(l.dado, from, Math.min(to, rail));
      paint(l.wall, Math.max(from, rail), to);
    }
  }
}

/** Columns, bands, blind bays and glass, a storey at a time. */
function facade(b: Builder): void {
  const clad = b.day ? CLAD_DAY : CLAD, dark: Rgb = b.day ? [0.05, 0.07, 0.1] : [0.34, 0.4, 0.5], line: Rgb = [0.5, 0.54, 0.6];
  const crown = TOWER.parapet;
  for (const f of FACADES) {
    const posts = Array.from({ length: Math.round((f.to - f.from) / BAY) + 1 }, (_, i) => f.from + i * BAY);
    // On the two sides the tower stands flush with the building, its first storey starts on the building's own parapet.
    const flush = f.face === 'n' || f.face === 'w', foot = (n: number) => (n === 1 && flush ? 9.8 : towerY(n));
    for (let n = 1; n <= TOWER_FLOORS; n++) {
      const y0 = foot(n), y1 = n === TOWER_FLOORS ? crown : towerY(n + 1);
      // The corners belong to the long sides.
      for (const u of posts) {
        if (f.axis === 'z' && (u === f.from || u === f.to)) continue;
        const a = u === f.from ? u - DEEP : u - PIER, c = u === f.to ? u + DEEP : u + PIER;
        b.k.structure('mullion', () => solid(b, f, a, c, y0, y1, DEEP + SKIN), SKIN);
        // Clad outside of the glass, plastered inside of it.
        put(b, f, 'cladding', clad, a, c, y0, y1, 0, DEEP, 0, outer(f) | ends(f));
        put(b, f, 'wallPaint', DRYWALL, a, c, y0, y1, -DEEP, 0, 0, ends(f));
        lining(b, f, a, c, y0, y1, DEEP);
        if (u !== f.from && u !== f.to) put(b, f, 'steelDark', dark, u - 0.07, u + 0.07, y0, y1, DEEP, DEEP + 0.17, 0, outer(f) | ends(f));
      }
      for (let i = 0; i + 1 < posts.length; i++) {
        const mid = (posts[i]! + posts[i + 1]!) / 2, a = posts[i]! + PIER, c = posts[i + 1]! - PIER, kind = bayOf(n, f.face, mid);
        const low = towerY(n) - UNDER, sill = towerY(n) + WIN_T[0];
        // The band over this floor's edge. The first floor's stands on the roof, or is the parapet itself.
        if (n > 1 || !flush) {
          const from = n === 1 ? towerY(1) : low, to = kind === 'blind' ? towerY(n) : sill;
          if (kind !== 'door' && to > from) band(b, f, a, c, from, to, clad, line, kind !== 'blind');
        }
        if (n === TOWER_FLOORS) band(b, f, a, c, TOWER.top - UNDER, crown, clad, line, true);
        if (kind === 'blind') {
          const top = n === TOWER_FLOORS ? TOWER.top - UNDER : towerY(n + 1) - UNDER;
          b.k.structure('facade', () => solid(b, f, a, c, Math.max(y0, towerY(n)), top, BAND + SKIN), SKIN);
          put(b, f, 'cladding', dark, a, c, Math.max(y0, towerY(n)), top, -BAND, BAND, 0, outer(f));
          lining(b, f, a, c, Math.max(y0, towerY(n)), top, BAND);
          for (let k = 1; k < 4; k++) put(b, f, 'steelDark', [0.3, 0.34, 0.4], a, c, towerY(n) + k * 0.95 - 0.02, towerY(n) + k * 0.95 + 0.02, BAND, BAND + 0.03, 0, outer(f) | FACE.py | FACE.ny);
        } else if (kind === 'window') window(b, f, a, c, n === 1 && flush ? 9.86 : sill, towerY(n) + WIN_T[1]);
        else if (kind === 'gone') {
          // The frame of a window that was taken out and never sent for.
          put(b, f, 'plywood', [0.6, 0.48, 0.32], a, c, sill, sill + 0.05, -0.1, 0.12);
          for (const u of [a, c - 0.06]) put(b, f, 'plywood', [0.6, 0.48, 0.32], u, u + 0.06, sill, towerY(n) + WIN_T[1], -0.06, 0.06);
        }
      }
    }
  }
  b.wall(ROOF_DOOR, false, { mat: 'cladding', tint: clad }, 'facade');
}

/** One bay of a band: cladding outside with a bright line at its head and foot, a sill inside. */
function band(b: Builder, f: Facade, a: number, c: number, y0: number, y1: number, clad: Rgb, line: Rgb, open: boolean): void {
  b.k.structure('band', () => solid(b, f, a, c, y0, y1, BAND + SKIN), SKIN);
  put(b, f, 'cladding', clad, a, c, y0, y1, -BAND, BAND, 0, outer(f));
  lining(b, f, a, c, y0, y1, BAND);
  put(b, f, 'wallPaint', DRYWALL, a, c, y0, y1, -BAND, BAND, 0, FACE.ny);
  for (const y of [y0, y1 - 0.07]) put(b, f, 'steelDark', line, a, c, y, y + 0.07, BAND, BAND + 0.05, 0, outer(f) | FACE.py | FACE.ny);
  if (open) put(b, f, 'steel', [0.6, 0.64, 0.7], a, c, y1 - 0.02, y1 + 0.02, -BAND - 0.05, BAND + 0.05, 0, FACE.noBottom);
}

/** A sheet of glass in a slim frame, the breakable kind. */
function window(b: Builder, f: Facade, a: number, c: number, y0: number, y1: number): void {
  const trim: Rgb = [0.42, 0.46, 0.52], u = (a + c) / 2, y = (y0 + y1) / 2;
  for (const e of [a, c - 0.05]) put(b, f, 'steelDark', trim, e, e + 0.05, y0, y1, GLASS - 0.06, GLASS + 0.06, 0, FACE.sides);
  for (const e of [y0, y1 - 0.05]) put(b, f, 'steelDark', trim, a, c, e, e + 0.05, GLASS - 0.06, GLASS + 0.06, 0, FACE.py | FACE.ny | outer(f) | inner(f));
  const w = c - a - 0.1, h = y1 - y0 - 0.1, at = f.at + f.out * GLASS;
  if (f.axis === 'x') b.spec.breakable('pane', u, y, at, 0, w, h); else b.spec.breakable('pane', at, y, u, Math.PI / 2, w, h);
}

/** Two flights a storey from the lobby to the roof, a landing at the turn, treads to look at and one plane to run on. */
function stairs(b: Builder): void {
  const S = STAIR_T, { g, k } = b, z0 = S.z0 + DEEP + SKIN, z1 = S.z1 - 0.15 - SKIN, turn = S.x1 - 0.15 - SKIN, far = S.turn;
  const up = 2.3, steel: Rgb = [0.2, 0.23, 0.26];
  const lanes = [[z0, S.half - 0.05], [S.half + 0.05, z1]] as const;
  for (let s = 0; s <= TOWER_FLOORS; s++) {
    const y = STOREY * (s + 1), mid = y + up, top = y + STOREY;
    k.unit('stair', () => {
      b.solid(far, mid - 0.18, z0, turn, mid, z1);
      g.use('concrete').tint(0.72, 0.72, 0.74).slab((far + turn) / 2, mid - 0.09, (z0 + z1) / 2, (turn - far) / 2, 0.09, (z1 - z0) / 2, 2, FACE.py | FACE.ny | FACE.nx);
      g.use('plaster').tint(0.82, 0.56, 0.08).box(far + 0.03, mid + 0.003, (z0 + z1) / 2, 0.03, 0.004, (z1 - z0) / 2, FACE.py);
      g.tint(1);
    }, [new THREE.Vector3(S.x1, mid, (z0 + z1) / 2 - 1), new THREE.Vector3(S.x1, mid, (z0 + z1) / 2 + 1)]);
    for (const [i, [a, c]] of lanes.entries()) {
      const [x0, ya, x1, yb] = i ? [far, mid, S.land, top] : [S.land, y, far, mid], n = 8, cz = (a + c) / 2, hw = (c - a) / 2, dir = Math.sign(x1 - x0);
      k.unit('stair', () => {
        k.along(x0, ya, cz, x1, yb, cz, len => {
          k.collide(len / 2, -0.12, 0, len / 2, 0.12, hw, 'concrete');
          // The soffit, and a steel string down the open side.
          g.use('plaster').tint(0.66, 0.66, 0.62).slab(len / 2, -0.1, 0, len / 2, 0.1, hw, 2, FACE.ny | FACE.pz | FACE.nz);
          g.use('steelDark').tint(...steel).box(len / 2, -0.02, (i ? dir : -dir) * -hw, len / 2, 0.19, 0.03);
        });
        const run = Math.abs(x1 - x0) / n, rise = (yb - ya) / n;
        for (let j = 0; j < n; j++) {
          const x = x0 + dir * (j + 0.5) * run, h = ya + (j + 1) * rise, lead = x - dir * run / 2;
          g.use('concrete').tint(0.72, 0.72, 0.74).box(x, h - 0.03, cz, run / 2 + 0.015, 0.03, hw, FACE.py | (dir > 0 ? FACE.nx : FACE.px));
          g.box(lead + dir * 0.012, h - rise / 2, cz, 0.012, rise / 2, hw, dir > 0 ? FACE.nx : FACE.px);
          g.use('plaster').tint(0.82, 0.56, 0.08).box(lead + dir * 0.02, h + 0.002, cz, 0.03, 0.004, hw, FACE.py | (dir > 0 ? FACE.nx : FACE.px));
        }
        g.tint(1);
        const zr = i ? a : c;
        b.rail([x0, ya, zr, x1, yb, zr], 0.98);
      }, [new THREE.Vector3(x0 - dir * 0.25, ya - 0.05, cz), new THREE.Vector3(x1 + dir * 0.25, yb - 0.05, cz)]);
    }
  }
  // The edge of the last landing, up in the headhouse.
  b.rail([S.land, TOWER.top, S.z0 + 0.4, S.land, TOWER.top, S.half - 0.1], 1);
}

/** The roof: a deck, the lift's machine room and the head of the stairs, plant, and the name nobody on the plaza can miss. */
function roof(b: Builder): void {
  const { g, k } = b, T = TOWER;
  for (const [r, top] of [[LIFT2, LIFT2.top], [STAIR_T, STAIR_T.top]] as const) {
    k.structure('floor', () => b.box('concreteDark', [0.6, 0.6, 0.62], r.x0 - 0.2, top, r.z0 - 0.32, r.x1 + 0.2, top + 0.3, r.z1 + 0.3));
  }
  // The coping round the parapet, and lit lines under it and at the third points.
  for (const f of FACADES) {
    put(b, f, 'steelDark', [0.7, 0.7, 0.7], f.from - DEEP - 0.06, f.to + DEEP + 0.06, T.parapet, T.parapet + 0.1, -DEEP - 0.06, DEEP + 0.06, 0.02);
    for (const h of [T.parapet - 0.4, towerY(8) - UNDER - 0.02, towerY(4) - UNDER - 0.02]) put(b, f, 'neonTeal', [1, 1, 1], f.from, f.to, h - 0.025, h + 0.025, BAND + 0.04, BAND + 0.07, 0, outer(f));
  }
  // A mast with a red light on the machine room.
  k.unit('post', () => {
    b.solid(-16.1, LIFT2.top + 0.3, -16.1, -15.9, LIFT2.top + 6, -15.9, 'metal', false);
    g.use('steelDark').tint(0.6).cyl(-16, LIFT2.top + 0.3, -16, -16, LIFT2.top + 6, -16, 0.09, 0.05, 8);
    for (let i = 1; i < 5; i++) g.box(-16, LIFT2.top + 0.4 + i * 1.1, -16, 0.4 - i * 0.05, 0.025, 0.025);
    g.use('emissiveRed').tint(1).box(-16, LIFT2.top + 6.1, -16, 0.1, 0.1, 0.1);
    g.tint(1);
  });
}

export function authorTower(b: Builder): void {
  const T = TOWER, whole = rect(T.x0, T.z0, T.x1, T.z1);
  for (let n = 2; n <= TOWER_FLOORS + 1; n++) {
    const y = towerY(n);
    b.slab(whole, y - 0.4, y, TOWER_HOLES, CEILING, n > TOWER_FLOORS ? { mat: 'concreteDark', tint: b.day ? [0.6, 0.62, 0.65] : [0.42, 0.44, 0.46] } : undefined, 'concreteDark', 'ceilTile', 'floor', 6);
  }
  // No way up it but the ways there are: nothing of the face is a wall to climb.
  b.k.noClimb(() => facade(b));
  for (const w of TOWER_CORE) b.wall(w, false, undefined, 'core');
  for (const w of TOWER_WALLS) if (!w.glass) b.wall(w);
  stairs(b);
  roof(b);
  // The dice the old glass front threw for its lit windows are still thrown: what is placed after them stays where it was.
  for (let i = 2; i < 14; i++) { for (let x = 0; x < 14; x++) if (b.k.rng() <= 0.22) b.k.rng(); for (let z = 0; z < 6; z++) b.k.rng(); }
}
