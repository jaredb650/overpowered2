/**
 * The Harrow's stocks that bring their own end cap: the polymer stock (`harrowPoly`) and the skeleton stock (`harrowSkeleton`).
 * On a gun of this family the stock IS the back of the receiver: a cap slides up over the rear of it and two pins go through. So
 * each draws the cap as part of itself, a sleeve over the receiver's end, and the receiver's own (`cap762`, `cap9`, `cap556`)
 * comes off (`dressHarrow`, harrow.ts). The sleeve goes over all three receivers.
 */
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { poly, type V2 } from '../kit/shapes';
import { POLY_BODY, POLY_DARK, STEEL_BRIGHT } from './harrowParts';

/** The polymer stock's moulding: matte black with a slight sheen. */
const POLY_STOCK: Finish = { color: 0x18191c, rough: 0.5, metal: 0.04, wear: 0 };
/** Its steel end cap. */
const CAP: Finish = { color: 0x2c2f34, rough: 0.42, metal: 0.78, wear: 0.06 };

/** Where the sleeve meets the receiver, and where it stops being a sleeve. */
const SLEEVE_FRONT = 0.1165;
const SLEEVE_BACK = 0.1400;
/** Half the sleeve's outline, bottom to top: a millimetre proud of the widest receiver all the way round. */
const SLEEVE: readonly V2[] = [[0.0208, -0.0086], [0.0232, -0.0040], [0.0238, 0.0200], [0.0238, 0.0560], [0.0158, 0.0778]];

/** A half outline made whole, its corners rounded. The same number of points for every half outline, so any two can be lofted. */
const outline = (half: readonly V2[]): V2[] => poly([...half, ...[...half].reverse().map(([x, y]): V2 => [-x, y])].map(([x, y]) => [x, y, 0.0026] as const), 0.0026, 4);

/** The end cap: the sleeve, then a skin drawn in to each `[z, half outline]` of `back` in turn. Every half outline has five corners. */
function endCap(m: Mesher, finish: Finish, back: readonly (readonly [z: number, half: readonly V2[]])[]): void {
  m.use(finish);
  m.at([0, 0, (SLEEVE_FRONT + SLEEVE_BACK) / 2], null, () => m.front(outline(SLEEVE), SLEEVE_BACK - SLEEVE_FRONT, { bevel: 0.0012, smooth: 45 }));
  const ring = (half: readonly V2[], z: number): V3[] => outline(half).map(([x, y]): V3 => [x, y, z]);
  const first = SLEEVE.map(([x, y]): V2 => [x - 0.0010, y]);
  m.loft([ring(first, SLEEVE_BACK - 0.002), ...back.map(([z, half]) => ring(half, z))], { capStart: true, capEnd: true });
}

/** A cross pin through the cap, its head and slot, both sides. */
function pins(m: Mesher, x: number, at: readonly V2[], r = 0.0036): void {
  m.mirror(() => {
    for (const [z, y] of at) m.at([x, y, z], [0, Math.PI / 2, 0], () => {
      m.use(F.black);
      m.cyl(r + 0.0011, 0.0012, 22, 0);
      m.use(STEEL_BRIGHT);
      m.at([0, 0, 0.0004], null, () => m.cyl(r, 0.0014, 20, 0.0005));
      m.use(F.black);
      m.at([0, 0, 0.0011], [0, 0, 0.7], () => m.box(r * 1.3, 0.0008, 0.0006, 0));
    });
  });
}

/**
 * The polymer stock: a dark steel end cap over the back of the receiver, its top falling steeply to the neck, two pins low
 * through it; the moulded body straight on from it, its neck dipping into a long flat comb, the underside running down at an
 * angle to a deep butt; a separate wider rubber butt pad with a grooved face, two recessed bolt heads and a sling loop.
 */
export function polymerStock(m: Mesher): void {
  const neck: readonly V2[] = [[0.0168, -0.0070], [0.0184, -0.0040], [0.0188, 0.0180], [0.0186, 0.0480], [0.0108, 0.0590]];
const between = (a: readonly V2[], b: readonly V2[], k: number): V2[] => a.map(([x, y], i): V2 => [x + (b[i]![0] - x) * k, y + (b[i]![1] - y) * k]);
  endCap(m, CAP, [[0.1430, between(SLEEVE, neck, 0.10)], [0.1500, between(SLEEVE, neck, 0.34)], [0.1700, between(SLEEVE, neck, 0.92)], [0.1760, neck], [0.2065, neck]]);
  // The lip where the sleeve ends, and a pressed rib along each flank.
  m.use(CAP);
  m.mirror(() => m.at([0.0190, 0.0310, 0.1890], null, () => m.box(0.0018, 0.0060, 0.0270, 0.0008)));
  pins(m, 0.0238, [[0.1290, 0.0030]]);
  pins(m, 0.0190, [[0.1880, 0.0060]]);

  // The polymer body: the neck's top dips from the adapter into the comb, the comb runs flat to the butt, the underside runs
  // down at an angle from the adapter to the butt's toe.
  m.use(POLY_STOCK);
  m.side(poly([
    [0.204, 0.0565], [0.219, 0.0555, 0.010], [0.244, 0.0435, 0.016], [0.397, 0.0435, 0.003],
    [0.398, -0.0585, 0.003], [0.204, -0.002, 0.003],
  ], 0.002), 0.0348, { bevel: 0.0042, smooth: 45 });
  // A thin parting line where the neck meets the adapter.
  m.use(F.black);
  m.at([0, 0.026, 0.2085], null, () => m.box(0.0352, 0.058, 0.0012, 0.0003));

  // The butt pad, a separate wider rubber piece, its rear face a little raked and finely grooved.
  m.use(F.rubber);
  const top: V2 = [0.4215, 0.0425];
  const toe: V2 = [0.4165, -0.0645];
  m.side(poly([
    [0.3955, 0.0448], [0.419, 0.0448, 0.002], top, toe, [0.411, -0.0672, 0.002], [0.3955, -0.0598],
  ], 0.0018), 0.0382, { bevel: 0.0024 });
  const rake = Math.atan2(top[0] - toe[0], top[1] - toe[1]);
  m.use(F.black);
  for (let i = 0; i < 26; i++) {
    const t = (i + 0.5) / 26;
    const z = toe[0] + (top[0] - toe[0]) * (0.05 + t * 0.9);
    const y = toe[1] + (top[1] - toe[1]) * (0.05 + t * 0.9);
    m.at([0, y, z + 0.0004], [-rake, 0, 0], () => m.box(0.031, 0.0011, 0.0014, 0.0002));
  }

  // Two round recessed bolt heads near the butt, both sides: a raised ring, its dark well, the head.
  m.mirror(() => {
    for (const y of [0.0045, -0.029]) {
      m.at([0.0172, y, 0.379], [0, Math.PI / 2, 0], () => {
        m.use(POLY_STOCK);
        m.pipe(0.0074, 0.0058, 0.0016, 28);
        m.use(F.black);
        m.at([0, 0, -0.0002], null, () => m.cyl(0.0058, 0.0012, 24, 0));
        m.use(F.parkerized);
        m.at([0, 0, 0.0003], null, () => m.cyl(0.0042, 0.0012, 24, 0.0005));
      });
    }
  });

  // The sling loop on the right side: two bosses moulded into the stock and the steel loop standing off them.
  m.use(POLY_STOCK);
  for (const y of [0.0125, -0.0215]) m.at([0.0185, y, 0.319], null, () => m.box(0.005, 0.005, 0.024, 0.0012));
  m.use(F.parkerized);
  for (const y of [0.0125, -0.0215]) m.at([0.0225, y, 0.319], null, () => m.box(0.004, 0.0028, 0.026, 0.0008));
  m.at([0.0255, (0.0125 - 0.0215) / 2, 0.319], null, () => m.box(0.003, 0.037, 0.0062, 0.0009));
}

/**
 * The skeleton stock: black and hollow. An end cap of the stock's own polymer, a hinge down its right side, then an open frame: a
 * comb that dips from the cap and runs level, a small window at the front and one big one behind it, a lower arm that sweeps down
 * in a curve to a deep toe, and a grooved butt pad.
 */
export function skeletonStock(m: Mesher): void {
  const block: readonly V2[] = [[0.0160, -0.0062], [0.0176, -0.0030], [0.0180, 0.0190], [0.0180, 0.0520], [0.0112, 0.0632]];
  const mid = SLEEVE.map(([x, y], i): V2 => [(x + block[i]![0]) / 2, (y + block[i]![1]) / 2]);
  endCap(m, POLY_BODY, [[0.1470, mid], [0.1540, block], [0.1660, block]]);
  pins(m, 0.0238, [[0.1290, 0.0030]]);
  // The hinge: three knuckles on a steel pin down the right, the catch on the left, the dark seam it folds on.
  m.use(F.black);
  m.at([0, 0.0285, 0.1672], null, () => m.box(0.0330, 0.0640, 0.0020, 0.0003));
  for (const [y, h] of [[0.0070, 0.0170], [0.0275, 0.0200], [0.0490, 0.0180]] as const) {
    m.use(y === 0.0275 ? POLY_BODY : POLY_DARK);
    m.at([0.0186, y, 0.1680], [Math.PI / 2, 0, 0], () => m.cyl(0.0066, h, 20, 0.0010));
  }
  m.use(STEEL_BRIGHT);
  m.at([0.0186, 0.0278, 0.1680], [Math.PI / 2, 0, 0], () => m.cyl(0.0024, 0.0640, 14, 0.0005));
  m.use(POLY_DARK);
  m.at([-0.0178, 0.0300, 0.1630], null, () => m.box(0.0036, 0.0170, 0.0100, 0.0012));

  // The frame, its two windows through it.
  const frame = poly([
    [0.1680, 0.0628, 0.002], [0.1860, 0.0606, 0.012], [0.2160, 0.0535, 0.016], [0.3860, 0.0535, 0.004], [0.3985, 0.0562, 0.004], [0.4030, 0.0480, 0.004],
    [0.4000, -0.0150, 0.030], [0.4045, -0.0745, 0.004], [0.3830, -0.0790, 0.005], [0.3765, -0.0540, 0.020], [0.3600, -0.0285, 0.024], [0.3320, -0.0130, 0.026], [0.2900, -0.0065, 0.020],
    [0.2150, -0.0010, 0.010], [0.1680, -0.0062, 0.002],
  ], 0.002, 6);
  const big = poly([[0.2650, 0.0425, 0.005], [0.3790, 0.0425, 0.006], [0.3790, -0.0100, 0.012], [0.3560, -0.0040, 0.024], [0.3250, 0.0045, 0.020], [0.2650, 0.0085, 0.006]], 0.002, 6);
  const small = poly([[0.2060, 0.0405, 0.004], [0.2490, 0.0405, 0.004], [0.2490, 0.0125, 0.004], [0.2060, 0.0125, 0.004]], 0.002, 5);
  m.use(POLY_BODY);
  m.side(frame, 0.0290, { bevel: 0.0044, smooth: 45, holes: [big, small] });
  // Lightening flutes sunk in the comb and the lower arm, and the sling's cross pin in the toe.
  m.use(POLY_DARK);
  m.mirror(() => {
    m.at([0.0142, 0, 0], null, () => m.side(poly([[0.2100, 0.0462], [0.3780, 0.0462], [0.3780, 0.0486], [0.2100, 0.0486]], 0.0011), 0.0010, { bevel: 0.0002 }));
    m.at([0.0142, 0.0015, 0.2360], [0.07, 0, 0], () => m.box(0.0010, 0.0024, 0.0420, 0.0004));
  });
  pins(m, 0.0144, [[0.3870, -0.0560]], 0.0030);

  // The butt pad, wider than the frame, its face grooved.
  m.use(F.rubber);
  m.side(poly([
    [0.3960, 0.0578, 0.002], [0.4085, 0.0555, 0.004], [0.4095, 0.0460], [0.4062, -0.0150, 0.030], [0.4115, -0.0750, 0.004], [0.4045, -0.0790, 0.003], [0.3995, -0.0780], [0.3950, -0.0150, 0.030], [0.3985, 0.0470],
  ], 0.0015, 5), 0.0336, { bevel: 0.0026, smooth: 45 });
  m.use(F.black);
  for (let i = 0; i < 22; i++) {
    const t = i / 21;
    const y = 0.0480 - t * 0.1150;
    const u = (y + 0.0150) / 0.0610;
    m.at([0, y, 0.4068 + 0.0028 * Math.min(1, u * u)], null, () => m.box(0.0264, 0.0012, 0.0016, 0.0002));
  }
}
