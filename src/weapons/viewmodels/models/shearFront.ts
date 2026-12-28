/**
 * The Shear's front end. The barrel, its front sight and whatever is on the muzzle are the `carriage`: they slide back together over
 * the fixed guide tube when it fires. Three barrels, each with a guide tube of its own length, and three muzzle devices.
 */
import type { Mesher } from '../kit/mesher';
import { circle, poly, rect, slot } from '../kit/shapes';
import { hexX, knurl } from '../kit/details';
import {
  BARREL, BLACK, BORE, CAN_LEN, COMP_LEN, FRONT_SIGHT, FRONT_SIGHT_LONG, FRONT_SIGHT_SHORT, GUIDE_Y, SIGHT_Y, STEEL_BLACK, STEEL_RAW,
  TIP_AT, TIP_LONG, TIP_SHORT,
} from './shearParts';
import { GUIDE_FROM } from './shearBody';

/** The front sight at `z`, in the barrel's frame (y = 0 is the bore): a clamp on the barrel, a waisted post, a hood open at the sides. */
function frontSight(m: Mesher, z: number): void {
  const up = SIGHT_Y - BORE;
  m.at([0, 0, z], null, () => {
    m.use(STEEL_BLACK);
    m.cyl(0.0134, 0.0230, 26, 0.0012);
    // The foot that rides over the guide tube's plate.
    m.at([0, -0.0100, 0], null, () => m.box(0.0150, 0.0044, 0.0200, 0.0010));
    m.front(poly([
      [-0.0112, 0.0060], [0.0112, 0.0060], [0.0072, 0.0200, 0.006], [0.0066, 0.0290, 0.006], [0.0116, 0.0380, 0.002], [0.0116, 0.0405], [-0.0116, 0.0405],
      [-0.0116, 0.0380, 0.002], [-0.0066, 0.0290, 0.006], [-0.0072, 0.0200, 0.006],
    ], 0.001, 4), 0.0150, { bevel: 0.0014, smooth: 45 });
    // The hood: a round eared plate each side with a window through it, joined over the top.
    m.mirror(() => m.at([0.0104, 0, 0], null, () => {
      const ear = [];
      for (let i = 0; i <= 12; i++) {
        const a = -0.35 + (i / 12) * (Math.PI + 0.7);
        ear.push([Math.cos(a) * 0.0096, up + Math.sin(a) * 0.0096, 0] as const);
      }
      m.side(poly([[0.0062, 0.0385], ...ear, [-0.0062, 0.0385]], 0), 0.0024, { bevel: 0.0007, smooth: 40, holes: [circle(0, up, 0.0050, 18)] });
    }));
    m.at([0, up, 0], null, () => m.lathe([[0.0090, 0.0050], [0.0114, 0.0050], [0.0114, -0.0050], [0.0090, -0.0050], [0.0090, 0.0050]], 16, { a0: 0.62, a1: Math.PI - 0.62 }));
    // The post, its lit tip, and the drum that sets it.
    m.at([0, up - 0.0060, 0], null, () => m.box(0.0022, 0.0110, 0.0026, 0.0004));
    m.glow('sight', () => m.at([0, up - 0.0011, 0.0014], null, () => m.box(0.0018, 0.0022, 0.0006, 0)));
    m.at([0.0100, 0.0250, 0], [0, Math.PI / 2, 0], () => knurl(m, 0.0052, 0.0060, STEEL_BLACK, 16, 0.0005));
    m.use(STEEL_RAW);
    m.at([0.0134, 0.0250, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0024, 0.0012, 14, 0.0004));
    hexX(m, 0.0074, -0.0100, 0, 1, 0.0018);
    hexX(m, -0.0074, -0.0100, 0, -1, 0.0018);
  });
}

/** The guide tube out of the handguard, and the plate and lug at its end, `sight` being the front sight that slides over them. */
function guide(m: Mesher, name: string, sight: number, tail = 0.062): void {
  m.part(name, [0, GUIDE_Y, 0], () => {
    const end = sight - 0.0100;
    const back = sight + tail;
    m.use(STEEL_RAW);
    m.lathe([[0, GUIDE_FROM[2], 0], [0.0080, GUIDE_FROM[2]], [0.0080, end + 0.0060], [0, end + 0.0060, 0]], 24);
    m.use(STEEL_BLACK);
    m.at([0, 0, GUIDE_FROM[2] - 0.0085], null, () => m.cyl(0.0094, 0.0070, 24, 0.0010));
    // The plate the sight's foot rides on.
    m.side(poly([[back, 0.0020], [back, 0.0086, 0.001], [end, 0.0086, 0.001], [end, -0.0060, 0.003], [end + 0.020, -0.0090, 0.004], [back - 0.022, -0.0090, 0.004]], 0.001), 0.0176, { bevel: 0.0014 });
    // The lug under it, a wedge.
    m.side(poly([[back - 0.0150, -0.0070], [back - 0.0215, -0.0200, 0.002], [back - 0.0310, -0.0200, 0.002], [end + 0.0060, -0.0070]], 0.001), 0.0110, { bevel: 0.0016 });
    m.use(BLACK);
    m.mirror(() => m.at([0.0086, 0, 0], null, () => m.side(slot(back - 0.0120, 0.0020, end + 0.0100, 0.0020, 0.0018, 5), 0.0008, { bevel: 0.0002 })));
    m.at([0, -0.0135, back - 0.0262], [0, Math.PI / 2, 0], () => m.cyl(0.0024, 0.0114, 14, 0));
  });
}

/** The guide tubes, which stay put. */
export function guides(m: Mesher): void {
  guide(m, 'guideStd', FRONT_SIGHT);
  guide(m, 'guideLong', FRONT_SIGHT_LONG);
  guide(m, 'guideShort', FRONT_SIGHT_SHORT, 0.044);
}

export function carriage(m: Mesher): void {
  m.part('carriage', [0, 0, 0], () => {
    m.part('barrelStd', [0, BORE, 0], () => {
      m.use(BARREL);
      m.lathe([[0.0108, -0.320, 0], [0.0108, -0.4120], [0.0088, -0.4160], [0.0088, TIP_AT], [0.0072, TIP_AT, 0]], 26);
      frontSight(m, FRONT_SIGHT);
    });
    // The match barrel: heavier, fluted, a ringed step where the flutes end.
    m.part('barrelLong', [0, BORE, 0], () => {
      m.use(BARREL);
      m.lathe([
        [0.0116, -0.320, 0], [0.0116, -0.3900], [0.0106, -0.3940], [0.0106, -0.5600], [0.0116, -0.5630], [0.0116, -0.5690], [0.0100, -0.5730], [0.0100, TIP_LONG], [0.0080, TIP_LONG, 0],
      ], 28);
      m.use(BLACK);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        m.at([Math.cos(a) * 0.0103, Math.sin(a) * 0.0103, -0.4780], [0, 0, a], () => m.front(rect(-0.0005, -0.0016, 0.0006, 0.0016, 0.0003), 0.1480, { bevel: 0.0003 }));
      }
      frontSight(m, FRONT_SIGHT_LONG);
    });
    m.part('barrelShort', [0, BORE, 0], () => {
      m.use(BARREL);
      m.lathe([[0.0108, -0.320, 0], [0.0108, -0.3800], [0.0090, -0.3840], [0.0090, TIP_SHORT], [0.0072, TIP_SHORT, 0]], 26);
      frontSight(m, FRONT_SIGHT_SHORT);
    });
    // On the carriage at the standard barrel's end; a barrel of another length moves it, and every muzzle device with it.
    m.part('muzzleMount', [0, BORE, TIP_AT], () => {
      m.part('muzzleStd', [0, 0, 0], () => brake(m));
      m.part('brakeComp', [0, 0, 0], () => compensator(m));
      m.part('can', [0, 0, 0], () => suppressor(m));
    });
  });
}

/**
 * The muzzle brake that is this rifle's signature: two round expansion chambers one behind the other, lying on their sides so the
 * gun carries a figure of eight in profile, on a long sleeve and behind a blunt vented nose.
 */
function brake(m: Mesher): void {
  m.use(STEEL_BLACK);
  // The sleeve, back over the barrel to the front sight, with its windows.
  m.lathe([[0.0088, 0.0290, 0], [0.0112, 0.0290], [0.0112, 0.0060], [0.0104, 0.0030], [0.0104, -0.0140], [0, -0.0140, 0]], 26);
  m.at([0, 0, 0.0235], null, () => knurl(m, 0.0117, 0.0070, STEEL_BLACK, 24, 0.0005));
  m.use(BLACK);
  m.mirror(() => m.at([0.0102, 0, 0], null, () => m.side(slot(0.0130, 0, 0.0010, 0, 0.0026, 6), 0.0024, { bevel: 0.0002 })));
  // The chambers.
  const at = [-0.0250, -0.0500] as const;
  const r = 0.0144;
  const eight: [number, number][] = [];
  const waist = 0.62;
  const arc = (c: number, a0: number, a1: number): void => {
    for (let i = 0; i <= 14; i++) {
      const a = a0 + (a1 - a0) * i / 14;
      eight.push([c + Math.cos(a) * r, Math.sin(a) * r]);
    }
  };
  arc(at[0], -Math.PI + waist, Math.PI - waist);
  arc(at[1], waist, Math.PI * 2 - waist);
  m.use(STEEL_BLACK);
  m.side(eight, 0.0216, { bevel: 0.0030, smooth: 50 });
  // Each chamber's cap: a dished ring, spokes, a turned boss.
  m.mirror(() => at.forEach((z, k) => m.at([0.0108, 0, z], [0, Math.PI / 2, 0], () => {
    m.use(BLACK);
    m.cyl(0.0098, 0.0008, 18, 0);
    m.use(BARREL);
    m.at([0, 0, 0.0004], null, () => m.lathe([[0.0084, -0.0004, 0], [0.0084, 0.0010], [0.0103, 0.0010], [0.0103, -0.0004, 0]].reverse() as [number, number, number?][], 20));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + k * 0.4;
      m.at([Math.cos(a) * 0.0060, Math.sin(a) * 0.0060, 0.0004], [0, 0, a], () => m.box(0.0056, 0.0018, 0.0014, 0.0004));
    }
    m.at([0, 0, 0.0004], null, () => m.cyl(0.0040, 0.0026, 14, 0.0008));
  })));
  // The nose: a flat-sided spout with a port each side, the bore through it.
  m.use(STEEL_BLACK);
  m.at([0, 0, -0.0700], null, () => m.front(poly([
    [-0.0082, -0.0064, 0.003], [0.0082, -0.0064, 0.003], [0.0096, 0, 0.004], [0.0082, 0.0064, 0.003], [-0.0082, 0.0064, 0.003], [-0.0096, 0, 0.004],
  ], 0.002, 4), 0.0200, { bevel: 0.0018, smooth: 45, holes: [circle(0, 0, 0.0046, 18)] }));
  m.use(BLACK);
  m.mirror(() => m.at([0.0088, 0, 0], null, () => m.side(slot(-0.0690, 0, -0.0750, 0, 0.0022, 6), 0.0014, { bevel: 0.0002 })));
  m.at([0, 0, -0.0640], null, () => m.cyl(0.0050, 0.0020, 18, 0));
}

/** The tuned compensator (`shearBrake`): a square block, four raked ports a side, three over the top. */
function compensator(m: Mesher): void {
  m.use(STEEL_BLACK);
  m.at([0, 0, 0.0030], null, () => knurl(m, 0.0112, 0.0120, STEEL_BLACK, 24, 0.0005));
  m.at([0, 0, -0.0030], null, () => m.cyl(0.0108, 0.0080, 24, 0.0008));
  const L = COMP_LEN;
  const ports = [0, 1, 2, 3].map(i => {
    const z = -0.0200 - i * 0.0180;
    return poly([[z, -0.0062], [z - 0.0080, -0.0062], [z - 0.0110, 0.0062], [z - 0.0030, 0.0062]], 0.0014);
  });
  m.mirror(() => m.at([0.0100, 0, 0], null, () => m.side(poly([
    [-0.0060, -0.0106, 0.002], [-0.0060, 0.0106, 0.002], [-L + 0.0040, 0.0106, 0.002], [-L, 0.0060, 0.002], [-L, -0.0060, 0.002], [-L + 0.0040, -0.0106, 0.002],
  ], 0.001), 0.0034, { bevel: 0.0011, holes: ports })));
  for (const y of [-0.0092, 0.0092]) m.at([0, y, -0.0060 - (L - 0.0100) / 2], null, () => m.box(0.0190, 0.0030, L - 0.0100, 0.0008));
  m.use(BLACK);
  m.at([0, 0, -L / 2 - 0.002], null, () => m.box(0.0110, 0.0150, L - 0.0120, 0.0004));
  for (let i = 0; i < 3; i++) m.at([0, 0.0108, -0.0280 - i * 0.0220], [Math.PI / 2, 0, 0], () => m.cyl(0.0030, 0.0008, 14, 0));
  m.use(STEEL_RAW);
  m.at([0, 0, -L + 0.0040], null, () => m.front(rect(-0.0086, -0.0082, 0.0086, 0.0082, 0.002), 0.0050, { bevel: 0.0010, holes: [circle(0, 0, 0.0048, 18)] }));
}

/** The suppressor (`shearCan`): a clean black tube between two ringed collars, shallow flats milled round its middle. */
function suppressor(m: Mesher): void {
  const L = CAN_LEN;
  m.use(STEEL_BLACK);
  m.lathe([
    [0.0088, 0.0100, 0], [0.0130, 0.0100], [0.0134, -0.0060], [0.0172, -0.0120], [0.0172, -L + 0.0060], [0.0152, -L], [0.0058, -L, 0],
  ], 32);
  m.at([0, 0, 0.0020], null, () => knurl(m, 0.0139, 0.0110, STEEL_BLACK, 26, 0.0006));
  m.use(BLACK);
  for (const z of [-0.0200, -0.0240, -L + 0.0160, -L + 0.0120]) m.at([0, 0, z], null, () => m.lathe([[0.0170, 0.0007, 0], [0.0174, 0.0007, 0], [0.0174, -0.0007, 0], [0.0170, -0.0007, 0]], 32));
  m.use(BARREL);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    m.at([Math.cos(a) * 0.0168, Math.sin(a) * 0.0168, -L / 2 - 0.002], [0, 0, a], () => m.front(rect(-0.0008, -0.0040, 0.0009, 0.0040, 0.0006), 0.1080, { bevel: 0.0006 }));
  }
  m.use(BLACK);
  m.lathe([[0.0058, -L + 0.0005, 0], [0.0050, -L + 0.0360, 0], [0, -L + 0.0380, 0]], 16);
}
