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
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { machine, pipe } from '../../kit/props';
import type { MapSpec } from '../spec';
import { BREACH_VATS, CATWALKS, CEIL, GALLERY, GATES, HANG, LV, SPACES, SUMP_WORKS_PLACES, SUMP_WORKS_RACKS, WING } from './plan';
import { lamp, lid, mark, portal, sign, slabFloor, SODIUM, VAT_CYAN, wall } from './shell';

const F = LV.floor;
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
  g.use('emissiveCyan').tint(0.7).box(x + walk * 0.215, F + sill - 0.1, zm, 0.012, 0.012, len / 2 - 0.1, walk > 0 ? FACE.px : FACE.nx);
  g.tint(1);
}

/**
 * One vat tube: a plinth with a sodium glow in its top, a glass column, a cap fed from the roof, and what is in it.
 * `walk` is the way to the walkway along X; the red goggles of the west bank look that way.
 */
function vatTube(k: Kit, x: number, z: number, walk: 1 | -1, goggles: boolean): void {
  const g = k.geo;
  const h = HANG.vatTop;
  g.use('steelDark').tint(0.3, 0.34, 0.4);
  g.lathe([1.2, 0, 1.2, 0.32, 1.0, 0.5], x, F, z, 12, false);
  g.lathe([1.0, h - 0.6, 1.2, h - 0.46, 1.2, h], x, F, z, 12, false);
  g.cyl(x, F + h, z, x, F + CEIL.gallery, z, 0.16, 0.16, 6, false, false);
  g.use('emissiveDim').tint(0.6).lathe([0.86, 0.505, 0.01, 0.505], x, F, z, 12, false);
  g.use('glass').tint(0.5, 0.95, 1).lathe([0.92, 0.5, 0.92, h - 0.6], x, F, z, 12, false);
  g.tint(1);
  const roll = k.rng();
  if (roll < 0.12) return;

  // What hangs in it: a dark shape read against the lit wall behind. A few came out wrong.
  const lift = F + 0.85 + k.rng() * 0.35, s = 0.94 + k.rng() * 0.12;
  const bx = x + k.rand(-0.1, 0.1), bz = z + k.rand(-0.1, 0.1);
  const body = [0.07, 0, 0.1, 0.3, 0.1, 0.55, 0.15, 0.85, 0.19, 0.98, 0.16, 1.15, 0.21, 1.4, 0.23, 1.5, 0.08, 1.58, 0.1, 1.64, 0.115, 1.76, 0.07, 1.85, 0.01, 1.88];
  g.use('rubber').tint(0.05, 0.06, 0.07);
  g.lathe(body.map(v => v * s), bx, lift, bz, 8, true);
  for (const a of [1, -1]) g.cyl(bx, lift + 1.46 * s, bz + a * 0.25 * s, bx + walk * 0.04, lift + 0.82 * s, bz + a * 0.3 * s, 0.055, 0.04, 5, false, true);
  if (roll > 0.82) {
    // A second head on the shoulder, or an arm too many.
    g.lathe([0.05, 0, 0.1, 0.1, 0.105, 0.2, 0.02, 0.31], bx, lift + 1.46 * s, bz + 0.2 * s, 8, true);
    g.cyl(bx, lift + 1.3 * s, bz - 0.2 * s, bx + walk * 0.25, lift + 1.0 * s, bz - 0.52 * s, 0.05, 0.035, 5, false, true);
  }
  g.tint(0.1).tube([bx, lift + 1.86 * s, bz, bx - walk * 0.12, lift + 2.4, bz, x, F + h - 0.6, z], 0.03, 4);
  if (goggles) {
    g.tint(1).use('emissiveRed');
    for (const a of [1, -1]) g.box(bx + walk * 0.108 * s, lift + 1.73 * s, bz + a * 0.045, 0.012, 0.018, 0.022, walk > 0 ? FACE.px : FACE.nx);
  }
  g.tint(1);
}

/** A bay of tubes behind its glass: two staggered rows, a lit panel on the back wall behind each, pipes under the roof. */
function bay(k: Kit, x0: number, x1: number, z0: number, z1: number, glassX: number, goggles: boolean): void {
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
    vatTube(k, near, z, walk, goggles);
    if (i < n) vatTube(k, far, z + step / 2, walk, goggles);
    // Backlight: one tall cyan panel on the back wall behind every near tube.
    g.use('emissiveCyan').tint(0.5).box(back + walk * 0.03, F + 2.4, z, 0.01, 1.6, 0.45, walk > 0 ? FACE.px : FACE.nx);
    g.use('steelDark').tint(0.26, 0.3, 0.36);
    for (const e of [1, -1]) g.box(back + walk * 0.05, F + 2.4, z + e * 0.5, 0.05, 1.7, 0.05, FACE.all);
  }
  g.use('emissiveDim').tint(0.7).box(back + walk * 0.03, F + 0.12, (z0 + z1) / 2, 0.01, 0.035, (z1 - z0) / 2 - 0.6, walk > 0 ? FACE.px : FACE.nx);
  g.tint(1);
  for (const px of [near, far]) pipe(k, [px, F + CEIL.gallery - 0.2, z0 + 0.6, px, F + CEIL.gallery - 0.2, z1 - 0.6], 0.1, 'steel', 6);
  // Cold cyan through the middle of the bay, and a little sodium low down.
  const mid = (x0 + x1) / 2;
  const lights = Math.round((z1 - z0) / 9.2);
  for (let i = 0; i < lights; i++) k.light(mid, F + 2.7, z0 + ((i + 0.5) * (z1 - z0)) / lights, VAT_CYAN, 24, 12);
  for (const f of [0.3, 0.7]) k.light(mid, F + 0.7, z0 + (z1 - z0) * f, SODIUM, 7, 6);
}

function gallery(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const top = F + CEIL.gallery, y1 = top + 1;
  const dark = [0.3, 0.34, 0.4] as const, wet = [0.22, 0.25, 0.3] as const;
  slabFloor(k, 'tile', dark, LINK_X0, LINK.z0 - 1, W.x0, LINK.z1 + 1, F);
  slabFloor(k, 'tile', dark, W.x0, GAL.z0 - 1, W.x1, LINK.z1 + 1, F);
  slabFloor(k, 'tile', dark, WING_EAST, CROSS.z0 - 1, W.x0, CROSS.z1 + 1, F);
  slabFloor(k, 'concreteDark', wet, L.x0 - 1, L.z0 - 1, L.x1, L.z1 + 1, F, 4);
  slabFloor(k, 'concreteDark', wet, R.x0, R.z0 - 1, R.x1 + 1, R.z1 + 1, F, 4);
  const roof = [0.1, 0.12, 0.15] as const;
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
  bay(k, L.x0, L.x1, L.z0, L.z1, L.glassX, true);
  bay(k, R.x0, R.x1, R.z0, R.z1, R.glassX, false);

  // The walkway: a cyan guide line down each edge, a grating down the middle, ribs across the roof.
  for (const x of [W.x0 + 0.35, W.x1 - 0.35]) k.stripLine([x, F, W.z1 - 0.6, x, F, W.z0 + 0.6], 0.06, 'emissiveCyan');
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
  lamp(k, voice[0], top - 0.34, voice[2] - 1.4, 0, 2.7, 'red', 9, 7);
  lamp(k, rack[0], top - 0.22, rack[2], Math.PI / 2, 2.6, 'white', 18, 10);
  lamp(k, (LINK_X0 + W.x0) / 2, top - 0.2, (LINK.z0 + LINK.z1) / 2, 0, 1.6, 'sodium', 13, 9);
  lamp(k, (WING_EAST + W.x0) / 2, top - 0.2, (CROSS.z0 + CROSS.z1) / 2, 0, 1.6, 'sodium', 13, 9);
}

// ------------------------------------------------------------------------------------------------
// The wing
// ------------------------------------------------------------------------------------------------

/** A crack down the side of a vat. Local frame: origin under the vat's middle, +Z out through the crack. */
function crack(k: Kit, r: number): void {
  const g = k.geo;
  const d = r + 0.014;
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= 7; i++) {
    const f = i / 7;
    pts.push([k.rand(-0.3, 0.3) * (i === 0 || i === 7 ? 0.3 : 1), 0.9 + f * 3.0, 0.03 + Math.sin(f * Math.PI) * (0.07 + k.rng() * 0.08)]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const [u0, v0, w0] = pts[i]!, [u1, v1, w1] = pts[i + 1]!;
    g.use('rubber').tint(0.03);
    g.quad(u0 - w0, v0, d, u0 + w0, v0, d, u1 + w1, v1, d, u1 - w1, v1, d);
    g.tint(1).use('emissiveCyan');
    g.quad(u0 - w0 * 0.3, v0, d + 0.003, u0 + w0 * 0.3, v0, d + 0.003, u1 + w1 * 0.3, v1, d + 0.003, u1 - w1 * 0.3, v1, d + 0.003);
  }
  // Two hairlines off it, a plate sprung beside it, a run down to the floor and what has pooled there.
  g.use('rubber').tint(0.03);
  const [mu, mv] = pts[3]!, [nu, nv] = pts[5]!;
  g.quad(mu, mv, d, mu + 0.8, mv + 0.3, d, mu + 0.8, mv + 0.36, d, mu, mv + 0.1, d);
  g.quad(nu - 0.7, nv - 0.4, d, nu, nv - 0.08, d, nu, nv, d, nu - 0.7, nv - 0.34, d);
  g.use('panel').tint(0.3, 0.35, 0.41);
  g.quad(0.45, 1.2, d, 1.25, 1.3, d + 0.5, 1.25, 2.5, d + 0.55, 0.45, 2.7, d);
  g.quad(1.25, 1.3, d + 0.5, 0.45, 1.2, d, 0.45, 2.7, d, 1.25, 2.5, d + 0.55);
  g.tint(1).use('emissiveCyan').box(pts[0]![0], 0.45, d, 0.018, 0.45, 0.003, FACE.pz);
  g.use('rubber').tint(0.04, 0.1, 0.12).lathe([1.5, 0.013, 0.01, 0.013], 0.1, 0, r + 1.3, 10, false);
  g.tint(1);
  k.light(0, 2.2, r + 1.3, VAT_CYAN, 13, 8);
}

function vat(k: Kit, spec: MapSpec, v: (typeof BREACH_VATS)[number]): void {
  const g = k.geo;
  const [x, y, z] = v.centre;
  const r = v.radius, h = HANG.vatTop;
  g.use('panel').tint(0.34, 0.4, 0.46).lathe([r + 0.35, 0, r + 0.35, 0.5, r, 0.7, r, h - 0.5, r - 0.5, h], x, y, z, 24, false);
  g.use('steelDark').tint(0.3, 0.34, 0.4).lathe([r - 0.5, h, 0.01, h], x, y, z, 24, false);
  for (const b of [1.7, 3.1]) g.lathe([r, b - 0.12, r + 0.1, b - 0.08, r + 0.1, b + 0.08, r, b + 0.12], x, y, z, 24, false);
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
  // The crack faces the middle aisle, a little off square.
  const mid = (WING.z0 + WING.z1) / 2;
  const a = (z < mid ? 1 : -1) * (Math.PI / 2) + k.rand(-0.5, 0.5);
  k.push(x, y, z, Math.PI / 2 - a);
  crack(k, r);
  k.pop();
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
  slabFloor(k, 'concrete', [0.5, 0.54, 0.6], x0 - 0.5, z0 - 1, WING_EAST, z1 + 1, F);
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

  for (const v of BREACH_VATS) vat(k, spec, v);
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
  sign(k, 'TANK FARM', 6.5, F + 5.6, z0 + 0.13, 0, 4);
  sign(k, 'COOLANT', -3, F + 5.6, z1 - 0.13, Math.PI, 3.2);
  sign(k, 'HIGH VOLTAGE', -12, F + 3.3, z1 - 0.13, Math.PI, 2.4);
  sign(k, 'EVACUATE', x0 + 0.63, F + 5.4, GATES.shaftLock.at[2], Math.PI / 2, 3);

  // Cold filtration lights above the ruptures. Sodium marks the way up.
  for (const x of [-17, 1, 16.5]) for (const z of [z0 + 7.5, z1 - 7.5]) lamp(k, x, top - 1.5, z, 0, 3, z < -45 ? 'cyan' : 'white', 39, 18, 1.3);
  for (const x of [-22, 15]) lamp(k, x, top - 1.5, -45, Math.PI / 2, 2.4, 'red', 26, 15, 1.3);
  // And one over the foot of each stair, so the way up is not the darkest corner of the room.
  lamp(k, x1 - 5.2, top - 1.5, -38.5, Math.PI / 2, 2, 'sodium', 30, 14, 1.3);
  lamp(k, x0 + 5.2, top - 1.5, -51.5, Math.PI / 2, 2, 'sodium', 30, 14, 1.3);
}

export function authorVats(k: Kit, spec: MapSpec): void {
  gallery(k, spec);
  wing(k, spec);
}
