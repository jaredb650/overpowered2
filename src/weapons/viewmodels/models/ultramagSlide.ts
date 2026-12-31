/**
 * The Ultramag's slide and barrel. The slide is a dark, matt back with polished flats let on to its flanks, two bands of raked grooves
 * milled between them, a rolled nose, a long port open at the top, and a low swept rear sight. The lightened slide (`ultramagSlide`) has the
 * same back half and a front milled through over a straw-gold barrel. Stations and finishes: ultramagParts.ts.
 */
import type { ViewDef } from '../def';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { circle, poly, slotRow, type P2, type V2 } from '../kit/shapes';
import { hyperCradle, hyperShroud, hyperSlide } from './ultramagHyper';
import { openReflex } from './optics';
import { F } from '../kit/finishes';
import {
  BARREL, BLACK, BORE, BREECH, FRAME, GUNMETAL, GUNMETAL_TOP, MUZZLE, OXBLOOD, PORT, POST_Z, RACE_GOLD, RACE_SLIDE, REAR_Z, RMR_Z, ROUND_R, S, SIGHT,
  SIGHT_Y, SLIDE_REAR, STEEL, STEEL_DARK, SW, SY0, SY1, plateX, rounded, soft, steps,
} from './ultramagParts';

type DotLook = NonNullable<ViewDef['mods']>['ultramagDot'];

/** The core's half width: the polished flats stand on it, up to `SW`. */
const W = SW - 0.0012;
/** The flats' lower and upper edge. */
const FLAT0 = 0.0255;
const FLAT1 = 0.0530;
/** The rake of the grooves and of every end of a flat: z for y, top back. */
const RAKE = 0.16;
const raked = (z: number, y: number): number => z + (y - 0.039) * RAKE;
/** The two bands of grooves. */
const GRIP_FRONT: V2 = [-0.2730, -0.2180];
const GRIP_REAR: V2 = [0.0560, 0.0965];

/** The slide's cut, from behind: upright flanks to a shoulder, a facet leaning in, a rounded top at `top`. `cutIn` draws it in all round. */
function section(z: number, top = SY1, cutIn = 0, w = W): V3[] {
  const sh = Math.min(FLAT1, top - 0.0030);
  return rounded([
    [w - 0.0014 - cutIn, SY0 + cutIn, 0.0008], [w - cutIn, SY0 + 0.0014 + cutIn, 0.0008], [w - cutIn, sh - cutIn * 0.4, 0.0012],
    [w - 0.0040 - cutIn, sh + (top - sh) * 0.80 - cutIn, 0.0035], [w - 0.0088 - cutIn, top - cutIn, 0.0040],
  ]).map(([x, y]): V3 => [x, y, z]);
}

/** The rolled nose: how far the cut is drawn in, `d` back from the front face. */
const nose = (d: number): number => (d >= 0.013 ? 0 : 0.0034 * (1 - Math.sqrt(Math.max(0, 1 - (1 - d / 0.013) ** 2.4))));

/** A polished flat on both flanks from z0 to z1, its ends raked with the grooves. */
function flat(m: Mesher, z0: number, z1: number, finish: Finish, holes?: readonly V2[][]): void {
  m.use(finish);
  m.mirror(() => plateX(m, W - 0.0003, SW - W + 0.0003, t => m.side(poly([
    [raked(z0, FLAT0), FLAT0], [raked(z1, FLAT0), FLAT0], [raked(z1, FLAT1), FLAT1], [raked(z0, FLAT1), FLAT1],
  ], 0.0007, 2), t * 2, { bevel: 0.0006, holes }))); // twice as thick, half of it in the core: only the outer edge shows its bevel
}

/** A band of raked grooves on both flanks: square lands with a chamfer, the same height as the flats beside them. */
function grooves(m: Mesher, [z0, z1]: V2, pitch: number, finish: Finish): void {
  const n = Math.round((z1 - z0) / pitch);
  const step = (z1 - z0) / n;
  m.use(BLACK);
  m.mirror(() => plateX(m, W - 0.0006, 0.0008, t => m.side([
    [raked(z0, FLAT0 + 0.0008), FLAT0 + 0.0008], [raked(z1, FLAT0 + 0.0008), FLAT0 + 0.0008], [raked(z1, FLAT1 - 0.0008), FLAT1 - 0.0008], [raked(z0, FLAT1 - 0.0008), FLAT1 - 0.0008],
  ], t, { bevel: 0 })));
  m.use(finish);
  for (let i = 0; i < n; i++) {
    const a = z0 + (i + 0.20) * step, b = z0 + (i + 0.82) * step;
    m.mirror(() => plateX(m, W, SW - W, t => m.side([
      [raked(a, FLAT0), FLAT0], [raked(b, FLAT0), FLAT0], [raked(b, FLAT1), FLAT1], [raked(a, FLAT1), FLAT1],
    ], t * 2, { bevel: 0.00045, smooth: 10, capBack: false })));
  }
}

/** Fine ribs down the back that kill the glare under the sight line, from z0 to z1. */
function topRibs(m: Mesher, z0: number, z1: number, finish: Finish): void {
  const teeth: V2[] = [[-0.0066, SY1 - 0.001]];
  for (let i = 0; i < 7; i++) {
    const x = -0.0060 + i * 0.0020;
    teeth.push([x - 0.0006, SY1 + 0.0001], [x - 0.0003, SY1 + 0.0007], [x + 0.0003, SY1 + 0.0007], [x + 0.0006, SY1 + 0.0001]);
  }
  teeth.push([0.0066, SY1 - 0.001]);
  m.use(finish);
  m.at([0, 0, (z0 + z1) / 2], null, () => m.front(teeth, z1 - z0, { bevel: 0.0003, smooth: 10 }));
}

/** The rear sight: two ears swept up out of a low saddle, a square notch between them, a dot each side. */
function rearSight(m: Mesher): void {
  const top = SIGHT_Y + 0.0052;
  m.use(SIGHT);
  const base = (z0: number, z1: number, w: number, h: number): void => m.at([0, 0, (z0 + z1) / 2], null, () => m.front(poly([
    [-w, SY1 - 0.001, 0], [w, SY1 - 0.001, 0], [w - 0.0008, h, 0.0008], [-w + 0.0008, h, 0.0008],
  ], 0.0006), z1 - z0, { bevel: 0.0006 }));
  base(0.0800, 0.0985, 0.0116, SY1 + 0.0030);
  m.mirror(() => m.at([0.00575, 0, 0], null, () => m.side(poly([
    [0.0975, SY1 + 0.001, 0], [0.0972, top - 0.0006, 0.0006], [0.0940, top, 0.0008], [0.0900, top - 0.0001, 0.003], [0.0805, SY1 + 0.0028, 0.004], [0.0800, SY1 + 0.001, 0],
  ], 0.001, 4), 0.0073, { bevel: 0.0008 })));
  // The saddle's floor between them stays under the sight line.
  m.use(BLACK);
  m.at([0, SIGHT_Y - 0.0021, 0.0935], null, () => m.box(0.0050, 0.0008, 0.0070, 0));
  // Grooves across the ears' backs, and the elevation screw.
  m.mirror(() => { for (const y of [0.0024, 0.0040, 0.0088, 0.0104]) m.at([0.00575, SY1 + y, 0.0974], null, () => m.box(0.0058, 0.0005, 0.0006, 0)); });
  m.use(STEEL_DARK);
  m.at([0, SY1 + 0.0030, 0.0850], [-Math.PI / 2, 0, 0], () => m.cyl(0.0022, 0.0008, 14, 0.0003));
  m.glow('rear', () => m.mirror(() => m.at([0.0054, SIGHT_Y, 0.0976], null, () => m.cyl(0.0010, 0.0006, 12, 0))));
}

/** The front sight: a raked blade on a dovetailed foot, its lit fibre facing the eye. */
function frontSight(m: Mesher, fibre: boolean): void {
  m.use(SIGHT);
  m.at([0, SY1 + 0.0004, POST_Z - 0.0010], null, () => m.box(0.0100, 0.0022, 0.0150, 0.0005));
  m.side(poly([
    [POST_Z + 0.0050, SY1, 0], [POST_Z + 0.0037, SIGHT_Y + 0.0040, 0.0006], [POST_Z - 0.0006, SIGHT_Y + 0.0040, 0.0012], [POST_Z - 0.0085, SY1, 0],
  ], 0.0008, 4), 0.0050, { bevel: 0.0006 });
  m.glow('sight', () => m.at([0, SIGHT_Y, POST_Z + (fibre ? 0.0010 : 0.0042)], null, () => m.cyl(0.0016, fibre ? 0.0075 : 0.0010, 14, 0)));
}

/** From the port back: the rails either side of it, the breech, the swept hump, the rear grooves, the tail's plate. */
function rear(m: Mesher, body: Finish, back: Finish): void {
  const hump = (z: number): number => 0.0560 + (SY1 - 0.0560) * soft(z, 0.0200, 0.0385);
  m.use(back);
  m.loft([
    section(BREECH, hump(BREECH), 0.0008), section(BREECH + 0.0009, hump(BREECH)), ...steps(0.0190, 0.0390, 9).map(z => section(z, hump(z))), section(0.0600),
    section(SLIDE_REAR - 0.0030), section(SLIDE_REAR - 0.0012, SY1, 0.0005), section(SLIDE_REAR - 0.0003, SY1, 0.0014), section(SLIDE_REAR, SY1, 0.0024),
  ].reverse(), { capStart: true, capEnd: true, flip: true });

  // The port is open across the whole top, where the eye is in first person, and the right flank is cut down to a rail.
  const left: P2[] = [[-W, SY0 + 0.0014, 0.0008], [-W + 0.0014, SY0, 0.0008], [-W + 0.0056, SY0, 0.001], [-W + 0.0056, 0.0512, 0.001], [-W + 0.0010, 0.0530, 0.0012], [-W, 0.0515, 0.001]];
  const right: P2[] = [[W - 0.0050, SY0, 0.001], [W - 0.0014, SY0, 0.0008], [W, SY0 + 0.0014, 0.0008], [W, 0.0352, 0.0012], [W - 0.0050, 0.0362, 0.001]];
  m.at([0, 0, (PORT + BREECH) / 2], null, () => {
    for (const rail of [left, right]) m.front(poly(rail, 0.001), BREECH - PORT + 0.003, { capFront: false, capBack: false, bevel: 0 });
  });
  m.use(body);
  const long = (y1: number, z0: number, z1: number, sharp = 0.0008): V2[] => poly([[raked(z0, FLAT0), FLAT0], [z1, FLAT0], [z1, y1, sharp], [raked(z0, y1), y1]], 0.0008, 3);
  const thick = SW - W + 0.0003;
  m.at([-W - thick / 2 + 0.0003, 0, 0], null, () => m.side(long(0.0515, GRIP_FRONT[1] + 0.0012, raked(GRIP_REAR[0], 0.039) - 0.0030), thick, { bevel: 0.0005 }));
  // The right flat steps down under the port, then up again beside the extractor.
  m.at([W + thick / 2 - 0.0003, 0, 0], null, () => m.side(poly([
    [raked(GRIP_FRONT[1] + 0.0012, FLAT0), FLAT0], [GRIP_REAR[0] - 0.0030, FLAT0], [GRIP_REAR[0] + 0.0008, FLAT1], [BREECH + 0.0040, FLAT1, 0.004], [BREECH - 0.0030, 0.0352, 0.006],
    [PORT + 0.0040, 0.0352, 0.006], [PORT - 0.0050, FLAT1, 0.005], [raked(GRIP_FRONT[1] + 0.0012, FLAT1), FLAT1],
  ], 0.0008, 5), thick, { bevel: 0.0005 }));
  grooves(m, GRIP_REAR, 0.0037, body);
  flat(m, GRIP_REAR[1] + 0.0010, SLIDE_REAR - 0.0052, body);

  // The extractor: a long sprung claw let into the right flank behind the port, with its pin.
  m.use(BLACK);
  m.at([SW - 0.0001, 0.0452, 0.0325], null, () => m.box(0.0006, 0.0078, 0.0370, 0));
  m.use(STEEL);
  m.at([SW + 0.0002, 0, 0], null, () => m.side(poly([[0.0100, 0.0428, 0.0006], [0.0495, 0.0428, 0.002], [0.0495, 0.0476, 0.002], [0.0100, 0.0482, 0.0006]], 0.0008), 0.0014, { bevel: 0.0004 }));
  m.use(STEEL_DARK);
  m.at([SW + 0.0008, 0.0452, 0.0405], [0, Math.PI / 2, 0], () => m.cyl(0.0013, 0.0008, 12, 0.0002));

  // The breech face, and the claw's hook over the rim.
  m.use(STEEL);
  m.at([0, BORE, BREECH], null, () => m.cyl(0.0084, 0.0014, 20, 0.0003));
  m.at([SW - 0.0038, BORE - 0.0010, BREECH - 0.0024], null, () => m.box(0.0034, 0.0048, 0.0060, 0.0007));
  m.use(BLACK);
  m.at([0, BORE, BREECH - 0.0008], null, () => m.cyl(0.0012, 0.0004, 10, 0));

  // The tail, which the player looks at all day: a matt inset plate, a firing pin stop dovetailed into it, grooves either side.
  m.use(BLACK);
  m.at([0, 0, SLIDE_REAR - 0.0001], null, () => m.front(poly([[-0.0132, 0.0290, 0.0016], [0.0132, 0.0290, 0.0016], [0.0132, 0.0535, 0.0030], [0.0092, 0.0602, 0.0030], [-0.0092, 0.0602, 0.0030], [-0.0132, 0.0535, 0.0030]], 0.002, 4), 0.0008, { bevel: 0 }));
  m.use(back);
  m.mirror(() => { for (let i = 0; i < 6; i++) m.at([0.0098, 0.0315 + i * 0.0042, SLIDE_REAR + 0.0002], null, () => m.box(0.0052, 0.0024, 0.0014, 0.0005)); });
  m.use(STEEL_DARK);
  m.at([0, 0, SLIDE_REAR + 0.0004], null, () => m.front(poly([[-0.0062, 0.0296, 0.0008], [0.0062, 0.0296, 0.0008], [0.0062, 0.0530, 0.004], [0.0035, 0.0574, 0.004], [-0.0035, 0.0574, 0.004], [-0.0062, 0.0530, 0.004]], 0.002, 5), 0.0020, { bevel: 0.0006, holes: [circle(0, BORE, 0.0026, 18)] }));
  m.use(STEEL);
  m.at([0, BORE, SLIDE_REAR + 0.0004], null, () => m.cyl(0.0019, 0.0020, 14, 0.0006));
  rearSight(m);
}

/** The stock front: a rolled nose on a matt back, a polished flat each side of a band of grooves. */
function stockFront(m: Mesher): void {
  m.use(GUNMETAL_TOP);
  m.loft([
    ...[0, 0.0004, 0.0012, 0.0026, 0.0050, 0.0084, 0.0130].map(d => section(MUZZLE + d, SY1, nose(d))), section(-0.2), section(PORT - 0.0010), section(PORT, SY1, 0.0009),
  ], { capStart: true, capEnd: true });
  flat(m, MUZZLE + 0.0125, GRIP_FRONT[0] - 0.0012, GUNMETAL);
  grooves(m, GRIP_FRONT, 0.0037, GUNMETAL);
  topRibs(m, POST_Z + 0.0090, PORT - 0.0030, GUNMETAL_TOP);
  // The bush the barrel runs in.
  m.use(STEEL_DARK);
  m.at([0, BORE, MUZZLE], null, () => m.lathe([[0.0108, 0.0010, 0], [0.0146, 0.0010, 0], [0.0142, -0.0010, 0.0006], [0.0114, -0.0014, 0.0005], [0.0108, 0.0010, 0]], 32));
  if (m.decals.ultramag) m.at([-SW - 0.0002, 0.0395, -0.142], [0, -Math.PI / 2, 0], () => m.decal('ultramag', 0.066, 0.0110, 0xb4bac2));
}

/** The lightened front: four raked windows down each flank and three over the top, all cut through to the barrel. */
function lightFront(m: Mesher): void {
  const a = MUZZLE + 0.0300, b = PORT - 0.0220;
  const span = b - a, mid = (a + b) / 2;
  m.use(RACE_SLIDE);
  m.loft([...[0, 0.0004, 0.0012, 0.0026, 0.0050, 0.0084, 0.0130].map(d => section(MUZZLE + d, SY1, nose(d), SW - 0.0004)), section(a - 0.0006, SY1, 0, SW - 0.0004), section(a, SY1, 0.0006, SW - 0.0004)], { capStart: true, capEnd: true });
  m.loft([section(b, SY1, 0.0006, SW - 0.0004), section(b + 0.0006, SY1, 0, SW - 0.0004), section(PORT - 0.0008, SY1, 0, SW - 0.0004), section(PORT, SY1, 0.0008, SW - 0.0004)], { capStart: true, capEnd: true });
  m.mirror(() => {
    const lower = poly([[SW - 0.0048, SY0], [SW - 0.0016, SY0], [SW, SY0 + 0.0016], [SW, 0.0350], [SW - 0.0048, 0.0350]], 0.001);
    m.at([0, 0, mid], null, () => m.front(lower, span + 0.003, { bevel: 0.0008, capFront: false, capBack: false }));
    const upper = poly([
      [SW - 0.0046, 0.0545], [SW, 0.0545], [SW - 0.0042, 0.0635, 0.002], [SW - 0.0085, SY1, 0.002], [0.0102, SY1, 0.001], [0.0102, 0.0605], [SW - 0.0046, 0.0565],
    ], 0.0009);
    m.at([0, 0, mid], null, () => m.front(upper, span + 0.003, { bevel: 0.0008, capFront: false, capBack: false }));
    const wall = poly([[a - 0.001, 0.0345], [b + 0.001, 0.0345], [b + 0.001, 0.0560], [a - 0.001, 0.0560]], 0.0008);
    m.at([SW - 0.0022, 0, 0], null, () => m.side(wall, 0.0044, { bevel: 0.0009, holes: slotRow(a + 0.025, 0.0455, b - 0.025, 0.0455, 4, 0.026, 0.0112, 0.56) }));
  });
  for (const z of [-0.282, -0.224, -0.166, -0.108]) m.at([0, 0.0632, z], null, () => m.box(0.0218, 0.0052, 0.0115, 0.0011));
  m.use(OXBLOOD);
  m.mirror(() => m.at([SW - 0.0004, 0.0330, mid], null, () => m.box(0.0012, 0.0018, span - 0.014, 0.0004)));
  m.use(STEEL_DARK);
  m.at([0, BORE, MUZZLE], null, () => m.lathe([[0.0114, 0.0010, 0], [0.0146, 0.0010, 0], [0.0142, -0.0010, 0.0006], [0.0119, -0.0014, 0.0005], [0.0114, 0.0010, 0]], 32));
}

export function slide(m: Mesher): DotLook {
  let dotLook!: DotLook;
  m.part('slide', [0, BORE, 0], () => m.at([0, -BORE, 0], null, () => {
    // Hidden when the lightened slide or the Hyper Mag Rebarrel is fitted.
    m.part('slideStd', [0, 0, 0], () => {
      stockFront(m);
      rear(m, GUNMETAL, GUNMETAL_TOP);
      frontSight(m, false);
    });
    m.part('slideLight', [0, 0, 0], () => {
      lightFront(m);
      rear(m, RACE_SLIDE, GUNMETAL_TOP);
      frontSight(m, true);
    });
    // The Twin Tail's slide, which runs behind the fixed barrel block.
    m.part('slideHyper', [0, 0, 0], () => hyperSlide(m));

    // The open reflex sight rides on `slide`, so it cycles with whichever slide is on. On the Twin Tail it moves forward and up on to a
    // cradle of its own (`rmrHyper`, shown with the Hyper Mag).
    dotLook = openReflex(m, [0, SY1, RMR_Z], {
      name: 'rmr', scale: 1.12, riser: 0.0062, relief: 0.17, finish: { ...FRAME, rough: 0.5 }, accent: STEEL_DARK, modelScale: S, extra: () => hyperCradle(m),
    });
  }));
  return dotLook;
}

/** The barrel's hood in the port: a square block with rolled corners, the chamber's mouth at the back, a slot to see a round by. */
function hood(m: Mesher, finish: Finish): void {
  m.use(finish);
  const outline = poly([[-0.0128, 0.0355], [0.0128, 0.0355], [0.0128, 0.0595], [-0.0128, 0.0595]], 0.0034, 5);
  m.at([0, 0, (PORT - 0.004 + BREECH) / 2], null, () => m.front(outline, BREECH - PORT + 0.004, { bevel: 0.0014, holes: [circle(0, BORE, ROUND_R * 1.14, 24)] }));
  m.use(BLACK);
  m.at([0, BORE, BREECH - 0.054], null, () => m.cyl(ROUND_R * 1.16, 0.002, 14, 0));
  m.at([0, 0.0593, -0.0120], null, () => m.box(0.0050, 0.0010, 0.0230, 0.0003));
  m.use(F.brass);
  m.at([0, 0.0594, -0.0120], null, () => m.box(0.0032, 0.0010, 0.0205, 0.0004));
  // Two fine rings turned round the hood where it locks into the slide.
  m.use(BLACK);
  for (const z of [-0.0555, -0.0520]) m.at([0, 0, z], null, () => m.front(poly([[-0.0129, 0.0354], [0.0129, 0.0354], [0.0129, 0.0596], [-0.0129, 0.0596]], 0.0035, 5), 0.0009, { bevel: 0 }));
}

/** A round barrel to just past the slide's nose, crowned, with its bore. */
function tube(m: Mesher, finish: Finish, r: number): void {
  m.at([0, BORE, 0], null, () => {
    m.use(finish);
    m.lathe([[r, PORT - 0.002, 0], [r, MUZZLE - 0.0012, 0.0008], [r - 0.0014, MUZZLE - 0.0022, 0.0006], [0.0074, MUZZLE - 0.0014, 0.0004], [0.0066, MUZZLE + 0.0010, 0]], 32);
    m.use(BLACK);
    m.lathe([[0.0067, MUZZLE + 0.0009, 0], [0.0064, MUZZLE + 0.03, 0], [0, MUZZLE + 0.031, 0]], 20);
  });
}

export function barrel(m: Mesher): void {
  m.part('barrelStd', [0, 0, 0], () => {
    tube(m, BARREL, 0.0106);
    hood(m, STEEL);
  });
  m.part('barrelLight', [0, 0, 0], () => {
    tube(m, RACE_GOLD, 0.0112);
    m.use(STEEL_DARK);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      m.at([Math.cos(a) * 0.0108, BORE + Math.sin(a) * 0.0108, (PORT + MUZZLE) / 2], [0, 0, a], () => m.box(0.0014, 0.0026, PORT - MUZZLE - 0.034, 0.0003));
    }
    m.use(STEEL);
    m.at([0, 0.031, (PORT + MUZZLE) / 2], null, () => m.cyl(0.0042, PORT - MUZZLE - 0.01, 12, 0.0004));
    hood(m, RACE_GOLD);
  });
  // The Hyper Mag's fixed barrel block, from the slide's front to the jaw's nose.
  m.part('hyperShroud', [0, 0, 0], () => hyperShroud(m));
}
