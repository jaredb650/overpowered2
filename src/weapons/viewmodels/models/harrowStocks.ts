/**
 * The Harrow's fixed stocks: the walnut one it comes with (`stockStd`), which stands behind the receiver's own end cap, and the two
 * that bring a cap of their own, the polymer stock (`harrowPoly`) and the skeleton stock (`harrowSkeleton`). On a gun of this family the stock IS the back of the receiver: a cap slides up over the rear of it and two pins go through. So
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
const SLEEVE_BACK = 0.1300;
/** Half the sleeve's outline, bottom to top: a millimetre proud of the widest receiver all the way round. */
const SLEEVE: readonly V2[] = [[0.0208, -0.0086], [0.0232, -0.0040], [0.0238, 0.0200], [0.0238, 0.0560], [0.0158, 0.0778]];
/** Where the top line leaves the receiver's level. */
const DROP_FROM = 0.1320;

/**
 * A half outline made whole, its corners rounded, the upper ones more. Always the same number of points, so any two can be lofted
 * (`poly` gives a corner that is nearly straight one point only).
 */
const outline = (half: readonly V2[]): V2[] => {
  const all = [...half, ...[...half].reverse().map(([x, y]): V2 => [-x, y])];
  return all.flatMap((p, i): V2[] => {
    const cut = p[1] > 0.030 ? 0.0042 : 0.0024;
    const end = (q: V2): V2 => {
      const k = Math.min(0.45, cut / Math.hypot(q[0] - p[0], q[1] - p[1]));
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const a = end(all[(i + all.length - 1) % all.length]!);
    const b = end(all[(i + 1) % all.length]!);
    return [0, 0.25, 0.5, 0.75, 1].map((t): V2 => [0, 1].map(c => a[c]! * (1 - t) ** 2 + p[c]! * 2 * t * (1 - t) + b[c]! * t * t) as unknown as V2);
  });
};

/**
 * How far a stock's section has gone from the sleeve's to its own at `z`: 0 at the receiver, 1 at the comb. ONE smooth curve, over
 * the shoulder and into the comb with no level neck in between: on the real thing the top line falls once and then runs flat
 * (owner, 2026-12-27: a cap and a neck that each fell made "a double hump").
 */
const fall = (z: number, to: number): number => {
  const t = Math.min(1, Math.max(0, (z - DROP_FROM) / (to - DROP_FROM)));
  return t * t * (3 - 2 * t);
};
const between = (a: readonly V2[], b: readonly V2[], k: number): V2[] => a.map(([x, y], i): V2 => [x + (b[i]![0] - x) * k, y + (b[i]![1] - y) * k]);
/** `n` steps from `a` to `b`, both included. */
const steps = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
const ringAt = (half: readonly V2[], z: number): V3[] => outline(half).map(([x, y]): V3 => [x, y, z]);

/** The end cap: the sleeve, and the skin that follows `section` from its back to `to`. */
function endCap(m: Mesher, finish: Finish, section: (z: number) => readonly V2[], to: number): void {
  m.use(finish);
  m.at([0, 0, (SLEEVE_FRONT + SLEEVE_BACK) / 2], null, () => m.front(outline(SLEEVE), SLEEVE_BACK - SLEEVE_FRONT, { bevel: 0.0010, smooth: 45 }));
  m.loft(steps(SLEEVE_BACK - 0.0010, to, 14).map(z => ringAt(section(z), z)), { capStart: true, capEnd: true });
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
 * The polymer stock: a dark steel end cap over the back of the receiver, two pins low through it and a tongue running back along
 * each lower flank; the moulded body carries the cap's shoulder on down in the same curve to a long flat comb; the underside runs
 * level under the tongue, then down at an angle to a deep butt; a separate wider rubber butt pad with a grooved face, two recessed
 * bolt heads and a sling loop.
 */
export function polymerStock(m: Mesher): void {
  const COMB = 0.2060; // where the comb starts to run level
  const BUTT = 0.3970;
  const comb: readonly V2[] = [[0.0138, -0.0086], [0.0176, -0.0046], [0.0178, 0.0120], [0.0174, 0.0310], [0.0098, 0.0435]];
  const section = (z: number): V2[] => {
    const half = between(SLEEVE, comb, fall(z, COMB));
    // The underside: level to the end of the tongue, then a straight line down to the toe, eased where it turns.
    const run = z - 0.1960;
    const down = -(run + Math.hypot(run, 0.012)) / 2 * (0.0500 / (BUTT - 0.1960));
    return half.map(([x, y], i): V2 => [x, i < 2 ? y + down : i === 2 ? y + down * 0.5 : y]);
  };
  const flank = (z: number): number => section(z)[2]![0];
  const JOIN = 0.1540;
  endCap(m, CAP, section, JOIN);
  // The seam where the moulding takes over from the steel, half way down the shoulder.
  const inset = (half: readonly V2[], d: number): V2[] => half.map(([x, y], i): V2 => [x - d, i === 0 ? y + d : i === 4 ? y - d : y]);
  m.use(F.black);
  m.loft([JOIN - 0.0010, JOIN + 0.0014].map(z => ringAt(inset(section(z), 0.0009), z)));
  m.use(POLY_STOCK);
  m.loft([...steps(JOIN + 0.0009, COMB + 0.006, 18), ...steps(COMB + 0.006, BUTT, 8).slice(1)].map(z => ringAt(section(z), z)), { capStart: true, capEnd: true });
  // The cap's tongues: steel along the lower flanks, just proud of the moulding.
  m.use(CAP);
  const tongue = (z: number, d: number): V2[] => {
    const s = section(z);
    return [[s[0]![0] + d * 0.6, s[0]![1] - d], [s[1]![0] + d, s[1]![1]], [flank(z) + d, 0.0060], [flank(z) + d, 0.0130], [flank(z) - 0.0016, 0.0148]];
  };
  m.loft([...steps(JOIN - 0.002, 0.1965, 10).map(z => ringAt(tongue(z, 0.0009), z)), ringAt(tongue(0.1978, 0.0002), 0.1978)], { capStart: true, capEnd: true });
  pins(m, 0.0238, [[0.1245, 0.0040]]);
  pins(m, flank(0.1480), [[0.1480, 0.0040]]);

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
  const COMB = 0.1960;
  const comb: readonly V2[] = [[0.0118, -0.0050], [0.0145, -0.0020], [0.0145, 0.0190], [0.0145, 0.0420], [0.0092, 0.0535]];
  const section = (z: number): V2[] => between(SLEEVE, comb, fall(z, COMB));
  const HINGE = 0.1680;
  endCap(m, POLY_BODY, section, HINGE - 0.0010);
  pins(m, 0.0238, [[0.1245, 0.0040]]);
  // The hinge: three knuckles on a steel pin down the right, the catch on the left, the dark seam it folds on.
  m.use(F.black);
  m.loft([HINGE - 0.0014, HINGE + 0.0010].map(z => ringAt(section(z).map(([x, y], i): V2 => [x - 0.0010, i === 4 ? y - 0.0010 : i === 0 ? y + 0.0010 : y]), z)));
  for (const [y, h] of [[0.0070, 0.0170], [0.0275, 0.0200], [0.0490, 0.0180]] as const) {
    m.use(y === 0.0275 ? POLY_BODY : POLY_DARK);
    m.at([0.0186, y, 0.1680], [Math.PI / 2, 0, 0], () => m.cyl(0.0066, h, 20, 0.0010));
  }
  m.use(STEEL_BRIGHT);
  m.at([0.0186, 0.0278, 0.1680], [Math.PI / 2, 0, 0], () => m.cyl(0.0024, 0.0640, 14, 0.0005));
  m.use(POLY_DARK);
  m.at([-0.0178, 0.0300, 0.1630], null, () => m.box(0.0036, 0.0170, 0.0100, 0.0012));

  // The frame, its two windows through it. Its front follows the cap's curve down to the comb: first a lofted neck, then the flat frame.
  m.use(POLY_BODY);
  m.loft(steps(HINGE + 0.0006, COMB + 0.004, 10).map(z => ringAt(section(z), z)), { capStart: true, capEnd: true });
  const frame = poly([
    [0.1920, 0.0535, 0.002], [0.3860, 0.0535, 0.004], [0.3985, 0.0562, 0.004], [0.4030, 0.0480, 0.004],
    [0.4000, -0.0150, 0.030], [0.4045, -0.0745, 0.004], [0.3830, -0.0790, 0.005], [0.3765, -0.0540, 0.020], [0.3600, -0.0285, 0.024], [0.3320, -0.0130, 0.026], [0.2900, -0.0065, 0.020],
    [0.2150, -0.0050, 0.010], [0.1920, -0.0050, 0.002],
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

/** The walnut stock's side view: `[z, top, bottom, half width]`, front to butt. It starts inside the end caps, whichever is on. */
const WOOD: readonly (readonly [z: number, top: number, bottom: number, half: number])[] = [
  [0.1440, 0.0600, -0.0020, 0.0180], [0.1580, 0.0616, -0.0022, 0.0181], [0.1720, 0.0608, -0.0026, 0.0176], [0.1980, 0.0592, -0.0052, 0.0172], [0.2300, 0.0573, -0.0140, 0.0178],
  [0.2700, 0.0551, -0.0310, 0.0190], [0.3150, 0.0528, -0.0510, 0.0200], [0.3550, 0.0508, -0.0665, 0.0205], [0.3920, 0.0490, -0.0770, 0.0206],
];
/** The butt's rake, z gained per y up. */
const WOOD_RAKE = 0.05;
/** The walnut stock's outline at `t` (0 the neck, 1 the butt), `out` metres proud of the wood and `back` metres further on. */
function woodRing(t: number, out = 0, back = 0): V3[] {
  const f = Math.min(WOOD.length - 1.000001, t * (WOOD.length - 1));
  const i = Math.floor(f);
  const u = f - i;
  const get = (k: number): number => {
    const at = (j: number): number => WOOD[Math.min(WOOD.length - 1, Math.max(0, j))]![k]!;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
  };
  const mid = (get(1) + get(2)) / 2;
  const tall = (get(1) - get(2)) / 2 + out;
  return Array.from({ length: 36 }, (_, n): V3 => {
    const a = n / 36 * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const up = Math.sign(s) * Math.abs(s) ** 0.72;
    // A little slimmer at the comb, where the cheek lies, than at the belly.
    const x = Math.sign(c) * Math.abs(c) ** 0.62 * (get(3) + out) * (1 - 0.10 * Math.max(0, up));
    return [x, mid + tall * up, get(0) + back + WOOD_RAKE * t ** 3 * tall * up];
  });
}

/**
 * The stock the rifle comes with: one piece of walnut (or the Furniture slot's polymer), no metal round it (owner, 2026-12-27: the
 * steel frame it had read as half a folding stock). A classic rifle's profile, unlike the polymer stock's: a high comb in line
 * with the end cap that falls gently to the heel, a slim wrist, a belly that sweeps down to a deep toe, rounded all over.
 */
export function walnutStock(m: Mesher, wood: Finish): void {
  m.use(wood);
  m.loft(Array.from({ length: 37 }, (_, i) => woodRing(i / 36)), { capStart: true, capEnd: true });
}

/** Its metal: a thin grooved butt plate with two screws, and a sling loop under the toe. */
export function walnutStockMetal(m: Mesher, plate: Finish, dark: Finish): void {
  m.use(plate);
  m.loft([woodRing(1, 0.0002, -0.0004), woodRing(1, 0.0009, 0.0004), woodRing(1, 0.0009, 0.0046), woodRing(1, -0.0010, 0.0062)], { capStart: true, capEnd: true });
  const tilt = -Math.atan(WOOD_RAKE);
  const face = (y: number): V3 => [0, y, 0.3920 + 0.0062 + WOOD_RAKE * (y + 0.0140)];
  m.use(dark);
  for (let i = 0; i < 15; i++) m.at(face(0.0280 - i * 0.0060), [tilt, 0, 0], () => m.box(0.0300, 0.0016, 0.0012, 0.0003));
  for (const y of [0.0390, -0.0670]) m.at(face(y), [tilt, 0, 0], () => {
    m.use(STEEL_BRIGHT);
    m.cyl(0.0036, 0.0014, 20, 0.0004);
    m.use(F.black);
    m.at([0, 0, 0.0007], null, () => m.box(0.0050, 0.0009, 0.0006, 0));
  });
  // The sling loop: its plate let into the belly, the loop hanging from it.
  m.at([0, -0.0590, 0.3380], [0.40, 0, 0], () => {
    m.use(plate);
    m.top(poly([[-0.0050, -0.0130], [0.0050, -0.0130], [0.0050, 0.0130], [-0.0050, 0.0130]], 0.0045), 0.0044, { bevel: 0.0008 });
    m.use(STEEL_BRIGHT);
    m.tube([[-0.0070, -0.0020, 0], [-0.0090, -0.0120, 0], [-0.0060, -0.0170, 0], [0.0060, -0.0170, 0], [0.0090, -0.0120, 0], [0.0070, -0.0020, 0]], 0.0014, { seg: 8 });
    m.at([0, -0.0030, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0022, 0.0150, 12, 0.0004));
  });
}
