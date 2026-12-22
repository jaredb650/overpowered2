/**
 * The Vat Gallery and the Cracked Vat Wing (plan.ts: `link`, `gallery`, `cross`, `wing`).
 *
 *   GALLERY  a link out of the Receiving Hall, then a 6 m walkway north between two banks of glass. Behind the glass the
 *            bays are full of tubes with something hanging in each, lit from behind in cyan and from under in sodium.
 *            Lamps mark the voice cue and the cache. The glass admits light and seals the bays.
 *   WING     62 m by 42 m and 10 m tall. Six cracked vats, 8 m across and 4.6 m tall, linked by service bridges.
 *            Filtration catwalks 4.5 m up: a spine east to west, two spurs across it, a stair at each end of the spine.
 *
 */
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import { glow } from '../../kit/glow';
import type { Kit } from '../../kit/kit';
import { plume } from '../../kit/plume';
import { machine, pipe } from '../../kit/props';
import { inRoom } from '../../kit/rooms';
import { clone, WET } from '../../kit/remains';
import type { MapSpec } from '../spec';
import { breachYaw, PANE, worksScenery } from './breachGlass';
import { BREACH_VATS, CATWALKS, CEIL, GALLERY, GATES, HANG, LV, SPACES, SUMP_WORKS_PLACES, SUMP_WORKS_RACKS, WING } from './plan';
import { BLOOD, drips, FILL, GREASE, lamp, lid, mark, portal, RUST_RUN, sign, slabFloor, stain, VAT_CYAN, wall } from './shell';

const F = LV.floor;
/** Its own stream: the kit's also places things that have colliders. */
let rng = mulberry32(0);
const space = (id: string) => SPACES.find(s => s.id === id)!;
const LINK = space('link'), GAL = space('gallery'), CROSS = space('cross'), LOCK = space('shaftlock');
const W = GALLERY.walk, L = GALLERY.left, R = GALLERY.right;
/** Where the hall's east wall ends and the link's floor begins. */
const LINK_X0 = LINK.x0 + 1;
/** The wing's east wall is centred on the bulkhead and 1.2 m thick. */
const WING_EAST = WING.x1 + 0.6;

// ------------------------------------------------------------------------------------------------
// The gallery
// ------------------------------------------------------------------------------------------------

/** A bank of glass: sill, head, mullions and panes. One collider that stops a body and a bullet and no light. */
function glassWall(k: Kit, x: number, z0: number, z1: number, walk: 1 | -1): void {
  const g = k.geo;
  const top = CEIL.gallery, sill = 0.5, head = 4.2;
  const zm = (z0 + z1) / 2, len = z1 - z0;
  k.collide(x, F + top / 2, zm, 0.12, top / 2, len / 2, 'glass', false);
  g.use('steelDark').tint(0.3, 0.34, 0.4);
  g.bevel(x, F + sill / 2, zm, 0.2, sill / 2, len / 2, 0.04);
  g.bevel(x, F + (head + top) / 2, zm, 0.2, (top - head) / 2, len / 2, 0.04);
  const n = Math.max(1, Math.round(len / 3.7));
  g.use('steel').tint(0.44, 0.5, 0.56);
  for (let i = 0; i <= n; i++) g.bevel(x, F + (sill + head) / 2, z0 + (len * i) / n, 0.09, (head - sill) / 2, 0.07, 0.02);
  g.use('glass').tint(0.6, 0.95, 1).box(x, F + (sill + head) / 2, zm, 0.03, (head - sill) / 2, len / 2, FACE.px | FACE.nx);
  glow(k, 0.12, 0.85, 1.1).box(x + walk * 0.215, F + sill - 0.1, zm, 0.012, 0.012, len / 2 - 0.1, walk > 0 ? FACE.px : FACE.nx);
  g.tint(1);
}

/**
 * One vat tube: a plinth, a glass column of lit fluid, a cap fed from the roof, and one of the player's own print-run hung in
 * it, goggles on. There is one in every tube, on both banks: the squad says so. `walk` is the way to the walkway along X;
 * every one of them faces that way.
 */
function vatTube(k: Kit, x: number, z: number, walk: 1 | -1, far = false): void {
  const g = k.geo, seg = far ? 10 : 14;
  const h = HANG.vatTop;
  g.use('steelDark').tint(0.6, 0.68, 0.78);
  g.lathe([1.2, 0, 1.2, 0.32, 1.0, 0.5], x, F, z, seg, false);
  g.lathe([1.0, h - 0.6, 1.2, h - 0.46, 1.2, h], x, F, z, seg, false);
  g.cyl(x, F + h, z, x, F + CEIL.gallery, z, 0.16, 0.16, 6, false, false);
  g.use('steel').tint(0.7, 0.78, 0.86);
  for (const v of [0.52, h - 0.64]) g.lathe([0.95, v, 1.0, v + 0.03, 0.95, v + 0.06], x, F, z, seg, false);
  // The fluid, lit from under: the back half of the column only, so the figure stands dark against it.
  const lit = 0.75 + rng() * 0.4, away = Math.atan2(0, -walk);
  for (const [v0, v1, t] of [[0.5, 1.1, 0.42], [1.1, 1.9, 0.26], [1.9, 2.8, 0.15], [2.8, h - 0.6, 0.07]] as const) {
    const f = glow(k, t * lit * 0.14, t * lit * 0.78, t * lit);
    for (let i = 0; i < 8; i++) {
      const a0 = away - 1.5 + i * 0.375, a1 = a0 + 0.375, R0 = 0.88;
      f.quad(x + Math.cos(a1) * R0, F + v0, z + Math.sin(a1) * R0, x + Math.cos(a0) * R0, F + v0, z + Math.sin(a0) * R0, x + Math.cos(a0) * R0, F + v1, z + Math.sin(a0) * R0, x + Math.cos(a1) * R0, F + v1, z + Math.sin(a1) * R0);
      f.quad(x + Math.cos(a0) * R0, F + v0, z + Math.sin(a0) * R0, x + Math.cos(a1) * R0, F + v0, z + Math.sin(a1) * R0, x + Math.cos(a1) * R0, F + v1, z + Math.sin(a1) * R0, x + Math.cos(a0) * R0, F + v1, z + Math.sin(a0) * R0);
    }
  }
  glow(k, 0.3, 0.9, 1).lathe([0.86, 0.505, 0.01, 0.505], x, F, z, 12, false);
  g.use('glass').tint(0.5, 0.95, 1).lathe([0.92, 0.5, 0.92, h - 0.6], x, F, z, seg, false);
  // Bubbles going up past it.
  for (let i = 0; i < 5; i++) {
    const a = rng() * 6.28, d = 0.35 + rng() * 0.4;
    k.push(x + Math.cos(a) * d, F + 0.8 + rng() * 2.9, z + Math.sin(a) * d, a);
    glow(k, 0.4, 1.2, 1.4).box(0, 0, 0, 0.012, 0.012, 0.012, FACE.sides);
    k.pop();
  }

  const lift = F + 0.95 + rng() * 0.4, yaw = (walk * Math.PI) / 2 + (rng() - 0.5) * 0.7;
  const bad = rng();
  clone(inRoom(k, 'gallery'), x, lift, z, yaw, { rng, goggles: 1, suit: [0.3, 0.33, 0.38], missing: bad < 0.12 ? 1 : bad < 0.2 ? 2 : 0, far });
  // The feed goes in at the back of the helmet.
  g.use('rubber').tint(0.2).tube([x, lift + 1.8, z, x - walk * 0.18, lift + 2.15, z, x, F + h - 0.6, z], 0.034, 5);
  g.tint(1);
}

/** A bay of tubes behind its glass: two staggered rows, a lit panel on the back wall behind each, pipes under the roof. */
function bay(k: Kit, x0: number, x1: number, z0: number, z1: number, glassX: number): void {
  const g = k.geo;
  // The walkway is on the glass side: `walk` is the way to it from inside the bay.
  const walk: 1 | -1 = glassX === x1 ? 1 : -1;
  const back = walk > 0 ? x0 : x1;
  const near = glassX - walk * 2.2, far = back + walk * 2.3;
  const a = z0 + 2.6, b = z1 - 2.6;
  const n = Math.round((b - a) / 4.4);
  const step = (b - a) / n;
  for (let i = 0; i <= n; i++) {
    const z = a + i * step;
    vatTube(k, near, z, walk);
    if (i < n) vatTube(k, far, z + step / 2, walk, true);
    // A tall, dim panel on the back wall behind every near tube.
    glow(k, 0.012, 0.07, 0.09).box(back + walk * 0.03, F + 2.4, z, 0.01, 1.6, 0.45, walk > 0 ? FACE.px : FACE.nx);
    g.use('steelDark').tint(0.26, 0.3, 0.36);
    for (const e of [1, -1]) g.box(back + walk * 0.05, F + 2.4, z + e * 0.5, 0.05, 1.7, 0.05, FACE.all);
  }
  glow(k, 0.02, 0.2, 0.26).box(back + walk * 0.03, F + 0.12, (z0 + z1) / 2, 0.01, 0.035, (z1 - z0) / 2 - 0.6, walk > 0 ? FACE.px : FACE.nx);
  g.tint(1);
  for (const px of [near, far]) pipe(k, [px, F + CEIL.gallery - 0.2, z0 + 0.6, px, F + CEIL.gallery - 0.2, z1 - 0.6], 0.1, 'steel', 6);
  // Cold cyan through the middle of the bay; it spills through the glass onto the walkway.
  const mid = (x0 + x1) / 2;
  const lights = Math.round((z1 - z0) / 9.2);
  for (let i = 0; i < lights; i++) k.light(mid, F + 2.7, z0 + ((i + 0.5) * (z1 - z0)) / lights, VAT_CYAN, 34, 13);
}

function gallery(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const top = F + CEIL.gallery, y1 = top + 1;
  const dark = [0.72, 0.78, 0.86] as const, wet = [0.5, 0.56, 0.64] as const;
  slabFloor(k, 'tile', dark, LINK_X0, LINK.z0 - 1, W.x0, LINK.z1 + 1, F);
  slabFloor(k, 'tile', dark, W.x0, GAL.z0 - 1, W.x1, LINK.z1 + 1, F);
  slabFloor(k, 'tile', dark, WING_EAST, CROSS.z0 - 1, W.x0, CROSS.z1 + 1, F);
  slabFloor(k, 'concreteDark', wet, L.x0 - 1, L.z0 - 1, L.x1, L.z1 + 1, F);
  slabFloor(k, 'concreteDark', wet, R.x0, R.z0 - 1, R.x1 + 1, R.z1 + 1, F);
  const roof = [0.24, 0.28, 0.34] as const;
  lid(k, LINK_X0, LINK.z0 - 4, R.x1 + 1.5, LINK.z1 + 1.5, top, roof);
  lid(k, L.x0 - 1, GAL.z0 - 1.5, R.x1 + 1.5, LINK.z0 - 4, top, roof);
  lid(k, WING_EAST, CROSS.z0 - 1.5, L.x0 - 1, CROSS.z1 + 1, top, roof);

  const wx = { axis: 'x', thick: 1, y0: F, y1 } as const, wz = { axis: 'z', thick: 1, y0: F, y1 } as const;
  // Link and the south end of the walkway.
  wall(k, spec, { ...wx, at: LINK.z0 - 0.5, from: LINK_X0, to: W.x0, hi: 'gallery' });
  wall(k, spec, { ...wx, at: LINK.z1 + 0.5, from: LINK_X0, to: W.x1 + 1, lo: 'gallery' });
  wall(k, spec, { ...wz, at: W.x1 + 0.5, from: R.z1, to: LINK.z1 + 1, lo: 'gallery' });
  wall(k, spec, { ...wz, at: W.x0 - 0.5, from: L.z1, to: LINK.z0, hi: 'gallery' });
  // North end, and the turn west to the bulkhead.
  wall(k, spec, { ...wz, at: W.x0 - 0.5, from: CROSS.z1, to: L.z0, hi: 'gallery' });
  wall(k, spec, { ...wx, at: CROSS.z1 + 0.5, from: WING_EAST, to: W.x0, lo: 'gallery' });
  wall(k, spec, { ...wz, at: W.x1 + 0.5, from: GAL.z0 - 1, to: R.z0, lo: 'gallery' });
  wall(k, spec, { ...wx, at: GAL.z0 - 0.5, from: WING_EAST, to: W.x1 + 1, hi: 'gallery' });
  // The two bays: a back wall and two ends each.
  wall(k, spec, { ...wz, at: L.x0 - 0.5, from: L.z0 - 1, to: L.z1 + 1, hi: 'bay' });
  wall(k, spec, { ...wx, at: L.z1 + 0.5, from: L.x0, to: L.x1, lo: 'bay' });
  wall(k, spec, { ...wx, at: L.z0 - 0.5, from: L.x0, to: L.x1, hi: 'bay' });
  wall(k, spec, { ...wz, at: R.x1 + 0.5, from: R.z0 - 1, to: R.z1 + 1, lo: 'bay' });
  wall(k, spec, { ...wx, at: R.z1 + 0.5, from: R.x0, to: R.x1 + 1, lo: 'bay' });
  wall(k, spec, { ...wx, at: R.z0 - 0.5, from: R.x0, to: R.x1 + 1, hi: 'bay' });

  glassWall(k, L.glassX, L.z0, L.z1, 1);
  glassWall(k, R.glassX, R.z0, R.z1, -1);
  bay(k, L.x0, L.x1, L.z0, L.z1, L.glassX);
  bay(k, R.x0, R.x1, R.z0, R.z1, R.glassX);

  // The walkway: cyan guide marks down each edge, a grating down the middle, ribs across the roof.
  // Broken into dashes: it leads the eye north and leaves the floor to the light from the tubes.
  const dash = glow(k, 0.12, 0.8, 1);
  for (const x of [W.x0 + 0.35, W.x1 - 0.35]) for (let z = W.z1 - 1.2; z > W.z0 + 1; z -= 2.4) dash.box(x, F + 0.014, z, 0.03, 0.001, 0.4, FACE.py);
  mark(k, 'grate', 0.5, (W.x0 + W.x1) / 2 - 0.5, W.z0 + 1, (W.x0 + W.x1) / 2 + 0.5, W.z1 - 1, F + 0.011);
  g.use('steelDark').tint(0.2, 0.23, 0.28);
  for (let z = W.z0 + 2.5; z < W.z1 - 1; z += 4.9) g.bevel((W.x0 + W.x1) / 2, top - 0.12, z, (W.x1 - W.x0) / 2, 0.12, 0.1, 0.03);
  g.tint(1);

  // The Remainder's voice: a cluster of horns under the roof half way along.
  const voice = SUMP_WORKS_PLACES.remainderVoice.at;
  g.use('steelDark').tint(0.3).bevel(voice[0], top - 0.2, voice[2], 0.3, 0.2, 0.3, 0.05);
  g.use('steel').tint(0.4, 0.44, 0.5);
  for (const s of [1, -1]) g.cyl(voice[0], top - 0.34, voice[2] + s * 0.25, voice[0], top - 0.62, voice[2] + s * 0.85, 0.1, 0.3, 10, false, false);
  g.cyl(voice[0], top - 0.4, voice[2], voice[0], top - 0.72, voice[2], 0.1, 0.26, 10, false, false);
  g.tint(1);

  // The resupply cache: a backboard on the east wall behind where the rack stands, and a box painted round it.
  const rack = SUMP_WORKS_RACKS.rack_vat_resupply.at;
  k.push(W.x1 - 0.03, F, rack[2], -Math.PI / 2);
  g.use('steelDark').tint(0.32, 0.36, 0.42).bevel(0, 1.35, 0.04, 1.3, 1.05, 0.04, 0.02);
  g.use('steel').tint(0.46, 0.5, 0.56);
  for (const v of [0.75, 1.5]) g.bevel(0, v, 0.2, 1.2, 0.025, 0.16, 0.01);
  g.tint(1).use('emissiveCyan').box(0, 2.46, 0.09, 1.1, 0.015, 0.012, FACE.pz | FACE.ny);
  k.pop();
  sign(k, 'SUPPLY', W.x1 - 0.13, F + 2.95, rack[2], -Math.PI / 2, 1.8);
  for (const [a, b, c, d] of [[-1.6, -1.6, 1.6, -1.5], [-1.6, 1.5, 1.6, 1.6], [-1.6, -1.6, -1.5, 1.6]] as const) {
    mark(k, 'hazard', 0.8, rack[0] + a - 0.2, rack[2] + b, rack[0] + c - 0.2, rack[2] + d, F + 0.012);
  }

  sign(k, 'NO LOITERING', (LINK_X0 + W.x0) / 2, F + 3.1, LINK.z0 + 0.13, 0, 3);
  sign(k, 'RECORDS', (WING_EAST + W.x0) / 2 + 1, F + 3.1, CROSS.z1 - 0.13, Math.PI, 2.4);
  // Emergency pool against the glass at the PA, then a cold cache light at the turn.
  lamp(k, voice[0], top - 0.34, voice[2] - 1.4, 0, 1.6, 'red', 7, 5);
  lamp(k, rack[0], top - 0.22, rack[2], Math.PI / 2, 2.6, 'white', 18, 10);
  lamp(k, (LINK_X0 + W.x0) / 2, top - 0.2, (LINK.z0 + LINK.z1) / 2, 0, 1.6, 'white', 30, 12);
  lamp(k, (WING_EAST + W.x0) / 2, top - 0.2, (CROSS.z0 + CROSS.z1) / 2, 0, 1.6, 'sodium', 16, 9);
  for (let z = W.z1 - 9; z > W.z0 + 8; z -= 9.5) k.light((W.x0 + W.x1) / 2, top - 0.5, z, 0x9fd6e2, 17, 9);
  // Something in the tubes has been hitting the glass: palm smears at head height, and where they ran.
  for (const [x, yaw, zc] of [[W.x0 + 0.05, Math.PI / 2, -31], [W.x1 - 0.05, -Math.PI / 2, -35]] as const) {
    k.push(x, 0, zc, yaw);
    for (let i = 0; i < 7; i++) {
      const u = -15 + i * 5 + rng() * 2.5, v = 1.5 + rng() * 0.5;
      g.use('paintRed').tint(...BLOOD).box(u, v, 0.02, 0.05, 0.055, 0.001, FACE.pz);
      for (let f = 0; f < 4; f++) g.box(u - 0.045 + f * 0.03, v + 0.1 + (f === 0 || f === 3 ? -0.015 : 0), 0.02, 0.009, 0.045, 0.001, FACE.pz);
      g.quad(u - 0.03, v - 0.5 - rng() * 0.5, 0.02, u - 0.01, v - 0.5, 0.02, u + 0.04, v - 0.05, 0.02, u - 0.04, v - 0.05, 0.02);
    }
    k.pop();
  }
  drips(k, rng, LINK_X0 + 5, LINK.z1, Math.PI, 9, F + 0.4, F + 4.2, 14, RUST_RUN);
  drips(k, rng, (WING_EAST + W.x0) / 2, CROSS.z0, 0, 11, F + 0.4, F + 4.4, 18, RUST_RUN);
  for (let i = 0; i < 14; i++) stain(k, rng, W.x0 + 0.8 + rng() * 4.4, F, W.z0 + 3 + rng() * 54, 0.3 + rng() * 0.8, i % 4 ? GREASE : BLOOD, 1.4, rng() * 3);
  g.tint(1);
}

// ------------------------------------------------------------------------------------------------
// The wing
// ------------------------------------------------------------------------------------------------

/** What is left standing when a front goes: teeth of glass all round the frame. In the vat's frame, +Z out of the window. */
function brokenRim(k: Kit, r: number): void {
  const g = k.geo, { half, y0, y1 } = PANE, d = r - 0.03;
  const at = (a: number, y: number) => [Math.sin(a) * d, y, Math.cos(a) * d] as const;
  const tooth = (a0: number, b0: number, a1: number, b1: number, a2: number, b2: number) => {
    const p = at(a0, b0), q = at(a1, b1), t = at(a2, b2);
    // The pane is thick: pale on its face, a line of light along the break.
    g.use('steel').tint(0.2, 0.36, 0.4);
    g.tri(...p, ...q, ...t); g.tri(...t, ...q, ...p);
    const edge = glow(k, 0.04, 0.2, 0.24);
    for (const e of [p, q]) {
      const nx = t[0] - e[0], ny = t[1] - e[1], l = Math.hypot(nx, ny, t[2] - e[2]) || 1, wx = (-ny / l) * 0.014, wy = (nx / l) * 0.014;
      edge.quad(e[0] - wx, e[1] - wy, e[2] + 0.006, t[0] - wx, t[1] - wy, t[2] + 0.006, t[0] + wx, t[1] + wy, t[2] + 0.006, e[0] + wx, e[1] + wy, e[2] + 0.006);
      edge.quad(e[0] + wx, e[1] + wy, e[2] + 0.006, t[0] + wx, t[1] + wy, t[2] + 0.006, t[0] - wx, t[1] - wy, t[2] + 0.006, e[0] - wx, e[1] - wy, e[2] + 0.006);
    }
  };
  const n = 13;
  for (let i = 0; i < n; i++) {
    const a0 = -half + (i / n) * 2 * half, a1 = -half + ((i + 1) / n) * 2 * half, m = a0 + (a1 - a0) * (0.2 + rng() * 0.6);
    tooth(a0, y0, a1, y0, m, y0 + 0.16 + rng() * rng() * 0.95);
    tooth(a1, y1, a0, y1, m, y1 - 0.14 - rng() * rng() * 0.8);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const v0 = y0 + (i / 6) * (y1 - y0), v1 = y0 + ((i + 1) / 6) * (y1 - y0);
    tooth(s * half, s > 0 ? v0 : v1, s * half, s > 0 ? v1 : v0, s * (half - 0.05 - rng() * rng() * 0.26), v0 + (v1 - v0) * (0.2 + rng() * 0.6));
  }
}

function vat(k: Kit, spec: MapSpec, v: (typeof BREACH_VATS)[number], index: number): void {
  const g = k.geo;
  const [x, y, z] = v.centre;
  const r = v.radius, h = HANG.vatTop, { half, y0, y1 } = PANE;
  const yaw = breachYaw(index);
  // A lathe starts at local +X and turns toward +Z; the window is centred on local +Z.
  const w0 = Math.PI / 2 + half, w1 = Math.PI / 2 - half + Math.PI * 2;
  k.push(x, y, z, yaw);
  const shell = [0.66, 0.75, 0.85] as const;
  g.use('panel').tint(...shell);
  g.lathe([r + 0.35, 0, r + 0.35, 0.5, r, y0], 0, 0, 0, 32, false);
  g.lathe([r, y1, r, h - 0.35, r - 0.4, h], 0, 0, 0, 32, false);
  g.lathe([r, y0, r, y1], 0, 0, 0, 24, false, w0, w1);
  g.use('steelDark').tint(0.6, 0.68, 0.78).lathe([r - 0.4, h, 0.01, h], 0, 0, 0, 24, false);
  for (const b of [1.7, 3.1]) g.lathe([r, b - 0.12, r + 0.1, b - 0.08, r + 0.1, b + 0.08, r, b + 0.12], 0, 0, 0, 24, false, w0, w1);
  // Staves up the steel side, and a heavy frame round the window with bolts through it.
  for (let i = 1; i < 9; i++) {
    const a = w0 + ((w1 - w0) * i) / 9;
    k.push(Math.cos(a) * r, 0, Math.sin(a) * r, Math.PI / 2 - a);
    g.box(0, (y0 + y1) / 2, 0.05, 0.09, (y1 - y0) / 2, 0.05, FACE.sides);
    k.pop();
  }
  g.use('steelDark').tint(0.78, 0.86, 0.96);
  for (const v0 of [y0, y1]) g.lathe([r - 0.05, v0 - 0.12, r + 0.16, v0 - 0.1, r + 0.16, v0 + 0.1, r - 0.05, v0 + 0.12], 0, 0, 0, 18, false, Math.PI / 2 - half - 0.05, Math.PI / 2 + half + 0.05);
  for (const s of [-1, 1]) {
    k.push(Math.sin(s * half) * r, 0, Math.cos(s * half) * r, s * half);
    g.bevel(0, (y0 + y1) / 2, 0.04, 0.12, (y1 - y0) / 2 + 0.12, 0.13, 0.03);
    g.use('steel').tint(0.9);
    for (let u = y0 + 0.2; u < y1; u += 0.42) g.cyl(0, u, 0.16, 0, u, 0.2, 0.035, 0.03, 6, false, true);
    g.use('steelDark').tint(0.78, 0.86, 0.96);
    k.pop();
  }
  // The empty drum behind the glass: its far wall, its floor, a tide mark, cut feed hoses. Seen once the front has gone.
  const back = r - 2.05, wide = r * Math.sin(half) * 1.05;
  g.use('steelDark').tint(0.3, 0.38, 0.42).box(0, (y0 + y1) / 2, back, wide, (y1 - y0) / 2, 0.02, FACE.pz);
  g.use('rubber').tint(0.08, 0.16, 0.18).box(0, y0 + 0.5, back + 0.024, wide, 0.5, 0.001, FACE.pz);
  for (const s of [-1, 1]) g.quad(s * wide, y0, s > 0 ? back : r, s * wide, y0, s > 0 ? r : back, s * wide, y1, s > 0 ? r : back, s * wide, y1, s > 0 ? back : r);
  g.box(0, y0 + 0.01, (back + r) / 2, wide, 0.01, (r - back) / 2, FACE.py);
  g.box(0, y1 - 0.01, (back + r) / 2, wide, 0.01, (r - back) / 2, FACE.ny);
  g.use('rubber').tint(0.16);
  for (const u of [-1.5, 0.1, 1.35]) g.tube([u, y1, back + 0.6, u + 0.1, y1 - 0.7, back + 0.75, u - 0.12, y1 - 1.3, back + 0.7], 0.035, 5);
  brokenRim(k, r);
  // It has been leaking for a while: runs from the sill, and a pool out toward the aisle with the light in it.
  for (let i = 0; i < 7; i++) {
    const a = (rng() - 0.5) * 1.3, u = Math.sin(a) * (r + 0.37), d = Math.cos(a) * (r + 0.37), w = 0.02 + rng() * 0.03;
    k.push(u, 0, d, a);
    glow(k, 0.03, 0.26, 0.32).quad(-w, 0.02, 0, w, 0.02, 0, w * 0.6, 0.5, 0, -w * 0.6, 0.5, 0);
    k.pop();
  }
  for (let i = 0; i < 4; i++) stain(k, rng, (rng() - 0.5) * 2.6, 0, r + 1 + rng() * 1.1, 0.7 + rng() * 0.7, WET.fluid, 1.4, rng() * 3);
  k.light(0, 2.1, r + 1.2, VAT_CYAN, 24, 7.5);
  k.pop();

  g.use('hazard').tint(0.8).lathe([r + 1.1, 0.012, r + 0.4, 0.012], x, y, z, 24, false);
  // Lid: a manway, and the riser up to the main under the roof.
  g.use('steelDark').tint(0.36, 0.4, 0.46).cyl(x - 1.3, y + h, z, x - 1.3, y + h + 0.14, z, 0.75, 0.75, 12, false, true);
  g.use('steel').tint(0.5, 0.55, 0.6).cyl(x - 1.3, y + h + 0.14, z, x - 1.3, y + h + 0.2, z, 0.2, 0.2, 8, false, true);
  const riser = F + WING.ceil - 1.2;
  g.use('steel').tint(0.46, 0.5, 0.56).cyl(x + 1.6, y + h, z, x + 1.6, riser, z, 0.2, 0.2, 8, false, false);
  g.use('steelDark').tint(0.36, 0.4, 0.46).cyl(x + 1.6, y + h, z, x + 1.6, y + h + 0.1, z, 0.34, 0.34, 8, false, true);
  g.tint(1);
  k.collide(x + 1.6, (y + h + riser) / 2, z, 0.2, (riser - y - h) / 2, 0.2, 'metal', false);
  // A triangle shell leaves a navigable room inside. Fill it with a solid Rapier
  // cylinder, keeping the light occluder within the vessel's steel skin.
  const core = r / Math.SQRT2;
  k.collide(x, y + h / 2, z, core, h / 2, core, 'metal').setShape(new k.physics.R.Cylinder(h / 2, r + 0.06));
  spec.plan?.blocks.push({ x0: x - r, z0: z - r, x1: x + r, z1: z + r });
}

function catwalks(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const y = F + LV.catwalk, hang = y + 4.06;
  const by = (id: string) => CATWALKS.find(c => c.id === id)!;
  const spine = by('spine'), spurs = [by('spur_east'), by('spur_west')];
  const zc = (spine.z0 + spine.z1) / 2;
  const deck = (x0: number, z0: number, x1: number, z1: number) => spec.plan?.decks.push({ x0, z0, x1, z1 });

  k.catwalk(spine.x0, zc, spine.x1, zc, y, spine.z1 - spine.z0, 'none', true);
  deck(spine.x0, spine.z0, spine.x1, spine.z1);
  for (const z of [spine.z0, spine.z1]) k.beam(spine.x0, hang, z, spine.x1, hang, z, 0.06, 0.06, 'steelDark');
  // Rails along the spine, broken where a spur crosses.
  const cuts = [spine.x0, ...spurs.map(s => [s.x0, s.x1]).sort((a, b) => a[0]! - b[0]!).flat(), spine.x1];
  for (const z of [spine.z0, spine.z1]) for (let i = 0; i < cuts.length; i += 2) k.rail([cuts[i]!, y, z, cuts[i + 1]!, y, z]);

  for (const s of spurs) {
    const xc = (s.x0 + s.x1) / 2, w = s.x1 - s.x0;
    for (const [a, b] of [[s.z0, spine.z0], [spine.z1, s.z1]] as const) {
      // Each outer loop crosses the round lids. Break the railing on both
      // sides here so the approach to the spine can be flanked from above.
      const turn = a === s.z0 ? -57.4 : -32.6;
      k.catwalk(xc, a, xc, b, y, w, 'none');
      for (const edge of [s.x0, s.x1]) {
        k.rail([edge, y, a, edge, y, turn - 1.2]);
        k.rail([edge, y, turn + 1.2, edge, y, b]);
      }
      for (const side of [-1, 1]) {
        const from = xc + side * w / 2, to = from + side * 5.4;
        k.catwalk(from, turn, to, turn, y, 2.4, 'both');
        deck(Math.min(from, to), turn - 1.2, Math.max(from, to), turn + 1.2);
        g.use('emissiveCyan').tint(0.92).box(from, y + 0.018, turn, 0.05, 0.01, 1.15, FACE.py);
      }
      for (const x of [s.x0, s.x1]) k.beam(x, hang, a, x, hang, b, 0.06, 0.06, 'steelDark');
    }
    for (const z of [s.z0, s.z1]) k.rail([s.x0, y, z, s.x1, y, z]);
    deck(s.x0, s.z0, s.x1, s.z1);
  }

  // A landing at each end of the spine and a flight down from it: south at the east end, north at the west. Both run
  // right up to the wall beside them: a gap there is a slot a body falls into and cannot leave.
  for (const [id, dir] of [['stair_east', 1], ['stair_west', -1]] as const) {
    const s = by(id);
    const outer = dir > 0 ? s.x1 : s.x0, inner = dir > 0 ? s.x0 : s.x1;
    const xc = (inner + outer) / 2, w = Math.abs(outer - inner);
    k.catwalk(inner, zc, outer, zc, y, spine.z1 - spine.z0, 'none', false);
    const head = dir > 0 ? spine.z1 : spine.z0, back = dir > 0 ? spine.z0 : spine.z1;
    k.rail([outer, y, back, outer, y, head]);
    // Facing the head of the flight, a mesh guard instead of a rail: whoever comes up the stair at a run stops on the
    // landing and does not sail over its far side.
    g.use('grate').tint(0.55).slab(xc, y + 1.1, back, w / 2, 1.1, 0.01, 3, FACE.pz | FACE.nz);
    g.use('steelDark').tint(0.4).bevel(xc, y + 2.2, back, w / 2, 0.05, 0.05, 0.02);
    for (const x of [inner, outer]) g.bevel(x, y + 1.1, back, 0.05, 1.1, 0.05, 0.02);
    g.tint(1);
    k.collide(xc, y + 1.1, back, w / 2, 1.1, 0.04, 'grate', false);
    const run = Math.abs(head - (dir > 0 ? s.z1 : s.z0));
    k.stairs(xc, head, y, xc, head + dir * run, F, w, 'steel', true);
    deck(Math.min(inner, outer), Math.min(back, head + dir * run), Math.max(inner, outer), Math.max(back, head + dir * run));
    // The landing stands off the wall on two struts.
    for (const z of [spine.z0 + 0.3, spine.z1 - 0.3]) k.beam(inner, y - 0.24, z, outer, y - 2.2, z, 0.05, 0.06, 'steelDark');
    g.use('hazard').tint(0.8).box(xc, y + 0.004, head - dir * 0.1, w / 2, 0.004, 0.1, FACE.py);
    mark(k, 'hazard', 0.8, Math.min(inner, outer), head + dir * (run + 0.2) - 0.15, Math.max(inner, outer), head + dir * (run + 0.2) + 0.15, F + 0.012);
  }
  g.tint(1);
}

function wing(k: Kit, spec: MapSpec): void {
  const { x0, x1, z0, z1 } = WING;
  const top = F + WING.ceil, y1 = top + 1;
  slabFloor(k, 'concrete', [0.8, 0.86, 0.94], x0 - 0.5, z0 - 1, WING_EAST, z1 + 1, F);
  wall(k, spec, { axis: 'x', at: z0 - 0.5, thick: 1, from: x0 - 0.5, to: WING_EAST, y0: F, y1, hi: 'works' });
  wall(k, spec, { axis: 'x', at: z1 + 0.5, thick: 1, from: x0 - 0.5, to: WING_EAST, y0: F, y1, lo: 'works' });

  // East wall, centred on the gallery's bulkhead (G5); west wall, centred on the shaft lock (G6).
  const bulkhead = portal(k, spec, GATES.galleryBulkhead, { lo: x1 - 0.85, hi: x1 + 0.85, sign: 'GATE 5' });
  const east = { axis: 'z', at: x1, thick: 1.2, y0: F, y1, lo: 'works' } as const;
  wall(k, spec, { ...east, from: z0 - 1, to: CROSS.z0 });
  wall(k, spec, { ...east, from: CROSS.z0, to: CROSS.z1, hi: 'gallery', hiClip: [F, F + CEIL.gallery], holes: [bulkhead] });
  wall(k, spec, { ...east, from: CROSS.z1, to: z1 + 1 });
  const lock = portal(k, spec, GATES.shaftLock, { lo: x0 - 0.75, hi: x0 + 0.75, sign: 'GATE 6' });
  const west = { axis: 'z', at: x0, thick: 1, y0: F, y1, hi: 'works' } as const;
  wall(k, spec, { ...west, from: z0 - 1, to: LOCK.z0 });
  wall(k, spec, { ...west, from: LOCK.z0, to: LOCK.z1, lo: 'steel', loClip: [F, F + CEIL.airlock], holes: [lock] });
  wall(k, spec, { ...west, from: LOCK.z1, to: z1 + 1 });
  lid(k, x0 - 0.5, z0 - 1, WING_EAST, z1 + 1, top, [0.16, 0.19, 0.24]);

  BREACH_VATS.forEach((v, i) => vat(k, spec, v, i));
  catwalks(k, spec);

  // Roof: four trusses across, a main over each row of vats with the risers into it, a cross main between them.
  for (const tx of [-26, -8.5, 10.5, 22.5]) k.truss(tx, top - 0.83, z0, tx, top - 0.83, z1, 1.1, 0.8, 'steelDark', 0.1);
  const rows = [...new Set(BREACH_VATS.map(v => v.centre[2]))];
  for (const z of rows) {
    pipe(k, [x0 + 0.8, top - 1.2, z, x1 - 1.2, top - 1.2, z], 0.3, 'steel', 8);
    pipe(k, [x0 + 0.8, top - 1.75, z + 0.7, x1 - 1.2, top - 1.75, z + 0.7], 0.12, 'rust', 6);
  }
  if (rows.length > 1) pipe(k, [-12.5, top - 1.2, Math.min(...rows), -12.5, top - 1.2, Math.max(...rows)], 0.22, 'steel', 8);

  // Plant against the long walls, the drain under the spine, and paint at both doors.
  machine(k, -12, F, z1 - 1.5, Math.PI, 3.2, 2.2, 1.8);
  machine(k, 6.5, F, z1 - 1.5, Math.PI, 2.6, 2.6, 1.8);
  machine(k, -12.5, F, z0 + 1.5, 0, 3, 2.4, 1.8);
  machine(k, 4, F, z0 + 1.5, 0, 2.6, 2, 1.8);
  mark(k, 'grate', 0.6, x0 + 4.5, -45.3, x1 - 4.8, -44.7, F + 0.011);
  mark(k, 'hazard', 0.8, x1 - 1.9, GATES.galleryBulkhead.at[2] - 3, x1 - 1.4, GATES.galleryBulkhead.at[2] + 3, F + 0.012);
  mark(k, 'hazard', 0.8, x0 + 1.3, GATES.shaftLock.at[2] - 3.5, x0 + 1.8, GATES.shaftLock.at[2] + 3.5, F + 0.012);
  for (const x of [x0 + 8, 13]) plume(k, x, F + 0.1, -45, { smoke: 0.5, rise: 3, pale: 0.5, cover: 0.14 });
  sign(k, 'TANK FARM', 6.5, F + 5.6, z0 + 0.13, 0, 4);
  sign(k, 'COOLANT', -3, F + 5.6, z1 - 0.13, Math.PI, 3.2);
  sign(k, 'HIGH VOLTAGE', -12, F + 3.3, z1 - 0.13, Math.PI, 2.4);
  sign(k, 'EVACUATE', x0 + 0.63, F + 5.4, GATES.shaftLock.at[2], Math.PI / 2, 3);

  // Cold filtration lights over the rows. The tanks light the aisle themselves; sodium marks the way up.
  for (const x of [-14, 6.5]) for (const z of [z0 + 4.5, z1 - 4.5]) lamp(k, x, top - 1.5, z, 0, 3, 'white', 58, 18, 1.3);
  lamp(k, x1 - 3, top - 1.5, -59, Math.PI / 2, 2.4, 'white', 46, 16, 1.3);
  lamp(k, x0 + 4, top - 1.5, -33, Math.PI / 2, 2.4, 'white', 50, 17, 1.3);
  lamp(k, -12.5, top - 1.5, -45, Math.PI / 2, 2.4, 'red', 12, 9, 1.3);
  // A dim fill down the aisles: the dark between the pools has to show a man standing in it.
  for (const x of [-16, 8]) k.light(x, F + 5.5, -45, FILL, 72, 24);
  // Along the walls behind the vats, which stand between those two and whoever comes in.
  for (const [x, z] of [[21, -56], [21, -34], [-27, -58]] as const) k.light(x, F + 4.6, z, 0x7f9cc0, 50, 17);
  // And under the spine catwalk, which shades the aisle from everything above it.
  for (const x of [-20, -6, 8]) k.light(x, F + 3.2, -47, 0x7f9cc0, 24, 12);
  // And one over the foot of each stair, so the way up is not the darkest corner of the room.
  lamp(k, x1 - 5.2, top - 1.5, -38.5, Math.PI / 2, 2, 'sodium', 24, 9, 1.3);
  lamp(k, x0 + 5.2, top - 1.5, -51.5, Math.PI / 2, 2, 'sodium', 24, 9, 1.3);
  for (const [z, yaw] of [[z0, 0], [z1, Math.PI]] as const) {
    drips(k, rng, -3, z, yaw, 58, F + 0.4, F + 8, 60, RUST_RUN);
    drips(k, rng, -3, z, yaw, 58, F + 0.3, F + 2.3, 36, GREASE);
  }
  drips(k, rng, x0 + 0.5, -52, Math.PI / 2, 22, F + 0.4, F + 7, 24, RUST_RUN);
  drips(k, rng, x1 - 0.6, -38, -Math.PI / 2, 24, F + 0.4, F + 7, 24, RUST_RUN);
  for (let i = 0; i < 26; i++) stain(k, rng, x0 + 5 + rng() * 52, F, -49.5 + rng() * 9, 0.5 + rng() * 1.3, i % 5 ? WET.fluid : BLOOD, 1.7, rng() * 3);
}

export function authorVats(k: Kit, spec: MapSpec): void {
  rng = mulberry32(0x7a75);
  spec.scenery = (ctx, material) => worksScenery(ctx, k, material);
  gallery(k, spec);
  wing(k, spec);
}
