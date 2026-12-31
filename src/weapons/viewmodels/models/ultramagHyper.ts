/**
 * The Ultramag's Hyper Mag Rebarrel, the Twin Tail (`ultramagHyper`): the slide, the fixed barrel block, the reflex sight's cradle and its
 * own compensator. The owner's pick of December 2026; its shape is his and is held by ultramag.test.ts. See docs/notes/viewmodels.md.
 */
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { circle, ngon, type V2 } from '../kit/shapes';
import { Solid, cut, type Pocket } from '../kit/solid';
import { hexBolt, hexX } from '../kit/details';
import {
  BORE, COMP_LEN, CREST, CREST_X, FIN, FLAP_Y, FLAP_Z, HW, HYPER_CORE, HYPER_DARK, HYPER_EDGE, HYPER_MUZZLE, HYPER_NOSE, HYPER_PLATE, HYPER_POST_Z, HYPER_REAR_Z, HYPER_RMR_Y,
  HYPER_RMR_Z, HYPER_SEAM, HYPER_SIGHT_Y, HYPER_STEEL, JAW_BOT, JAW_TOP, JAW_W, MID_TOP, SHOULDER, STEEL, STEEL_DARK, SY0, TRENCH,
} from './ultramagParts';

/**
 * The Twin Tail is authored in millimetres wherever a shape is a list of corners: `P` a point, `O` a flat outline with its
 * corners cut (kit/solid.ts `cut`; a third number is that corner's own cut, 0 leaves it sharp).
 */
const P = (x: number, y: number, z: number): V3 => [x / 1000, y / 1000, z / 1000];
const O = (pts: readonly (readonly [number, number, number?])[], c: number): V2[] =>
  cut(pts.map(p => [p[0] / 1000, p[1] / 1000, p[2] === undefined ? undefined : p[2] / 1000] as const), c / 1000);
/** Every edge of the Twin Tail's slabs is cut this wide: a hard chamfer, never an arc. */
const HC = 0.0007;
/** The jaw's window, cut right through on to the frame's flute. */
const WINDOW = O([[-338, 11.5], [-128, 11.5], [-121.5, 5, 0], [-128, -1.5], [-338, -1.5]], 1.4);
/** Half width of the Twin Tail's roof at height `y`, millimetres: from the shoulder in to the crest. */
const roofX = (y: number): number => (HW - ((y / 1000 - SHOULDER) * (HW - CREST_X)) / (CREST - SHOULDER)) * 1000;
const across = (p: V3): V3 => [-p[0], p[1], p[2]];
/** A face of a solid and its mirror image across the gun's middle, pockets and all. */
function both(solid: Solid, loop: readonly V3[], out: V3, pockets: readonly Pocket[] = []): void {
  solid.face(loop, out, pockets);
  solid.face(loop.map(across), across(out), pockets.map(p => ({ ...p, loop: p.loop.map(across) })));
}

/**
 * The Twin Tail's slide, in the slide's frame, one faceted solid from the seam to the tail. A ring round the barrel hood at
 * its front; the port behind that, the whole roof cut away down to a rail each side; then the roof again: two slopes up to
 * twin crests with the V trench between them, four raked cuts in each slope. From `zr` the crests climb into the fins and
 * the trench squares off into a channel between them, where the rear sight sits, so the eye looks down the trench. The back
 * is one raked face (top forward) with a wing swept forward each side, and a dark plate over the firing pin.
 */
export function hyperSlide(m: Mesher): void {
  const hw = HW * 1000, sh = SHOULDER * 1000, cr = CREST * 1000, cx = CREST_X * 1000, tr = TRENCH * 1000, fin = FIN * 1000;
  const y0 = SY0 * 1000;
  /** The seam, the port's two ends, where the crests start to climb, the crease's foot on the shoulder, and the two ends of the fin's top edge. */
  const zf = HYPER_SEAM * 1000, zp0 = -74, zp1 = -10, zr = 48, zs = 62, zt = 68, ze = 86;
  /** The tunnel the barrel hood runs in (half width, roof), the port rails' top, and the fin's tip: a knife edge over the channel's wall. */
  const ti = 13.5, tt = 61.5, rt = 50, rx = roofX(rt), fo = cx;
  /** The back face's rake: top forward, 20 mm over its height. */
  const rake = (y: number): number => ze + (fin - y) * (20 / 66);
  const A = P(fo, fin, ze);
  const G = P(fo, 58, rake(58));
  const C = P(hw, sh, 94);
  // The wings' plane, through the fin's tip, the back face's edge and the shoulder's end: where the flank's foot meets it.
  const wn: V3 = [
    (G[1] - A[1]) * (C[2] - A[2]) - (G[2] - A[2]) * (C[1] - A[1]),
    (G[2] - A[2]) * (C[0] - A[0]) - (G[0] - A[0]) * (C[2] - A[2]),
    (G[0] - A[0]) * (C[1] - A[1]) - (G[1] - A[1]) * (C[0] - A[0]),
  ];
  const wing = (x: number, y: number): V3 => [x / 1000, y / 1000, A[2] - (wn[0] * (x / 1000 - A[0]) + wn[1] * (y / 1000 - A[1])) / wn[2]];
  const B1 = wing(hw - 1.5, y0);
  const B2 = wing(hw, y0 + 1.5);
  const E = P(fo, y0, rake(y0));

  // Details cut into the faces. A point on the roof slope at `t` down it from the crest, and on the fin's outer face.
  const roof = (z: number, t: number): V3 => P(cx + (hw - cx) * t, cr - (cr - sh) * t, z);
  const finFace = (t: number, back: number): V3 => P(fo + (hw - fo) * t, fin - (fin - sh) * t, ze + 8 * t - back);
  const gills: Pocket[] = [3, 15, 27, 39].map(z => ({ glow: 'vent',
    loop: [roof(z - 9, 0.15), roof(z - 3.4, 0.15), roof(z + 6, 0.84), roof(z + 0.4, 0.84)], depth: 0.0022, rim: 0.0005,
  }));
  const finLine: Pocket = { loop: [finFace(0.14, 4.2), finFace(0.14, 3.5), finFace(0.86, 3.5), finFace(0.86, 4.2)], depth: 0.0005, rim: 0.0003, glow: 'hyper' };
  const flankLine: Pocket = { loop: [P(hw, 28.2, -6), P(hw, 28.2, 58), P(hw, 28.9, 58), P(hw, 28.9, -6)], depth: 0.0005, rim: 0.0003, glow: 'hyper' };
  const floorLine: Pocket = { loop: [P(-0.4, tr, 50), P(0.4, tr, 50), P(0.4, tr, 72), P(-0.4, tr, 72)], depth: 0.0004, rim: 0.0003, glow: 'hyper' };
  // The back the player aims over: a matt black tray let into the rake, nothing in it to flare under the sights.
  const tray: Pocket = {
    loop: ([[-8, 27], [8, 27], [8, 60], [5, 64], [-5, 64], [-8, 60]] as const).map(([x, y]) => P(x, y, rake(y))), depth: 0.0012, rim: 0.0005, floor: HYPER_CORE,
  };

  const s = new Solid();
  // Underneath, the foot's chamfer and the upright flank.
  s.face([
    P(ti, y0, zf), P(hw - 1.5, y0, zf), B1, E, across(E), across(B1), P(-hw + 1.5, y0, zf), P(-ti, y0, zf), P(-ti, y0, zp1), P(ti, y0, zp1),
  ], [0, -1, 0]);
  both(s, [P(hw - 1.5, y0, zf), P(hw, y0 + 1.5, zf), B2, B1], [1, -1, 0]);
  both(s, [P(hw, y0 + 1.5, zf), P(hw, sh, zf), P(hw, sh, zs), C, B2], [1, 0, 0], [flankLine]);
  // The roof slope, the port cut out of it, and the crease it folds along into the fin.
  both(s, [
    P(hw, sh, zf), P(hw, sh, zs), P(cx, cr, zr), P(cx, cr, zp1), P(rx, rt, zp1), P(rx, rt, zp0), P(cx, cr, zp0), P(cx, cr, zf),
  ], [1, 0.5, 0], gills);
  both(s, [P(hw, sh, zs), P(fo, fin, zt), P(cx, cr, zr)], [1, 0.4, 0]);
  both(s, [P(hw, sh, zs), C, A, P(fo, fin, zt)], [1, 0.4, 0], [finLine]);
  // The channel between the fins: its walls, its floor, and the end of the V trench that opens into it.
  both(s, [P(cx, cr, zr), P(cx, fin, zt), A, P(cx, tr, rake(tr)), P(cx, tr, zr)], [-1, 0, 0]);
  s.face([P(-cx, tr, zr), P(0, tr, zr), P(cx, tr, zr), P(cx, tr, rake(tr)), P(-cx, tr, rake(tr))], [0, 1, 0], [floorLine]);
  both(s, [P(0, tr, zr), P(cx, tr, zr), P(cx, cr, zr)], [0, 0, 1]);
  // The V trench, ahead of the port and behind it.
  both(s, [P(0, tr, zf), P(cx, cr, zf), P(cx, cr, zp0), P(0, tr, zp0)], [-1, 1, 0]);
  both(s, [P(0, tr, zp1), P(cx, cr, zp1), P(cx, cr, zr), P(0, tr, zr)], [-1, 1, 0]);
  // The port: a rail each side, the tunnel under the ring, and the three upright faces.
  both(s, [P(ti, rt, zp0), P(rx, rt, zp0), P(rx, rt, zp1), P(ti, rt, zp1)], [0, 1, 0]);
  both(s, [P(ti, y0, zf), P(ti, tt, zf), P(ti, tt, zp0), P(ti, rt, zp0), P(ti, rt, zp1), P(ti, y0, zp1)], [-1, 0, 0]);
  s.face([P(-ti, tt, zf), P(ti, tt, zf), P(ti, tt, zp0), P(-ti, tt, zp0)], [0, -1, 0]);
  s.face([
    P(ti, y0, zf), P(hw - 1.5, y0, zf), P(hw, y0 + 1.5, zf), P(hw, sh, zf), P(cx, cr, zf), P(0, tr, zf), P(-cx, cr, zf),
    P(-hw, sh, zf), P(-hw, y0 + 1.5, zf), P(-hw + 1.5, y0, zf), P(-ti, y0, zf), P(-ti, tt, zf), P(ti, tt, zf),
  ], [0, 0, -1]);
  s.face([
    P(ti, rt, zp0), P(rx, rt, zp0), P(cx, cr, zp0), P(0, tr, zp0), P(-cx, cr, zp0), P(-rx, rt, zp0), P(-ti, rt, zp0), P(-ti, tt, zp0), P(ti, tt, zp0),
  ], [0, 0, 1]);
  s.face([
    P(-ti, y0, zp1), P(ti, y0, zp1), P(ti, rt, zp1), P(rx, rt, zp1), P(cx, cr, zp1), P(0, tr, zp1), P(-cx, cr, zp1), P(-rx, rt, zp1), P(-ti, rt, zp1),
  ], [0, 0, -1]);
  // The back: the raked face between the fins' trailing edges, a wing each side, and the foot under each wing.
  const F0 = P(cx, tr, rake(tr));
  s.face([across(E), E, G, F0, across(F0), across(G)], [0, 0.3, 1], [tray]);
  both(s, [A, F0, G, B1, B2, C], [1, 0, 1]);
  both(s, [G, E, B1], [0.3, 0.2, 1]);
  s.build(m, HYPER_STEEL, HC, HYPER_EDGE);

  // The thin line of light down the trench's root, ahead of the channel's.
  m.glow('hyper', () => m.at([0, TRENCH + 0.0002, 0.035], null, () => m.box(0.0008, 0.0005, 0.026, 0)));
  // In the tray, square to the rake: the firing pin's stop up the middle, a ladder of ribs either side.
  m.at([0, 0.0455, rake(45.5) / 1000 - 0.0006], [-Math.atan(20 / 66), 0, 0], () => {
    m.use(HYPER_DARK);
    m.front(O([[-3.4, -17.5], [3.4, -17.5], [3.4, 12], [1.6, 15.5], [-1.6, 15.5], [-3.4, 12]], 0.6), 0.0018, { bevel: 0.0005, smooth: 2, holes: [circle(0, -0.0055, 0.0027, 16)] });
    m.mirror(() => { for (let i = 0; i < 8; i++) m.at([0.0056, -0.0158 + i * 0.0039, 0], null, () => m.box(0.0032, 0.0020, 0.0014, 0.0004)); });
    m.use(STEEL_DARK);
    m.at([0, -0.0055, 0.0002], null, () => m.cyl(0.0020, 0.0018, 14, 0.0005));
  });

  // The rear sight, a dark block let into the channel: an ear each side of a square notch, a bar of light on each.
  m.use(HYPER_DARK);
  m.at([0, 0, HYPER_REAR_Z - 0.0055], null, () => m.front(O([
    [-9.7, tr, 0], [9.7, tr, 0], [9.7, 85.4], [8.3, 87], [2.8, 87, 0.3], [2.8, 80.5, 0.5], [-2.8, 80.5, 0.5], [-2.8, 87, 0.3], [-8.3, 87], [-9.7, 85.4],
  ], 0.6), 0.011, { bevel: 0.0007, smooth: 2 }));
  m.glow('hyperRear', () => m.mirror(() => m.at([0.0057, HYPER_SIGHT_Y, HYPER_REAR_Z + 0.0001], null, () => m.box(0.0011, 0.0034, 0.0004, 0))));
}

/**
 * The Twin Tail's fixed barrel block: three stacked slabs, each shorter than the one under it. The jaw wraps the whole frame
 * and runs on past the muzzle, a window through each flank onto the frame's flute and its counterweight rod. The middle slab
 * carries the barrel (its front face is the muzzle), a dark name plate inlaid in each flank and two raked ports ahead of it.
 * The rib on top is split by the same V trench as the slide, slotted down both sides, with the front sight standing in the
 * trench. Where the slide's roof slope meets the block it fades out as a facet on the slab and one on the rib. Behind the
 * block the barrel's hood runs back into the slide.
 */
export function hyperShroud(m: Mesher): void {
  const hw = HW * 1000, sh = SHOULDER * 1000, cr = CREST * 1000, cx = CREST_X * 1000, tr = TRENCH * 1000;
  const zm = HYPER_MUZZLE * 1000, zn = HYPER_NOSE * 1000, zs = HYPER_SEAM * 1000;
  const jt = JAW_TOP * 1000, jb = JAW_BOT * 1000, mt = MID_TOP * 1000;
  /** Where the slide's roof slope crosses the slab's top, and the rib's flank. */
  const fx = roofX(mt);
  const rw = 13, ry = sh + ((hw - rw) * (cr - sh)) / (hw - cx);

  // The jaw: a black core the frame's whole width and more, its window cut right through on to the flute, and steel plates bolted over
  // it with a channel between each and the next.
  const zg = zn + 20;
  const inner = JAW_W * 1000 - 2.2;
  m.use(HYPER_CORE);
  m.side(O([[zg - 1, jt - 0.6, 0], [zs - 2, jt - 0.6], [zs - 2, 9.5], [-64.6, 9.5], [-64.6, -12], [-104.6, jb + 0.6], [zg - 1, jb + 0.6, 0]], 1), inner * 0.002, {
    bevel: 0.0012, smooth: 2, holes: [WINDOW],
  });
  const plate = (pts: readonly (readonly [number, number, number?])[], holes: V2[][] = [], c = 1.2): void => {
    m.use(HYPER_STEEL);
    m.mirror(() => m.at([(inner - 1 + JAW_W * 1000) / 2000, 0, 0], null, () => m.side(O(pts, c), 0.0032, { bevel: 0.0009, smooth: 2, holes })));
  };
  // Over the window, under it, and the cheek behind.
  plate([[-378.6, 13.4], [zs - 2, 13.4], [zs - 2, jt], [-378.6, jt]]);
  plate([[-378.6, -3.4], [-131, -3.4], [-119, -14.5], [-119, -29], [-129.5, jb], [-378.6, jb]], [
    // A row of raked cuts at its front end, and two long lightening slots.
    ...[-369, -359, -349].map(z => O([[z, -36], [z + 5, -36], [z + 12, -9], [z + 7, -9]], 1.2)),
    ...[-289, -188].map(z => O([[z, -36.2], [z + 56, -36.2], [z + 58, -31], [z + 2, -31]], 1.6)),
  ]);
  // The short piece beside the window's front end, between those two.
  plate([[-378.6, -0.4], [-343.6, -0.4], [-343.6, 10.4], [-378.6, 10.4]]);
  plate([[-114.6, -16], [-104, -4], [zs - 14, 11.2, 0], [zs - 2, 11.2], [-64, 9.5], [-64, -12], [-94, -38.2], [-114.6, -33]]);
  m.mirror(() => {
    // The bevelled frame round the window, down to the frame's own flute.
    m.use(HYPER_EDGE);
    m.at([JAW_W - 0.0028, 0, 0], null, () => m.side(O([[-340.4, 13.9], [-126.8, 13.9], [-118.6, 5, 0], [-126.8, -3.9], [-340.4, -3.9]], 2.2), 0.0016, { bevel: 0.0006, smooth: 2, holes: [WINDOW] }));
    for (const [z, y] of [[-0.3720, 0.0050], [-0.3500, 0.0050], [-0.3260, -0.0100], [-0.3260, -0.0340], [-0.2240, -0.0100], [-0.1240, -0.0250], [-0.1050, -0.0200], [-0.0760, -0.0030]] as const) hexX(m, JAW_W - 0.0002, y, z, 1, 0.0021, HYPER_DARK);
  });

  // The nose, a solid piece bolted on ahead of the plates: raked under, chamfered over, a grille in its face with the fire behind it.
  const jw = JAW_W * 1000;
  const zb = zg - 0.6;
  const noseBolt = (y: number, z: number): Pocket => ({ loop: circle(0, 0, 0.0043, 12).map(([u, v]) => [JAW_W, y / 1000 + v, z / 1000 + u] as V3), depth: 0.0014, rim: 0.0004 });
  const mouth: Pocket = { loop: [P(-23, -29, zn), P(23, -29, zn), P(23, 9, zn), P(-23, 9, zn)], depth: 0.0145, rim: 0.0010, glow: 'vent' };
  const head = new Solid();
  both(head, [P(jw, jb, zb), P(jw, jb, zn + 9), P(jw, jb + 9, zn), P(jw, jt - 5, zn), P(jw, jt, zn + 5), P(jw, jt, zb)], [1, 0, 0], [noseBolt(6, zn + 11.5), noseBolt(-26, zn + 11.5)]);
  head.face([P(-jw, jb + 9, zn), P(jw, jb + 9, zn), P(jw, jt - 5, zn), P(-jw, jt - 5, zn)], [0, 0, -1], [mouth]);
  head.face([P(-jw, jt - 5, zn), P(jw, jt - 5, zn), P(jw, jt, zn + 5), P(-jw, jt, zn + 5)], [0, 1, -1]);
  head.face([P(-jw, jb + 9, zn), P(jw, jb + 9, zn), P(jw, jb, zn + 9), P(-jw, jb, zn + 9)], [0, -1, -1]);
  head.face([P(-jw, jt, zn + 5), P(jw, jt, zn + 5), P(jw, jt, zb), P(-jw, jt, zb)], [0, 1, 0]);
  head.face([P(-jw, jb, zn + 9), P(jw, jb, zn + 9), P(jw, jb, zb), P(-jw, jb, zb)], [0, -1, 0]);
  head.face([P(-jw, jb, zb), P(jw, jb, zb), P(jw, jt, zb), P(-jw, jt, zb)], [0, 0, 1]);
  head.build(m, HYPER_STEEL, 0.0011, HYPER_EDGE);
  m.mirror(() => { for (const y of [0.006, -0.026]) hexX(m, JAW_W - 0.0014, y, (zn + 11.5) / 1000, 1, 0.0025, HYPER_DARK); });
  // The grille: raked bars across the mouth, a post down the middle.
  m.use(HYPER_CORE);
  for (let i = 0; i < 5; i++) m.at([0, -0.0245 + i * 0.0073, (zn + 5.6) / 1000], [0.5, 0, 0], () => m.box(0.0458, 0.0026, 0.0088, 0.0006));
  m.use(HYPER_DARK);
  m.at([0, -0.010, (zn + 4.4) / 1000], null, () => m.box(0.0046, 0.0376, 0.0060, 0.0010));
  // Lettering only where the kit has its decal sheet (a test's bare kit has none).
  if (m.decals.serial) m.at([-JAW_W - 0.0003, -0.0190, -0.262], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.062, 0.007, 0x3d444c));

  // The middle slab.
  const name = (x: number): V3[] => [P(x, 24.5, -322), P(x, 24.5, -168), P(x, 49.5, -177), P(x, 49.5, -331)];
  const flank: Pocket[] = [
    { loop: name(hw), depth: 0.0008, rim: 0.0006, floor: HYPER_PLATE },
    ...[-362, -346].map(z => ({ loop: [P(hw, 24, z), P(hw, 24, z + 8), P(hw, 51, z + 2), P(hw, 51, z - 6)], depth: 0.005, rim: 0.0006, glow: 'vent' })),
    // The heat well behind the plate, under its shutter.
    { loop: [P(hw, 24.4, FLAP_Z[0] * 1000 + 3), P(hw, 24.4, FLAP_Z[1] * 1000 - 3), P(hw, 38.4, FLAP_Z[1] * 1000 - 3), P(hw, 38.4, FLAP_Z[0] * 1000 + 3)], depth: 0.0060, rim: 0.0006, glow: 'vent' },
    { loop: [P(hw, 21.3, -330), P(hw, 21.3, -280), P(hw, 22, -280), P(hw, 22, -330)], depth: 0.0005, rim: 0.0003, glow: 'hyper' },
  ];
  const bore: Pocket = { loop: circle(0, BORE, 0.0072, 20).map(([x, y]) => [x, y, zm / 1000] as V3), depth: 0.04, rim: 0.0003 };
  const mid = new Solid();
  both(mid, [P(hw, jt, zm), P(hw, mt - 2, zm), P(hw, mt, zm + 2), P(hw, mt, -200), P(hw, sh, zs), P(hw, jt, zs)], [1, 0, 0], flank);
  mid.face([P(-hw, jt, zm), P(hw, jt, zm), P(hw, mt - 2, zm), P(-hw, mt - 2, zm)], [0, 0, -1], [bore]);
  mid.face([P(-hw, mt - 2, zm), P(hw, mt - 2, zm), P(hw, mt, zm + 2), P(-hw, mt, zm + 2)], [0, 1, -1]);
  mid.face([P(-hw, mt, zm + 2), P(hw, mt, zm + 2), P(hw, mt, -200), P(fx, mt, zs), P(-fx, mt, zs), P(-hw, mt, -200)], [0, 1, 0]);
  both(mid, [P(hw, mt, -200), P(hw, sh, zs), P(fx, mt, zs)], [1, 1, 0]);
  mid.face([P(-hw, jt, zs), P(hw, jt, zs), P(hw, sh, zs), P(fx, mt, zs), P(-fx, mt, zs), P(-hw, sh, zs)], [0, 0, 1]);
  mid.face([P(-hw, jt, zm), P(hw, jt, zm), P(hw, jt, zs), P(-hw, jt, zs)], [0, -1, 0]);
  mid.build(m, HYPER_STEEL, HC, HYPER_EDGE);
  m.mirror(() => {
    // Bolts at the name plate's corners and down the slab's shoulders, and steel vanes standing in the heat well.
    for (const [z, y] of [[-0.3172, 0.0278], [-0.1735, 0.0278], [-0.3240, 0.0462], [-0.1815, 0.0462]] as const) hexX(m, HW - 0.0009, y, z, 1, 0.0017, HYPER_DARK);
    for (const z of [-0.352, -0.316, -0.272, -0.228]) m.at([0.0216, MID_TOP, z], [-Math.PI / 2, 0, 0], () => hexBolt(m, 0.0021, HYPER_DARK));
    m.use(HYPER_CORE);
    for (let i = 0; i < 5; i++) m.at([HW - 0.0034, 0.0314, FLAP_Z[0] + 0.0070 + i * 0.0068], [0.3, 0, 0], () => m.box(0.0052, 0.0170, 0.0014, 0.0003));
  });
  // The shutters over the wells, hinged along their top edge: the shot kicks them open and they fall shut as the fire dies.
  for (const [name, side] of [['flapR', 1], ['flapL', -1]] as const) {
    m.part(name, [side * HW, FLAP_Y, 0], () => {
      const lid = (): void => {
        const z0 = FLAP_Z[0] * 1000, z1 = FLAP_Z[1] * 1000;
        m.use(HYPER_STEEL);
        m.at([0.0010, 0, 0], null, () => m.side(O([[z0 + 1.5, -17.2], [z1 - 1.5, -17.2], [z1, 0], [z0, 0]], 1.6), 0.0018, {
          bevel: 0.0005, smooth: 2, holes: [0, 1, 2].map(i => O([[z0 + 6 + i * 11, -13.6], [z0 + 9.4 + i * 11, -13.6], [z0 + 13 + i * 11, -4.2], [z0 + 9.6 + i * 11, -4.2]], 0.8)),
        }));
        m.use(HYPER_DARK);
        m.at([0.0008, 0.0002, (FLAP_Z[0] + FLAP_Z[1]) / 2], null, () => m.cyl(0.0017, FLAP_Z[1] - FLAP_Z[0] + 0.0030, 10, 0.0004));
      };
      if (side > 0) lid(); else m.reflected(lid);
    });
  }
  if (m.decals.hypermag) {
    m.at([-HW + 0.0007, 0.037, -0.2475], [0, -Math.PI / 2, 0], () => m.decal('hypermag', 0.085, 0.02, 0xe2e6ea));
    m.at([HW - 0.0007, 0.037, -0.2475], [0, Math.PI / 2, 0], () => m.decal('hypermag', 0.085, 0.02, 0xe2e6ea));
  }

  // The rib: the roof's crests and trench carried forward to the front sight, slotted down each flank.
  const z0 = -330, z1 = -324;
  const x72 = roofX(72), v72 = ((72 - tr) * cx) / (cr - tr);
  const slots: Pocket[] = [];
  for (let index = 0; index < 7; index++) {
    const z = -308 + index * 24;
    slots.push({ loop: [P(rw, 61.2, z), P(rw, 61.2, z + 14), P(rw, 68.4, z + 11), P(rw, 68.4, z - 3)], depth: 0.0025, rim: 0.0004, glow: 'vent' });
  }
  const rib = new Solid();
  both(rib, [P(0, tr, z0), P(v72, 72, z0), P(cx, cr, z1), P(cx, cr, zs), P(0, tr, zs)], [-1, 1, 0]);
  both(rib, [P(cx, cr, z1), P(x72, 72, z0), P(rw, ry, z0), P(rw, ry, zs), P(cx, cr, zs)], [1, 0.5, 0]);
  both(rib, [P(rw, ry, z0), P(rw, mt, z0), P(rw, mt, -150), P(rw, ry, zs)], [1, 0, 0], slots);
  both(rib, [P(rw, mt, -150), P(fx, mt, zs), P(rw, ry, zs)], [1, 1, 0]);
  both(rib, [P(v72, 72, z0), P(x72, 72, z0), P(cx, cr, z1)], [0, 1, -1]);
  rib.face([
    P(-rw, mt, z0), P(rw, mt, z0), P(rw, ry, z0), P(x72, 72, z0), P(v72, 72, z0), P(0, tr, z0), P(-v72, 72, z0), P(-x72, 72, z0), P(-rw, ry, z0),
  ], [0, 0, -1]);
  rib.face([P(-fx, mt, zs), P(fx, mt, zs), P(rw, ry, zs), P(cx, cr, zs), P(0, tr, zs), P(-cx, cr, zs), P(-rw, ry, zs)], [0, 0, 1]);
  rib.face([P(-rw, mt, z0), P(rw, mt, z0), P(rw, mt, -150), P(fx, mt, zs), P(-fx, mt, zs), P(-rw, mt, -150)], [0, -1, 0]);
  rib.build(m, HYPER_STEEL, HC, HYPER_EDGE);

  // The front sight: a dark blade standing in the trench, a bar of light up its back.
  m.use(HYPER_DARK);
  m.side(O([[-326, tr + 0.5, 0], [-324.4, 87], [-314, 87], [-308, tr + 0.5, 0]], 0.5), 0.0046, { bevel: 0.0006, smooth: 2 });
  m.glow('sight', () => m.at([0, HYPER_SIGHT_Y, HYPER_POST_Z + 0.0002], [-0.32, 0, 0], () => m.box(0.0011, 0.0034, 0.0004, 0)));

  // The barrel's end: eight dark flats standing out of the slab's face in a bright collar, round only at the bore, its crown cut deep.
  m.use(HYPER_EDGE);
  m.at([0, 0, HYPER_MUZZLE + 0.0010], null, () => m.front(ngon(0, BORE, 0.0145, 8, Math.PI / 8), 0.0040, { bevel: 0.0011, smooth: 2, holes: [circle(0, BORE, 0.0080, 24)] }));
  m.use(HYPER_DARK);
  m.at([0, 0, HYPER_MUZZLE + 0.003], null, () => m.front(ngon(0, BORE, 0.0118, 8, Math.PI / 8), 0.0116, {
    bevel: 0.0012, smooth: 2, holes: [circle(0, BORE, 0.0076, 24)],
  }));
  m.use(STEEL);
  m.at([0, BORE, HYPER_MUZZLE], null, () => m.lathe([[0.0071, 0.0040, 0], [0.0077, 0.0040, 0], [0.0077, -0.0016, 0], [0.0071, -0.0008, 0], [0.0071, 0.0040, 0]], 24));

  // Behind the block: the barrel's hood, which the slide's ring runs back over, a brass band round it where the port shows it,
  // a thin line of light along its top, and the lug under it down to the frame.
  m.use(HYPER_DARK);
  m.at([0, 0, -0.0505], null, () => m.front(O([[-12.8, 35.5], [12.8, 35.5], [12.8, 59.8], [-12.8, 59.8]], 2.6), 0.083, { bevel: 0.001, smooth: 2 }));
  m.use(F.brass);
  m.at([0, 0, -0.024], null, () => m.front(O([[-13.1, 35.2], [13.1, 35.2], [13.1, 60.1], [-13.1, 60.1]], 2.7), 0.004, { bevel: 0.0005, smooth: 2 }));
  m.use(F.black);
  m.at([0, 0.06, -0.052], null, () => m.box(0.003, 0.0006, 0.036, 0.0002));
  m.glow('hyper', () => m.at([0, 0.0602, -0.052], null, () => m.box(0.0009, 0.0004, 0.032, 0)));
  m.use(F.steelDark);
  m.side(O([[-92, 24.2, 0], [-32, 24.2, 0], [-22, 35.6, 0], [-92, 35.6, 0]], 1), 0.018, { bevel: 0.001, smooth: 2 });
}

/**
 * The reflex sight's seat on the Twin Tail (part `rmrHyper`, inside the sight's own part, shown with the Hyper Mag): a dark
 * cradle across both crests ahead of the fins, an ear clamped down each roof slope, the trench running on under it as a
 * tunnel. The sight's own plate drops into its top, so the dot sits just over the fins' tips. Built where the Hyper Mag
 * moves the sight to (`HYPER_RMR_Y`, `HYPER_RMR_Z`).
 */
export function hyperCradle(m: Mesher): void {
  m.part('rmrHyper', [0, 0, 0], () => m.at([0, -HYPER_RMR_Y, -HYPER_RMR_Z], null, () => {
    const half: [number, number, number?][] = [[3.33, 72, 0], [17.5, 61.5, 0], [19.3, 62.9], [15.6, 71], [15.6, 77.8], [14.5, 78.9]];
    const outline = O([...half, ...half.map(([x, y, c]) => [-x, y, c] as [number, number, number?]).reverse()], 0.7);
    m.use(HYPER_DARK);
    m.at([0, 0, HYPER_RMR_Z], null, () => m.front(outline, 0.05, { bevel: 0.001, smooth: 2 }));
    m.mirror(() => {
      for (const z of [-0.016, 0.016]) hexX(m, 0.0156, 0.0746, HYPER_RMR_Z + z, 1, 0.0019, F.steelDark);
    });
  }));
}

/**
 * The Twin Tail's own compensator (shown in the stock one's place while both are fitted), in the slide's frame: y from the
 * frame's origin, z from the muzzle face. It carries the block's stacked slabs on: an upper block the middle slab's section,
 * bolted to its face and seated on the jaw's step, and under it a chin the jaw's width that hangs in front of the jaw's nose
 * and sticks out past the upper block, two raked slots cut through it. The upper block is three walls round the bore with two chambers between
 * them, each open through the top and through both flanks, so the gas leaves up and sideways; only a floor under the
 * chambers and a rail along each top corner join the walls.
 */
export function hyperCompBody(m: Mesher): void {
  const z0 = -0.0008;
  const zw = -0.072;
  const z1 = -COMP_LEN;
  /** Its seat on the jaw's step, the side ports' sill and lintel, and the top ports' half width. */
  const low = JAW_TOP * 1000 + 0.5;
  const top = MID_TOP * 1000;
  const cw = 30.5;
  const sill = 0.0285;
  const lintel = 0.0455;
  const tw = 13;
  const span = (a: number, b: number, fn: () => void) => m.at([0, 0, (a + b) / 2], null, fn);
  const section = O([[-cw, low, 1.5], [cw, low, 1.5], [cw, top, 5], [-cw, top, 5]], 1);
  const floor = O([[-cw, low, 1.5], [cw, low, 1.5], [cw, sill * 1000, 0], [-cw, sill * 1000, 0]], 0);
  const rail = O([[cw, lintel * 1000, 0], [cw, top - 5, 0], [cw - 5, top, 0], [tw, top, 0.6], [tw, top - 4.5, 0.6], [cw - 6, lintel * 1000, 0]], 0);
  const walls: [number, number][] = [[z0, -0.011], [-0.0365, -0.0445], [-0.064, zw]];
  const chambers: [number, number][] = [[-0.011, -0.0365], [-0.0445, -0.064]];
  m.use(HYPER_STEEL);
  for (const [a, b] of walls) span(a, b, () => m.front(section, a - b, { bevel: 0.0014, smooth: 2, holes: [circle(0, BORE, 0.0092, 18)] }));
  for (const [a, b] of chambers) {
    span(a, b, () => {
      m.front(floor, a - b + 0.003, { smooth: 2, capFront: false, capBack: false });
      m.mirror(() => m.front(rail, a - b + 0.003, { smooth: 2, capFront: false, capBack: false }));
    });
  }
  // The chambers dark inside, a rim's width in from every edge so the chamfers stay bright; a thin line of light on each sill.
  for (const [a, b] of chambers) {
    const length = a - b - 0.004;
    m.use(F.black);
    m.at([0, sill + 0.0003, (a + b) / 2], null, () => m.box(cw * 0.002 - 0.006, 0.0006, length, 0.0001));
    m.glow('vent', () => m.at([0, sill + 0.0007, (a + b) / 2], null, () => m.box(cw * 0.002 - 0.012, 0.0004, length - 0.006, 0)));
    // On the walls, either side of the bore: it stays open from the muzzle back to the barrel.
    for (const z of [a - 0.0016, b + 0.0016]) {
      m.mirror(() => m.at([(0.011 + cw / 1000 - 0.003) / 2, (sill + lintel) / 2, z], null, () => m.box(cw / 1000 - 0.003 - 0.011, lintel - sill - 0.003, 0.0006, 0.0001)));
    }
    m.glow('hyper', () => m.mirror(() => m.at([cw / 1000 - 0.002, sill + 0.0009, (a + b) / 2], null, () => m.box(0.0005, 0.0007, length - 0.004, 0))));
  }
  // The crown: a dark ring set into the front wall round the bore.
  m.use(HYPER_DARK);
  m.at([0, BORE, zw - 0.0002], null, () => m.lathe([[0.0092, 0.0016, 0], [0.0116, 0.0012], [0.012, -0.0006], [0.0092, -0.0006, 0]], 20));
  // The chin, hung in front of the jaw's nose.
  const nose = (HYPER_NOSE - HYPER_MUZZLE) * 1000 - 1.5;
  m.use(HYPER_STEEL);
  m.side(O([[nose, 23.5, 0], [z1 * 1000, 23.5, 2.5], [z1 * 1000, -38, 11], [nose, -38, 2]], 1), JAW_W * 2, {
    bevel: 0.002, smooth: 2,
    // Two raked slots through it, the pair in the slab's flank carried on.
    holes: [-44, -60].map(z => O([[z, -26], [z + 9, -26], [z + 3, 12], [z - 6, 12]], 1.4)),
  });
  // The jaw's grille carried on into the chin's face: steel bars standing over a dark well.
  m.use(F.black);
  m.at([0, -0.0035, z1 - 0.0002], null, () => m.box(0.0480, 0.0400, 0.0008, 0));
  m.glow('vent', () => m.at([0, -0.0035, z1 - 0.0007], null, () => m.box(0.0440, 0.0360, 0.0002, 0)));
  m.use(HYPER_DARK);
  for (let i = 0; i < 5; i++) m.at([0, -0.0196 + i * 0.0080, z1 - 0.0010], [0.35, 0, 0], () => m.box(0.0470, 0.0046, 0.0024, 0.0007));
  m.use(HYPER_EDGE);
  m.at([0, -0.0035, z1 - 0.0004], null, () => m.front(O([[-26, -22.5], [26, -22.5], [26, 22.5], [-26, 22.5]], 3), 0.0024, { bevel: 0.0008, smooth: 2, holes: [O([[-23.4, -19.9], [23.4, -19.9], [23.4, 19.9], [-23.4, 19.9]], 2)] }));
  // A bright collar round the bore, eight-sided like the barrel's.
  m.use(HYPER_EDGE);
  m.at([0, BORE, zw - 0.0006], null, () => m.lathe([[0.0122, 0.0012, 0], [0.0152, 0.0010, 0], [0.0148, -0.0010, 0.0006], [0.0126, -0.0014, 0.0005], [0.0122, 0.0012, 0]], 8, { a0: Math.PI / 8, a1: Math.PI / 8 + Math.PI * 2 }));
  // The bolts that hold it to the slab's face and the jaw's nose.
  m.mirror(() => {
    hexX(m, cw / 1000, 0.038, -0.0058, 1, 0.0023, HYPER_DARK);
    hexX(m, JAW_W, -0.0325, nose / 1000 - 0.0045, 1, 0.0021, HYPER_DARK);
    hexX(m, JAW_W, 0.018, nose / 1000 - 0.0045, 1, 0.0021, HYPER_DARK);
  });
}
