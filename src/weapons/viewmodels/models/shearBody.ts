/**
 * The Shear's body: everything that stays still when it fires. The humped receiver with its steel cover, the star-wheel rear sight,
 * the two-piece ribbed handguard with its deep belly, the grip and trigger guard, and the solid stock on its folding hinge.
 */
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect, slot, type P2, type V2 } from '../kit/shapes';
import { knurl, rail, rivet, screwX } from '../kit/details';
import {
  BELLY, BLACK, BORE, COVER, DECK, FRAME, FURNITURE, FURNITURE_GRIP, FURNITURE_RIB, GUARD_FRONT, GUARD_REAR, GUIDE_Y, MAG_AT, MAG_CANT,
  REAR_Z, SIGHT_Y, STEEL_BLACK, STEEL_RAW, along, rounded, steps,
} from './shearParts';

/** Half the frame's and the cover's widths. */
const HALF = 0.0192;
const COVER_HALF = 0.0172;

/** A round pin head let into a flank, both sides. */
function pin(m: Mesher, x: number, y: number, z: number, r = 0.0028): void {
  m.mirror(() => m.at([x, y, z], [0, Math.PI / 2, 0], () => {
    m.use(BLACK);
    m.cyl(r + 0.0008, 0.0008, 20, 0);
    m.use(STEEL_RAW);
    m.at([0, 0, 0.0003], null, () => m.cyl(r, 0.0010, 18, 0.0004));
  }));
}

export function receiver(m: Mesher): void {
  // The frame: a long flat box, its back cut on the slope that makes the hump, its front raked under the handguard.
  m.use(FRAME);
  m.side(poly([
    [0.0870, BELLY, 0.003], [0.0870, 0.0400, 0.003], [0.0720, 0.0610, 0.001], [-0.1580, 0.0610, 0.001], [-0.1580, 0.0400, 0.003],
    [-0.1400, BELLY, 0.004],
  ], 0.002), HALF * 2, { bevel: 0.0020 });
  // The ledge down the bottom of each flank, and the raised panel over the grip with its clipped corner.
  m.mirror(() => {
    m.at([HALF, 0, 0], null, () => m.side(poly([
      [0.0850, 0.0224], [0.0850, 0.0310, 0.002], [-0.0360, 0.0310, 0.004], [-0.0430, 0.0224, 0.002],
    ], 0.0012), 0.0040, { bevel: 0.0012 }));
    m.at([HALF, 0, 0], null, () => m.side(poly([
      [0.0800, 0.0370, 0.002], [0.0800, 0.0425, 0.002], [0.0690, 0.0590, 0.002], [0.0130, 0.0590, 0.002], [0.0130, 0.0420, 0.003], [0.0180, 0.0370, 0.003],
    ], 0.002), 0.0022, { bevel: 0.0009 }));
    // The magazine housing's thicker front wall, and the step down to the handguard.
    m.at([HALF, 0, 0], null, () => m.side(poly([
      [-0.0530, 0.0224, 0.002], [-0.0530, 0.0340, 0.003], [-0.1080, 0.0340, 0.003], [-0.1240, 0.0500, 0.003], [-0.1560, 0.0500, 0.002],
      [-0.1560, 0.0410, 0.002], [-0.1395, 0.0224, 0.002],
    ], 0.002), 0.0032, { bevel: 0.0011 }));
  });
  pin(m, HALF + 0.0010, 0.0375, -0.1330, 0.0032);
  pin(m, HALF + 0.0020, 0.0267, 0.0660);
  pin(m, HALF + 0.0020, 0.0267, -0.0270, 0.0022);

  // The steel cover: narrower, round-shouldered, sloping off at the back, with a raised spine from the rear sight to the handguard.
  m.use(COVER);
  m.side(poly([
    [0.0755, 0.0570, 0.001], [0.0560, DECK, 0.004], [-0.1520, DECK, 0.002], [-0.1520, 0.0570, 0.001],
  ], 0.002), COVER_HALF * 2, { bevel: 0.0044, smooth: 50 });
  m.side(poly([
    [-0.0070, DECK - 0.002, 0.001], [-0.0110, DECK + 0.0040, 0.002], [-0.1520, DECK + 0.0040, 0.001], [-0.1520, DECK - 0.002],
  ], 0.001), 0.0240, { bevel: 0.0026, smooth: 50 });
  // The cover's seam on the frame: a black line down both sides, and the catch at its back end.
  m.use(BLACK);
  m.at([0, 0.0612, -0.0400], null, () => m.box(COVER_HALF * 2 + 0.0024, 0.0013, 0.2240, 0));
  m.use(STEEL_BLACK);
  m.at([0, DECK + 0.0036, -0.0170], null, () => m.box(0.0100, 0.0026, 0.0100, 0.0008));
  for (let i = 0; i < 3; i++) m.at([0, DECK + 0.0050, -0.0145 - i * 0.0026], null, () => m.box(0.0092, 0.0010, 0.0012, 0.0002));
  // Lightening cuts along the spine, dark floors in a steel frame.
  m.use(BLACK);
  for (const z of [-0.0440, -0.0740, -0.1040, -0.1340]) m.at([0, DECK + 0.0038, z], null, () => m.top(slot(0, -0.0080, 0, 0.0080, 0.0030, 6), 0.0008, { bevel: 0.0002 }));

  // Right: the ejection port, and the long slot its handle runs in.
  m.use(BLACK);
  m.at([COVER_HALF - 0.0002, 0, 0], null, () => m.side(poly([
    [-0.0280, 0.0635], [-0.0280, 0.0745, 0.002], [-0.0960, 0.0745, 0.002], [-0.0960, 0.0712, 0.001], [-0.1470, 0.0712, 0.002], [-0.1470, 0.0660, 0.002], [-0.0960, 0.0660, 0.001], [-0.0960, 0.0635],
  ], 0.0012), 0.0010, { bevel: 0.0002 }));
  m.use(STEEL_BLACK);
  // The deflector lip under the port.
  m.at([COVER_HALF + 0.0004, 0, 0], null, () => m.side(poly([[-0.0250, 0.0622], [-0.0250, 0.0640], [-0.0990, 0.0640], [-0.0990, 0.0622]], 0.0006), 0.0022, { bevel: 0.0006 }));

  // Left: the charging slot, its steel lips.
  m.use(BLACK);
  m.at([-COVER_HALF + 0.0002, 0, 0], null, () => m.side(slot(-0.0800, 0.0705, -0.1430, 0.0705, 0.0026, 6), 0.0010, { bevel: 0.0002 }));
  m.use(STEEL_BLACK);
  for (const dy of [-0.0036, 0.0036]) m.at([-COVER_HALF - 0.0002, 0.0705 + dy, -0.1115], null, () => m.box(0.0014, 0.0012, 0.0700, 0.0004));

  // Left: the sight rail the optics clamp to, a steel plate with a notch across its middle and a rivet each side of it.
  m.use(STEEL_BLACK);
  m.at([-HALF - 0.0016, 0, 0], null, () => m.side(poly([
    [0.0080, 0.0420, 0.002], [0.0080, 0.0520, 0.002], [0.0030, 0.0566, 0.002], [-0.0800, 0.0566, 0.002], [-0.0860, 0.0520, 0.002], [-0.0860, 0.0420, 0.002],
  ], 0.0015), 0.0044, { bevel: 0.0014 }));
  m.at([-HALF - 0.0044, 0, 0], null, () => {
    for (const [a, b] of [[0.0050, -0.0320], [-0.0440, -0.0830]] as const) m.side(rect(b, 0.0450, a, 0.0530, 0.0014), 0.0024, { bevel: 0.0008 });
  });
  for (const z of [-0.0130, -0.0640]) m.at([-HALF - 0.0054, 0.0490, z], [0, -Math.PI / 2, 0], () => rivet(m, 0.0026, STEEL_RAW));
  // The burst line: a thin strip of light let into the frame ahead of the rail.
  m.use(BLACK);
  m.at([-HALF - 0.0001, 0.0560, -0.1205], null, () => m.box(0.0012, 0.0034, 0.0560, 0.0004));
  m.glow('status', () => m.at([-HALF - 0.0006, 0.0560, -0.1205], null, () => m.box(0.0006, 0.0011, 0.0520, 0)));

  // Markings.
  m.at([-HALF - 0.0013, 0.0480, 0.0400], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.036, 0.0046, 0xa9afb8));
  m.at([HALF + 0.0013, 0.0480, 0.0410], [0, Math.PI / 2, 0], () => m.decal('serial', 0.036, 0.0046, 0xa9afb8));

  // The mouth the magazine goes up into, leaning with it, and the catch behind.
  m.use(FRAME);
  m.at([MAG_AT[0], MAG_AT[1], MAG_AT[2]], [0, 0, MAG_CANT], () => {
    m.at([0, 0.0010, 0], null, () => m.top(rect(-0.0168, -0.0405, 0.0168, 0.0405, 0.004), 0.0130, {
      bevel: 0.0016, holes: [rect(-0.0126, -0.0355, 0.0126, 0.0355, 0.002)],
    }));
  });
  m.use(STEEL_BLACK);
  m.at([0.0020, 0.0060, -0.0340], [-0.16, 0, MAG_CANT], () => {
    m.side(poly([[0.0034, 0.0130], [-0.0036, 0.0130], [-0.0036, -0.0120, 0.002], [0.0030, -0.0205, 0.002], [0.0058, -0.0190, 0.002], [0.0018, -0.0060, 0.003]], 0.0012), 0.0130, { bevel: 0.0010 });
  });
}

/** The selector on the left over the trigger: a lever on its disc, a thumb pad at the end. The fast sear brings its own. */
export function selector(m: Mesher): void {
  m.part('selector', [-HALF - 0.0022, 0.0340, 0.0180], () => {
    m.use(STEEL_RAW);
    m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0062, 0.0030, 22, 0.0007));
    m.use(STEEL_BLACK);
    m.at([-0.0014, 0, 0], null, () => m.side(poly([
      [-0.0030, -0.0032, 0.002], [0.0260, -0.0004, 0.002], [0.0300, 0.0030, 0.002], [0.0260, 0.0044, 0.002], [-0.0030, 0.0036, 0.002],
    ], 0.001), 0.0026, { bevel: 0.0008 }));
    for (let i = 0; i < 4; i++) m.at([-0.0030, 0.0022, 0.0205 + i * 0.0022], [0.1, 0, 0], () => m.box(0.0014, 0.0048, 0.0010, 0.0003));
  });
}

/** One leaf of the rear sight's wheel, standing up in the XY plane from the hub, its peep on the sight line. */
function leaf(m: Mesher): void {
  const peep = SIGHT_Y - 0.0842;
  const head: P2[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = -0.55 + (i / 10) * (Math.PI + 1.1);
    head.push([Math.cos(a) * 0.0064, peep + Math.sin(a) * 0.0064, 0]);
  }
  m.front(poly([[0.0030, 0.0010], ...head, [-0.0030, 0.0010]], 0), 0.0024, { bevel: 0.0006, smooth: 40, holes: [circle(0, peep, 0.0043, 20)] });
}

/**
 * The rear sight: five peeps round a hub that leans back at 45 degrees, so the one in use stands upright on the sight line and the
 * rest lie round it like petals. It sits in a saddle whose two wings curl up at the ends.
 */
export function rearSight(m: Mesher): void {
  m.use(STEEL_BLACK);
  m.at([0, DECK, REAR_Z - 0.001], null, () => m.box(0.0290, 0.0050, 0.0560, 0.0014));
  m.part('irons', [0, 0, 0], () => {
    m.use(STEEL_BLACK);
    m.mirror(() => m.at([0.0132, 0, REAR_Z], null, () => m.side(poly([
      [0.0290, DECK - 0.001], [0.0310, DECK + 0.0125, 0.002], [0.0258, DECK + 0.0132, 0.002], [0.0170, DECK + 0.0062, 0.010],
      [0, DECK + 0.0036, 0.016], [-0.0170, DECK + 0.0062, 0.010], [-0.0258, DECK + 0.0132, 0.002], [-0.0310, DECK + 0.0125, 0.002], [-0.0290, DECK - 0.001],
    ], 0.002, 6), 0.0030, { bevel: 0.0009, smooth: 45 })));
    m.at([0, 0.0842, REAR_Z], [Math.PI / 4, 0, 0], () => {
      for (let i = 0; i < 5; i++) {
        m.use(i === 0 ? STEEL_BLACK : COVER);
        m.at([0, 0, 0], [0, (i / 5) * Math.PI * 2, 0], () => m.at([0, 0, 0], [-Math.PI / 4, 0, 0], () => leaf(m)));
      }
      m.at([0, 0.0010, 0], [Math.PI / 2, 0, 0], () => knurl(m, 0.0056, 0.0062, STEEL_BLACK, 16, 0.0006));
      m.use(STEEL_RAW);
      m.at([0, 0.0046, 0], [-Math.PI / 2, 0, 0], () => m.cyl(0.0036, 0.0018, 16, 0.0006));
      m.use(BLACK);
      m.at([0, 0.0056, 0], [-Math.PI / 2, 0, 0.4], () => m.box(0.0050, 0.0009, 0.0004, 0));
    });
  });
}

/** The lower handguard: z, half width at the palm, belly. Deep at the back, drawn up and in to the front. */
const LOWER: readonly (readonly [z: number, half: number, belly: number])[] = [
  [-0.1400, 0.0222, 0.0010], [-0.1620, 0.0232, -0.0004], [-0.1850, 0.0232, 0.0010], [-0.2100, 0.0226, 0.0050], [-0.2400, 0.0218, 0.0096],
  [-0.2750, 0.0211, 0.0130], [-0.3150, 0.0207, 0.0148], [GUARD_FRONT, 0.0204, 0.0152],
];
const SPLIT = 0.0446;

function lowerSection(z: number, grow = 0, top = SPLIT): V2[] {
  const w = along(LOWER, z, 1) + grow;
  const y = along(LOWER, z, 2) - grow;
  return rounded([[w * 0.56, y, 0.006], [w * 0.92, y + 0.0095, 0.008], [w, Math.max(y + 0.0180, 0.0270), 0.006], [w * 0.985, top, 0.0008]]);
}

/** The handguard: the smooth-bellied lower half with its wrapped ribs, the finned upper half, and the steel cap at the front. */
export function handguard(m: Mesher): void {
  const ring = (z: number, s: V2[]): V3[] => s.map(([x, y]): V3 => [x, y, z]);
  // The lower half.
  m.use(FURNITURE);
  m.loft(steps(-0.1420, GUARD_FRONT, 18).map(z => ring(z, lowerSection(z))), { capStart: true, capEnd: true });
  m.use(FURNITURE_RIB);
  // The square lip it starts with, then the ribs.
  m.at([0, 0, -0.1500], null, () => m.front(lowerSection(-0.1500, 0.0014, 0.0370), 0.0200, { bevel: 0.0014, smooth: 45 }));
  for (let i = 0; i < 14; i++) {
    const z = -0.1755 - i * 0.0125;
    m.at([0, 0, z], null, () => m.front(lowerSection(z, 0.0013, SPLIT - 0.0032), 0.0074, { bevel: 0.0012, smooth: 45 }));
  }

  // The upper half: fins over a core, open to the dark along their lower half so the barrel can breathe.
  const upper = (g: number): V2[] => rounded([[0.0206 - g, 0.0448 + g], [0.0206 - g, 0.0660, 0.006], [0.0128 - g * 0.6, 0.0868 - g, 0.0075]], 0.0010);
  const mid = (GUARD_REAR + GUARD_FRONT) / 2;
  const len = GUARD_REAR - GUARD_FRONT;
  m.use(FURNITURE);
  m.at([0, 0, mid], null, () => m.front(rounded([[0.0186, 0.0650, 0.001], [0.0186, 0.0668, 0.004], [0.0114, 0.0852, 0.0068]], 0.001), len - 0.004, { bevel: 0.0010, smooth: 45 }));
  m.use(BLACK);
  m.at([0, 0.0560, mid], null, () => m.box(0.0300, 0.0190, len - 0.006, 0.0010));
  m.use(FURNITURE_RIB);
  for (let i = 0; i < 18; i++) m.at([0, 0, -0.1640 - i * 0.0106], null, () => m.front(upper(0), 0.0058, { bevel: 0.0011, smooth: 45 }));
  // The belts: one through the fins' middle, one where the two halves meet.
  m.use(FURNITURE);
  m.mirror(() => {
    m.at([0.0198, 0.0668, mid], null, () => m.box(0.0030, 0.0034, len - 0.002, 0.0008));
    m.at([0.0198, 0.0464, mid], null, () => m.box(0.0034, 0.0036, len - 0.002, 0.0009));
  });
  m.at([0, 0, GUARD_REAR - 0.0030], null, () => m.front(upper(-0.0005), 0.0100, { bevel: 0.0014, smooth: 45 }));

  // The cap: steel, the barrel through it and the guide tube under that.
  m.use(STEEL_BLACK);
  const cap = rounded([[0.0112, 0.0150, 0.005], [0.0196, 0.0250, 0.007], [0.0202, 0.0640, 0.006], [0.0122, 0.0850, 0.007]]);
  m.at([0, 0, GUARD_FRONT - 0.0012], null, () => m.front(cap, 0.0056, { bevel: 0.0012, smooth: 45, holes: [circle(0, BORE, 0.0122, 24)] }));
  m.mirror(() => screwX(m, 0.0205, 0.0350, GUARD_FRONT + 0.0070, 1, 0.0022));

  // Right: the takedown lever on its pivot, lying along the fins.
  m.at([0.0214, 0, 0], null, () => {
    m.use(STEEL_BLACK);
    m.side(poly([
      [-0.1510, 0.0560, 0.002], [-0.1510, 0.0700, 0.003], [-0.1660, 0.0700, 0.003], [-0.1760, 0.0640, 0.004], [-0.2010, 0.0640, 0.001],
      [-0.2010, 0.0720, 0.001], [-0.2060, 0.0720, 0.001], [-0.2060, 0.0560, 0.002], [-0.1760, 0.0570, 0.004],
    ], 0.0015), 0.0034, { bevel: 0.0010 });
    m.use(STEEL_RAW);
    m.at([0.0012, 0.0630, -0.1585], [0, Math.PI / 2, 0], () => m.cyl(0.0040, 0.0028, 20, 0.0006));
  });
}

/** The grip's cuts, top to bottom: front and back edges `[z, y]`, half width. Straight-backed, a hooked heel at the front of the foot. */
const GRIP: readonly (readonly [fz: number, fy: number, bz: number, by: number, half: number])[] = [
  [0.0440, 0.0260, 0.1000, 0.0260, 0.0140], [0.0450, 0.0120, 0.0985, 0.0150, 0.0146], [0.0475, -0.0040, 0.0945, 0.0010, 0.0148],
  [0.0520, -0.0260, 0.0960, -0.0190, 0.0150], [0.0575, -0.0480, 0.1010, -0.0400, 0.0153], [0.0625, -0.0680, 0.1065, -0.0600, 0.0155],
  [0.0640, -0.0800, 0.1100, -0.0745, 0.0160], [0.0610, -0.0870, 0.1118, -0.0835, 0.0166], [0.0615, -0.0935, 0.1118, -0.0905, 0.0160],
];
const GRIP_ROWS = GRIP.map((r, i) => [i, ...r]);

function gripRing(t: number, grow = 0): V3[] {
  const [fz, fy, bz, by, half] = [1, 2, 3, 4, 5].map(c => along(GRIP_ROWS, t * (GRIP.length - 1), c)) as [number, number, number, number, number];
  return Array.from({ length: 32 }, (_, i): V3 => {
    const a = -i / 32 * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const u = Math.sign(c) * Math.abs(c) ** 0.72;
    const k = 1 + 2 * grow / Math.hypot(bz - fz, by - fy);
    return [Math.sign(s) * Math.abs(s) ** 0.62 * (half + grow) * (1 + 0.05 * u), (fy + by) / 2 + (by - fy) / 2 * u * k, (fz + bz) / 2 + (bz - fz) / 2 * u * k];
  });
}

export function gripAndGuard(m: Mesher): void {
  m.use(FURNITURE);
  m.loft(steps(0, 1, 28).map(t => gripRing(t)), { capStart: true, capEnd: true });
  // The chequered panel let into each side, inside a plain border.
  m.use(FURNITURE_GRIP);
  m.mirror(() => m.at([0.0141, 0, 0], null, () => m.side(poly([
    [0.0590, -0.0100, 0.003], [0.0870, -0.0070, 0.003], [0.0880, -0.0220, 0.010], [0.0965, -0.0640, 0.003], [0.0700, -0.0680, 0.003], [0.0605, -0.0260, 0.010],
  ], 0.002, 5), 0.0030, { bevel: 0.0008, smooth: 45 })));
  m.use(STEEL_BLACK);
  m.at([0, -0.0925, 0.0865], [Math.PI / 2, 0, 0], () => m.cyl(0.0050, 0.0020, 18, 0.0005));

  // The guard: a bent steel strap, square at the front, easing up into the grip.
  m.use(STEEL_BLACK);
  m.side(poly([
    [-0.0340, 0.0230], [-0.0340, -0.0150, 0.008], [-0.0270, -0.0240, 0.006], [0.0440, -0.0240, 0.008], [0.0540, -0.0100, 0.006], [0.0540, -0.0010],
    [0.0514, -0.0010], [0.0514, -0.0090, 0.006], [0.0428, -0.0216, 0.006], [-0.0258, -0.0216, 0.006], [-0.0314, -0.0140, 0.006], [-0.0314, 0.0230],
  ], 0.001, 5), 0.0126, { bevel: 0.0007, smooth: 45 });
  // The trigger group's floor.
  m.at([0, BELLY + 0.0004, 0.0060], null, () => m.box(0.0200, 0.0030, 0.0800, 0.0008));
}

/** The stock, hinge to butt: z, comb, belly, half width. A level comb and a belly that falls away to a deep toe. */
const STOCK: readonly (readonly [z: number, top: number, bottom: number, half: number])[] = [
  [0.1240, 0.0508, 0.0170, 0.0122], [0.1400, 0.0512, 0.0150, 0.0132], [0.1650, 0.0514, 0.0098, 0.0145], [0.2000, 0.0514, -0.0010, 0.0158],
  [0.2400, 0.0512, -0.0140, 0.0168], [0.2850, 0.0508, -0.0290, 0.0176], [0.3280, 0.0504, -0.0430, 0.0180],
];

function stockRing(z: number, grow = 0, back = 0): V3[] {
  const w = along(STOCK, z, 3) + grow, top = along(STOCK, z, 1) + grow, low = along(STOCK, z, 2) - grow;
  return rounded([[w * 0.62, low, 0.006], [w, low + 0.0110, 0.010], [w * 0.97, top - 0.0130, 0.009], [w * 0.55, top, 0.0065]]).map(([x, y]): V3 => [x, y, z + back]);
}

export function stock(m: Mesher): void {
  // The hinge: a steel block pinned to the receiver, a fat vertical pin on its right, the catch on its left.
  m.use(STEEL_BLACK);
  m.side(poly([[0.0850, 0.0225], [0.0850, 0.0440, 0.002], [0.0960, 0.0520, 0.003], [0.1210, 0.0520, 0.001], [0.1210, 0.0180, 0.001], [0.1010, 0.0180, 0.003]], 0.002), 0.0250, { bevel: 0.0018 });
  m.at([0.0128, 0.0345, 0.1170], [Math.PI / 2, 0, 0], () => m.cyl(0.0058, 0.0390, 22, 0.0010));
  m.use(STEEL_RAW);
  m.at([0.0128, 0.0345, 0.1170], [Math.PI / 2, 0, 0], () => m.cyl(0.0030, 0.0424, 16, 0.0006));
  m.use(BLACK);
  for (const y of [0.0250, 0.0440]) m.at([0.0128, y, 0.1170], [Math.PI / 2, 0, 0], () => m.cyl(0.0060, 0.0009, 22, 0));
  m.use(STEEL_BLACK);
  m.at([-0.0132, 0.0350, 0.1040], [0, Math.PI / 2, 0], () => knurl(m, 0.0062, 0.0040, STEEL_BLACK, 18, 0.0005));
  m.at([0.0126, 0.0335, 0.0985], [0, Math.PI / 2, 0], () => {
    m.use(BLACK);
    m.cyl(0.0064, 0.0014, 24, 0);
    m.use(STEEL_RAW);
    m.at([0, 0, 0.0008], null, () => m.cyl(0.0054, 0.0016, 22, 0.0006));
    m.use(BLACK);
    m.at([0, 0, 0.0016], null, () => m.cyl(0.0022, 0.0006, 6, 0));
  });
  // The steel ferrule the stock grows out of, then the one solid moulding.
  m.use(STEEL_BLACK);
  m.loft([0.1205, 0.1295].map(z => stockRing(Math.max(z, 0.1240), 0.0009, z < 0.124 ? z - 0.1240 : 0)), { capStart: true, capEnd: true });
  m.use(FURNITURE);
  m.loft(steps(0.1285, 0.3280, 16).map(z => stockRing(z)), { capStart: true, capEnd: true });
  // A shallow raised cheek on each side with a grooved lower edge.
  m.use(FURNITURE_RIB);
  m.mirror(() => {
    const cheek = poly([[0.1500, 0.0400, 0.003], [0.3180, 0.0390, 0.003], [0.3180, -0.0180, 0.006], [0.1620, 0.0230, 0.006]], 0.003, 5);
    m.at([0.0148, 0, 0.2350], [0, 0.026, 0], () => m.at([0, 0, -0.2350], null, () => m.side(cheek, 0.0042, { bevel: 0.0014, smooth: 45 })));
  });
  // The sling bar near the heel, and the rubber butt.
  m.use(BLACK);
  m.mirror(() => m.at([0.0180, 0.0440, 0.3080], null, () => m.box(0.0010, 0.0042, 0.0110, 0.0004)));
  m.use(F.rubber);
  m.loft([[0.0004, -0.0006], [0.0012, 0.0010], [0.0012, 0.0100], [-0.0010, 0.0126]].map(([grow, back]) => stockRing(0.3280, grow!, back!)), { capStart: true, capEnd: true });
  m.use(BLACK);
  for (let i = 0; i < 15; i++) m.at([0, 0.0420 - i * 0.0058, 0.3406], null, () => m.box(0.0230, 0.0014, 0.0012, 0.0002));
}

/** The bracket an optic stands on: a shoe clamped to the left rail, an arm up round the cover, a short rail over the bore. */
export function opticMount(m: Mesher, name: string): void {
  m.part(name, [0, 0, 0], () => {
    m.use(STEEL_BLACK);
    m.at([-HALF - 0.0068, 0, 0], null, () => m.side(poly([
      [-0.0050, 0.0420, 0.003], [-0.0050, 0.0720, 0.004], [-0.0130, 0.0890, 0.003], [-0.0670, 0.0890, 0.003], [-0.0750, 0.0720, 0.004], [-0.0750, 0.0420, 0.003],
    ], 0.002), 0.0040, { bevel: 0.0012, holes: [poly([[-0.0230, 0.0620, 0.003], [-0.0260, 0.0800, 0.003], [-0.0540, 0.0800, 0.003], [-0.0570, 0.0620, 0.003]], 0.002)] }));
    m.at([-0.0085, 0.0885, -0.0400], null, () => m.box(0.0370, 0.0040, 0.0560, 0.0012));
    m.at([0, 0.0900, 0], null, () => rail(m, -0.0020, -0.0820, 0.0206, STEEL_BLACK));
    m.at([-HALF - 0.0106, 0.0490, -0.0400], [0, Math.PI / 2, 0], () => knurl(m, 0.0078, 0.0050, STEEL_BLACK, 20, 0.0006));
    m.use(STEEL_RAW);
    m.at([-HALF - 0.0134, 0.0490, -0.0400], [0, Math.PI / 2, 0], () => m.cyl(0.0028, 0.0010, 14, 0.0003));
  });
}

/** The short rail pad the light or the laser clamps to, on the left (-1) or right (1) of the lower handguard. */
export function sidePad(m: Mesher, name: string, side: 1 | -1): void {
  m.part(name, [0, 0, 0], () => {
    m.use(STEEL_BLACK);
    m.at([side * 0.0212, 0.0360, -0.3180], [0, 0, side * -Math.PI / 2], () => rail(m, -0.024, 0.024, 0.0150, STEEL_BLACK));
  });
}
/** Keeps the guide tube's axis next to the cap it comes out of. */
export const GUIDE_FROM: V3 = [0, GUIDE_Y, GUARD_FRONT + 0.004];
