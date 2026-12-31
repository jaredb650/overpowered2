/**
 * The AUGER's front half, built like a field gun: an open cradle bolted to the receiver, the barrel running back through it on a spring
 * and two hydraulic buffers, a two-chamber brake, and the bipod under the nose. On a shot the barrel, the yoke and the two bright piston
 * rods all come back 8.5 cm together and the spring is seen to close.
 */
import type { Mesher } from '../kit/mesher';
import { circle, poly, type V2 } from '../kit/shapes';
import { coil, hexX, knurl, screwY } from '../kit/details';
import {
  AX_DOWN, AX_RIGHT, BARREL_KICK, BIPOD_Y, BIPOD_Z, BLACK, BORE, BRAKE_LEN, BRASS_OLD, COAT, COAT_DARK, FRONT, GUNBARREL, LEATHER_DARK, NOSE, OXIDE, OXIDE_DEEP, POLISHED,
  ROD_X, ROD_Y, STEEL_RAW, TIP, YOKE, rounded,
} from './augerParts';

const HOLE = 0.0215;
/** The spring's run: from the receiver to the collar on the barrel. */
const SPRING_BACK = FRONT - 0.0200;
const SPRING_FRONT = NOSE + 0.0280;
export const SPRING_LEN = SPRING_BACK - SPRING_FRONT;

/** A plate across the gun with lugs out to the two buffers. */
function plate(grow: number): V2[] {
  return rounded([
    [0.0150 + grow, 0.0040 - grow, 0.004], [0.0290 + grow, 0.0180, 0.005], [ROD_X + 0.0125 + grow, 0.0330, 0.005], [ROD_X + 0.0125 + grow, 0.0520, 0.006],
    [0.0270 + grow, 0.0760, 0.007], [0.0140 + grow, 0.0880 + grow, 0.004],
  ]);
}

export function cradle(m: Mesher): void {
  // The two end plates, bored for the barrel.
  m.use(OXIDE);
  m.at([0, 0, FRONT - 0.0080], null, () => m.front(plate(0.0010), 0.0200, { bevel: 0.0020, smooth: 40 }));
  m.at([0, 0, NOSE + 0.0100], null, () => m.front(plate(0), 0.0200, { bevel: 0.0022, smooth: 40, holes: [circle(0, BORE, HOLE, 24)] }));
  m.use(STEEL_RAW);
  m.at([0, BORE, NOSE - 0.0010], null, () => m.pipe(0.0250, 0.0200, 0.0050, 24));
  for (const [x, y] of [[0.0200, 0.0790], [0.0230, 0.0160]] as const) m.mirror(() => m.at([x, y, NOSE - 0.0006], [0, Math.PI, 0], () => m.cyl(0.0032, 0.0030, 6, 0.0008)));

  // The deck over the spring: a painted girder with cuts, narrow, so the spring shows either side of it.
  const z0 = FRONT - 0.0160, z1 = NOSE + 0.0180, mid = (z0 + z1) / 2;
  m.use(COAT);
  m.at([0, 0.0830, 0], null, () => m.top(poly([[-0.0120, z0], [0.0120, z0], [0.0090, z1], [-0.0090, z1]], 0.001, 2), 0.0080, {
    bevel: 0.0016, holes: Array.from({ length: 5 }, (_, i) => circle(0, z0 - 0.0260 - i * 0.0360, 0.0056, 14)),
  }));
  screwY(m, 0, 0.0868, z0 - 0.0080, 0.0030);
  screwY(m, 0, 0.0868, z1 + 0.0080, 0.0030);

  // The trough under it, for the hand: folded plate with a ribbed leather pad laced round.
  const trough = (g: number, inner: number): V2[] => [
    [-0.0270 - g, 0.0300], [-0.0270 - g, 0.0130], [-0.0140 - g * 0.4, -g], [0.0140 + g * 0.4, -g], [0.0270 + g, 0.0130], [0.0270 + g, 0.0300],
    [0.0270 - inner, 0.0300], [0.0270 - inner, 0.0145], [0.0128, inner], [-0.0128, inner], [-0.0270 + inner, 0.0145], [-0.0270 + inner, 0.0300],
  ];
  m.use(COAT);
  m.at([0, 0, mid], null, () => m.front(trough(0, 0.0032), z0 - z1 + 0.0040, { bevel: 0.0008 }));
  m.use(LEATHER_DARK);
  for (let i = 0; i < 9; i++) m.at([0, 0, z0 - 0.0240 - i * 0.0190], null, () => m.front(trough(0.0040, -0.0004), 0.0160, { bevel: 0.0022, smooth: 50 }));

  // The buffers: two oil cylinders with ribbed ends, a filler plug on each, the gland the rod goes into.
  m.mirror(() => m.at([ROD_X, ROD_Y, 0], null, () => {
    m.use(OXIDE);
    m.lathe([[0.0060, z0 + 0.0020, 0], [0.0102, z0 + 0.0020], [0.0102, z0 - 0.1480], [0.0060, z0 - 0.1480, 0]], 18, { chamfer: 0.0008 });
    m.use(OXIDE_DEEP);
    for (let i = 0; i < 5; i++) m.at([0, 0, z0 - 0.0120 - i * 0.0056], null, () => m.cyl(0.0116, 0.0030, 18, 0.0006));
    m.use(BRASS_OLD);
    m.lathe([[0.0060, z0 - 0.1460, 0], [0.0122, z0 - 0.1460], [0.0122, z0 - 0.1580], [0.0098, z0 - 0.1620], [0.0062, z0 - 0.1620, 0]], 6, { chamfer: 0.0010 });
    m.at([0.0086, 0.0052, z0 - 0.0700], [0, Math.PI / 2, 0.55], () => { m.cyl(0.0040, 0.0050, 6, 0.0008); });
  }));
}

/** The two-chamber brake, its back on the origin, built toward -Z: a locking collar, a swept baffle, a second, the nose ring; two ribs join them. */
function brake(m: Mesher): void {
  const bore = 0.0108;
  m.use(OXIDE);
  m.lathe([[0.0120, 0.0100, 0], [0.0185, 0.0080], [0.0205, 0.0040], [0.0205, -0.0200], [0.0190, -0.0230], [0.0318, -0.0420], [0.0330, -0.0440], [0.0330, -0.0520], [0.0300, -0.0545], [bore + 0.0040, -0.0440], [bore, -0.0420], [bore, 0.0050, 0]], 28, { chamfer: 0.0010 });
  m.at([0, 0, -0.0080], null, () => knurl(m, 0.0212, 0.0150, OXIDE_DEEP, 22, 0.0010));
  m.use(OXIDE);
  m.lathe([[bore, -0.0800, 0], [bore + 0.0040, -0.0800], [0.0290, -0.0870], [0.0318, -0.0890], [0.0318, -0.0975], [0.0290, -0.0998], [bore + 0.0040, -0.0900], [bore, -0.0880], [bore, -0.0800, 0]], 28, { chamfer: 0.0010 });
  m.lathe([[bore, -0.1220, 0], [0.0240, -0.1240], [0.0296, -0.1270], [0.0304, -0.1290], [0.0304, -0.1390], [0.0270, -BRAKE_LEN], [bore + 0.0030, -BRAKE_LEN], [bore, -BRAKE_LEN + 0.0030], [bore, -0.1220, 0]], 28, { chamfer: 0.0010 });
  // Ribs over and under: the gas goes out of the sides.
  for (const s of [1, -1]) {
    const rib = rounded([[0.0150, 0.0190, 0.002], [0.0150, 0.0268, 0.003], [0.0090, 0.0312, 0.004]]);
    m.at([0, 0, -0.0880], [0, 0, s > 0 ? 0 : Math.PI], () => m.front(rib, 0.0860, { bevel: 0.0014, smooth: 45 }));
  }
  // Scorched steel round the ports, and the lock screw.
  m.use(BLACK);
  m.at([0, 0, -0.1438], null, () => m.pipe(0.0138, bore, 0.0010, 20));
  m.use(STEEL_RAW);
  for (const z of [-0.0670, -0.1110]) m.at([0, 0, z], null, () => m.pipe(0.0142, 0.0112, 0.0050, 20));
  m.at([0, 0.0208, -0.0080], [-Math.PI / 2, 0, 0], () => m.cyl(0.0034, 0.0030, 6, 0.0007));
}

export function barrel(m: Mesher): void {
  m.part('barrel', [0, BORE, 0], () => {
    // In the cradle: a dark tube, and the collar the spring pushes on.
    m.use(GUNBARREL);
    m.lathe([[0.0140, FRONT - 0.0100, 0], [0.0165, FRONT - 0.0100], [0.0165, NOSE + 0.0080, 0]], 20, { chamfer: 0 });
    m.use(STEEL_RAW);
    m.at([0, 0, SPRING_FRONT - 0.0040], null, () => m.cyl(0.0208, 0.0080, 24, 0.0014));
    // The ground bearing that slides through the nose.
    m.use(POLISHED);
    m.lathe([[0.0165, NOSE + 0.0140, 0], [0.0194, NOSE + 0.0130], [0.0194, YOKE + 0.0080, 0]], 24, { chamfer: 0.0006 });
    // The yoke, and the piston rods from it back into the buffers.
    m.use(OXIDE);
    m.at([0, -BORE, YOKE], null, () => m.front(rounded([[0.0120, ROD_Y - 0.0180, 0.004], [ROD_X + 0.0090, ROD_Y - 0.0100, 0.005], [ROD_X + 0.0100, ROD_Y + 0.0090, 0.006], [0.0230, 0.0700, 0.008], [0.0120, 0.0760, 0.004]]), 0.0190, { bevel: 0.0024, smooth: 40 }));
    m.lathe([[0.0180, YOKE - 0.0080, 0], [0.0248, YOKE - 0.0090], [0.0248, YOKE - 0.0200], [0.0215, YOKE - 0.0260], [0.0180, YOKE - 0.0260, 0]], 24, { chamfer: 0.0012 });
    m.mirror(() => m.at([ROD_X, ROD_Y - BORE, 0], null, () => {
      m.use(POLISHED);
      m.lathe([[0.0040, FRONT - 0.1200, 0], [0.0056, FRONT - 0.1200], [0.0056, YOKE, 0]], 14, { chamfer: 0 });
      m.use(STEEL_RAW);
      m.at([0, 0, YOKE + 0.0120], null, () => m.cyl(0.0088, 0.0060, 6, 0.0012));
      m.at([0, 0, YOKE - 0.0130], null, () => m.cyl(0.0088, 0.0080, 6, 0.0012));
      m.at([0, 0, YOKE - 0.0180], null, () => m.cyl(0.0056, 0.0050, 16, 0.0010));
    }));
    // Ahead of the yoke: heavy and fluted, a step, then the long taper.
    const f0 = YOKE - 0.0240, f1 = f0 - 0.2560, flutes = 10;
    m.use(GUNBARREL);
    m.surface(flutes * 6, 10, (u, v, out) => {
      const a = u * Math.PI * 2, end = Math.min(1, v * 10, (1 - v) * 10);
      const r = 0.0208 - v * 0.0012 - Math.max(0, Math.cos(a * flutes)) ** 0.7 * 0.0028 * end;
      out.set(Math.cos(a) * r, Math.sin(a) * r, f0 + v * (f1 - f0));
    }, { wrapU: true, flip: true });
    m.use(STEEL_RAW);
    m.lathe([[0.0170, f1 + 0.0020, 0], [0.0216, f1 + 0.0010], [0.0216, f1 - 0.0070], [0.0170, f1 - 0.0090, 0]], 24, { chamfer: 0.0010 });
    m.use(GUNBARREL);
    m.lathe([[0.0160, f1 - 0.0060, 0], [0.0182, f1 - 0.0070, 0], [0.0168, f1 - 0.1800], [0.0156, TIP, 0]], 20, { chamfer: 0, smooth: 60 });
    m.use(BRASS_OLD);
    m.at([0, 0, TIP + 0.0300], null, () => m.cyl(0.0172, 0.0050, 20, 0.0008));
    m.at([0, 0, TIP], null, () => brake(m));
  });
  m.part('spring', [0, BORE, SPRING_BACK], () => m.at([0, 0, -SPRING_LEN / 2], null, () => coil(m, 0.0196, 0.0021, SPRING_LEN - 0.0020, 12, STEEL_RAW)));
  void BARREL_KICK;
}

const LEG = 0.1680;

/** One leg hanging from the origin: a painted tube, a bright inner one with its clamp, a dished foot on a ball. */
function leg(m: Mesher, side: 1 | -1, spade: string): void {
  const hang = (pts: readonly (readonly [number, number, number?])[]) => [...pts].reverse();
  m.at([0, 0, 0], AX_DOWN, () => {
    m.use(OXIDE);
    m.lathe(hang([[0, -0.0060, 0], [0.0110, -0.0060], [0.0120, 0.0080], [0.0088, 0.0140, 0]]), 16, { chamfer: 0.0010 });
    m.use(COAT);
    m.lathe(hang([[0.0070, 0.0120, 0], [0.0088, 0.0130], [0.0088, 0.1120], [0.0070, 0.1130, 0]]), 16, { chamfer: 0.0006 });
    m.use(OXIDE_DEEP);
    m.lathe(hang([[0.0070, 0.1080, 0], [0.0116, 0.1090], [0.0116, 0.1240], [0.0070, 0.1250, 0]]), 18, { chamfer: 0.0010 });
    m.at([0, 0, 0.1165], null, () => knurl(m, 0.0121, 0.0100, OXIDE_DEEP, 16, 0.0009));
    m.use(POLISHED);
    m.lathe(hang([[0.0062, 0.1240, 0], [0.0062, LEG - 0.0060, 0]]), 14, { chamfer: 0 });
    m.use(STEEL_RAW);
    m.lathe(hang([[0.0050, LEG - 0.0100, 0], [0.0088, LEG - 0.0060], [0.0096, LEG], [0.0070, LEG + 0.0060], [0, LEG + 0.0080, 0]]), 14, { chamfer: 0.0006, smooth: 50 });
  });
  m.at([0, -LEG - 0.0060, 0], [0, 0, -side * 0.28], () => {
    m.at([0, 0, 0], AX_DOWN, () => {
      m.use(OXIDE);
      m.lathe(hang([[0.0060, -0.0040, 0], [0.0120, -0.0040], [0.0310, 0.0014], [0.0330, 0.0030], [0.0330, 0.0056], [0.0260, 0.0096], [0, 0.0120, 0]]), 18, { chamfer: 0.0008, smooth: 50 });
    });
    // The spade under it (mod `augerBipod`): a pointed blade that digs in.
    m.part(spade, [0, -0.0110, 0], () => {
      m.use(BRASS_OLD);
      m.at([0, 0, 0], AX_DOWN, () => m.cyl(0.0190, 0.0070, 16, 0.0012));
      m.use(STEEL_RAW);
      m.front(poly([[-0.0190, 0], [0.0190, 0], [0.0150, -0.0320, 0.004], [0, -0.0580, 0.002], [-0.0150, -0.0320, 0.004]], 0.0015, 3), 0.0050, { bevel: 0.0018 });
      m.side(poly([[-0.0130, 0], [0.0130, 0], [0.0015, -0.0400, 0.002], [-0.0015, -0.0400, 0.002]], 0.001, 2), 0.0036, { bevel: 0.0012 });
    });
  });
}

/** Drawn hanging from its pivot; at rest it is folded forward under the barrel, legs together. */
export function bipod(m: Mesher): void {
  // The lug under the nose, always there.
  m.use(OXIDE);
  m.at([0, 0.0010, BIPOD_Z], null, () => m.side(poly([[-0.0150, 0.0060], [0.0150, 0.0060], [0.0110, BIPOD_Y - 0.0100, 0.006], [-0.0110, BIPOD_Y - 0.0100, 0.006]], 0.002, 3), 0.0180, { bevel: 0.0018 }));
  m.part('bipod', [0, BIPOD_Y, BIPOD_Z], () => {
    m.use(OXIDE);
    m.mirror(() => m.at([0.0130, -0.0040, 0], null, () => m.box(0.0070, 0.0240, 0.0180, 0.0018, 0.0040)));
    m.at([0, -0.0220, 0], AX_RIGHT, () => m.cyl(0.0100, 0.0560, 16, 0.0014));
    m.mirror(() => hexX(m, 0.0166, 0, 0, 1, 0.0048, STEEL_RAW));
    m.part('legL', [-0.0230, -0.0220, 0], () => leg(m, -1, 'spades'));
    m.part('legR', [0.0230, -0.0220, 0], () => leg(m, 1, 'spadesR'));
  });
  void COAT_DARK;
}
