/**
 * The Sabot's glass. As issued: a long black tube with a cut-back hood and a rangefinder on its front ring (`scopeStd`). The shop's
 * three take its place: the appraiser's long glass (`sabotLong`), the wall reader (`sabotReader`), and a holographic sight for close
 * work (`sabotHolo`, optics.ts). The three with a tube go up to a full-screen picture (ui/hud/sabotScope.ts).
 */
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect } from '../kit/shapes';
import { hexX, knurl, screwX } from '../kit/details';
import { F } from '../kit/finishes';
import { BLACK, COAT, COAT_DARK, OXIDE, OXIDE_DEEP, POLY, RAIL_TOP, SCOPE_Y, STEEL_RAW, rounded } from './sabotParts';

const LENS: Finish = { color: 0x14202a, rough: 0.08, metal: 0.92, wear: 0 };
/** Germanium: the thermal eye's lens is a dull bronze mirror. */
const GERMANIUM: Finish = { color: 0x6b4a34, rough: 0.12, metal: 0.95, wear: 0 };
/** The long glass sits higher: its front bell is as wide as a fist. */
export const LONG_Y = SCOPE_Y + 0.0120;

/** A split ring on the rail holding a tube of radius `r` at height `y`. */
function ring(m: Mesher, y: number, z: number, r: number): void {
  m.use(OXIDE);
  m.at([0, y, z], null, () => m.lathe([[r - 0.0004, 0.0080, 0], [r + 0.0034, 0.0080], [r + 0.0034, -0.0080], [r - 0.0004, -0.0080, 0]], 34, { chamfer: 0.0009 }));
  m.at([0, (RAIL_TOP + y - r) / 2, z], null, () => m.front(poly([[-0.0150, -(y - r - RAIL_TOP) / 2 - 0.0070], [0.0150, -(y - r - RAIL_TOP) / 2 - 0.0070], [0.0090, (y - r - RAIL_TOP) / 2 + 0.0030, 0.002], [-0.0090, (y - r - RAIL_TOP) / 2 + 0.0030, 0.002]], 0.001, 3), 0.0156, { bevel: 0.0012 }));
  m.mirror(() => {
    m.at([r + 0.0036, y, z], null, () => m.box(0.0054, 0.0080, 0.0150, 0.0010));
    hexX(m, 0.0126, RAIL_TOP - 0.0010, z, 1, 0.0032);
    m.use(STEEL_RAW);
    for (const dz of [-0.0040, 0.0040]) m.at([r + 0.0040, y + 0.0042, z + dz], [-Math.PI / 2, 0, 0], () => m.cyl(0.0016, 0.0012, 10, 0.0003));
    m.use(OXIDE);
  });
}

/** A tall uncapped turret: knurled drum, white witness line, a coin slot. */
function turret(m: Mesher, at: V3, rot: V3, r: number, h: number): void {
  m.at(at, rot, () => {
    m.use(OXIDE);
    m.at([0, 0, h * 0.14], null, () => m.cyl(r * 0.86, h * 0.28, 24, 0.0008));
    m.at([0, 0, h * 0.62], null, () => m.cyl(r, h * 0.70, 28, 0.0014));
    m.at([0, 0, h * 0.66], null, () => knurl(m, r + 0.0006, h * 0.40, OXIDE_DEEP, 26, 0.0009));
    m.use(STEEL_RAW);
    m.at([0, 0, h * 0.97], null, () => m.box(r * 1.1, 0.0014, 0.0008, 0));
  });
}

/** An eyepiece at `z` looking back at the player: rubber cup, dark glass set deep in it. */
function ocular(m: Mesher, z: number, r: number): void {
  m.use(OXIDE);
  m.lathe([[r - 0.0040, z, 0], [r, z - 0.0020], [r, z - 0.0300], [r - 0.0035, z - 0.0380], [r - 0.0060, z - 0.0400, 0]], 36, { chamfer: 0.0010 });
  m.at([0, 0, z - 0.0200], null, () => knurl(m, r + 0.0006, 0.0100, OXIDE_DEEP, 30, 0.0009));
  m.use(F.rubber);
  m.lathe([[r - 0.0036, z + 0.0050, 0], [r + 0.0010, z + 0.0046], [r + 0.0014, z - 0.0030], [r - 0.0010, z - 0.0040, 0]], 36, { chamfer: 0.0012 });
  m.use(BLACK);
  m.at([0, 0, z - 0.0012], null, () => m.cyl(r - 0.0030, 0.0010, 32, 0));
  m.use(LENS);
  m.lathe([[r - 0.0044, z + 0.0006, 0], [r * 0.55, z + 0.0020, 0], [0, z + 0.0026, 0]].reverse() as [number, number, number?][], 32, { chamfer: 0 });
}

/** The hood and front glass of a tube: a bell of radius `r`, cut back under, glass sunk in it. */
function bell(m: Mesher, y: number, z0: number, z1: number, neck: number, r: number): void {
  const ringAt = (z: number, rr: number, cut = 0): V3[] => Array.from({ length: 36 }, (_, i): V3 => {
    const a = (i / 36) * Math.PI * 2;
    return [Math.cos(a) * rr, y + Math.sin(a) * rr, z - cut * Math.sin(a)];
  });
  m.use(OXIDE);
  m.loft([ringAt(z1, r - 0.0012, 0.0090), ringAt(z1 + 0.0010, r, 0.0090), ringAt(z1 + 0.0420, r, 0.0030), ringAt(z1 + 0.0560, r), ringAt(z0 - 0.0060, neck + 0.0010), ringAt(z0, neck)], { edge: (_, j) => (j <= 1 ? 1 : 0) });
  m.use(BLACK);
  m.loft([ringAt(z1 + 0.0004, r - 0.0014, 0.0090), ringAt(z1 + 0.0300, r - 0.0030)], { flip: true });
  m.use(LENS);
  m.at([0, y, z1 + 0.0296], null, () => m.lathe([[0, -0.0060, 0], [r * 0.5, -0.0046, 0], [r - 0.0032, 0, 0]], 34));
  m.use(OXIDE_DEEP);
  for (let i = 0; i < 3; i++) m.at([0, y, z1 + 0.0400 - i * 0.0050], null, () => m.cyl(r + 0.0008, 0.0022, 36, 0.0006));
}

export function scopeStd(m: Mesher): void {
  m.part('scopeStd', [0, 0, 0], () => {
    const R = 0.0170, y = SCOPE_Y;
    bell(m, y, -0.1260, -0.2300, R, 0.0268);
    m.at([0, y, 0], null, () => {
      m.use(OXIDE);
      m.lathe([[R, 0.0800, 0], [R, -0.1270, 0]], 34);
      m.at([0, 0, 0], null, () => ocular(m, 0.1160, 0.0222));
      // The saddle the turrets stand on.
      m.use(OXIDE);
      m.at([0, 0, -0.0240], null, () => m.front(rounded([[0.0120, -0.0205, 0.004], [0.0205, -0.0110, 0.004], [0.0205, 0.0120, 0.004], [0.0110, 0.0205, 0.004]]), 0.0360, { bevel: 0.0020, smooth: 45 }));
      turret(m, [0, 0.0200, -0.0240], [-Math.PI / 2, 0, 0], 0.0112, 0.0200);
      turret(m, [0.0200, 0, -0.0240], [0, Math.PI / 2, 0], 0.0100, 0.0160);
      turret(m, [-0.0200, 0, -0.0240], [0, -Math.PI / 2, 0], 0.0116, 0.0130);
      // The zoom ring's throw lever.
      m.at([-0.0150, 0.0130, 0.0700], [0, 0, 0.8], () => m.box(0.0050, 0.0150, 0.0060, 0.0014));
    });
    ring(m, y, 0.0360, R);
    ring(m, y, -0.0880, R);
    // The rangefinder on the front ring: a coated box with two eyes, a sealed cable back to the saddle.
    m.at([0, y + R + 0.0130, -0.0930], null, () => {
      m.use(COAT);
      m.front(rounded([[0.0140, -0.0090, 0.003], [0.0175, -0.0050, 0.003], [0.0175, 0.0050, 0.003], [0.0110, 0.0090, 0.003]]), 0.0540, { bevel: 0.0020, smooth: 45 });
      m.use(BLACK);
      m.at([0, 0, -0.0272], null, () => m.box(0.0290, 0.0126, 0.0014, 0.0004));
      m.use(LENS);
      m.at([0.0080, 0, -0.0282], null, () => m.cyl(0.0052, 0.0014, 22, 0.0003));
      m.at([-0.0080, 0, -0.0282], null, () => m.cyl(0.0036, 0.0014, 18, 0.0003));
      m.use(OXIDE_DEEP);
      for (let i = 0; i < 4; i++) m.at([0, 0.0092, 0.0140 - i * 0.0080], null, () => m.box(0.0180, 0.0012, 0.0036, 0.0004));
      m.mirror(() => screwX(m, 0.0176, 0, 0.0180, 1, 0.0020));
      m.use(POLY);
      m.tube([[-0.0060, -0.0010, 0.0270], [-0.0100, 0.0000, 0.0390], [-0.0110, -0.0050, 0.0500]], 0.0022, { seg: 8 });
    });
  });
}

/** Twelve power, a fist of glass in front, and the appraiser's box on its side that prints what it is looking at. */
export function scopeLong(m: Mesher): void {
  m.part('scopeLong', [0, 0, 0], () => {
    const R = 0.0190, y = LONG_Y;
    bell(m, y, -0.1500, -0.3000, R, 0.0362);
    m.at([0, y, 0], null, () => {
      m.use(OXIDE);
      m.lathe([[R, 0.0960, 0], [R, -0.1510, 0]], 34);
      ocular(m, 0.1360, 0.0256);
      m.use(COAT);
      m.at([0, 0, -0.0280], null, () => m.front(rounded([[0.0150, -0.0230, 0.004], [0.0236, -0.0130, 0.004], [0.0236, 0.0150, 0.004], [0.0140, 0.0236, 0.004]]), 0.0660, { bevel: 0.0022, smooth: 45 }));
      turret(m, [0, 0.0230, -0.0160], [-Math.PI / 2, 0, 0], 0.0136, 0.0240);
      turret(m, [0.0230, 0, -0.0280], [0, Math.PI / 2, 0], 0.0116, 0.0170);
      // The appraiser: a sealed box down the left side, its own small lens, fins to cool it.
      m.at([-0.0330, 0.0010, -0.0300], null, () => {
        m.use(COAT_DARK);
        m.front(rounded([[0.0070, -0.0170, 0.003], [0.0098, -0.0120, 0.003], [0.0098, 0.0120, 0.003], [0.0070, 0.0170, 0.003]]), 0.0860, { bevel: 0.0018, smooth: 45 });
        m.use(OXIDE_DEEP);
        for (let i = 0; i < 7; i++) m.at([-0.0104, 0, 0.0280 - i * 0.0070], null, () => m.box(0.0026, 0.0220, 0.0030, 0.0007));
        m.use(LENS);
        m.at([0, 0.0060, -0.0436], null, () => m.cyl(0.0056, 0.0014, 22, 0.0003));
        m.at([0, -0.0070, -0.0436], null, () => m.cyl(0.0034, 0.0014, 18, 0.0003));
        m.glow('reader', () => m.at([-0.0099, 0.0120, 0.0380], null, () => m.box(0.0004, 0.0020, 0.0050, 0)));
      });
    });
    ring(m, y, 0.0560, R);
    ring(m, y, -0.1120, R);
  });
}

/** The wall reader: a thermal camera in a finned box, a bronze eye in front, a hooded screen behind. */
export function scopeReader(m: Mesher): void {
  m.part('scopeReader', [0, 0, 0], () => {
    const y = SCOPE_Y + 0.0020;
    m.use(OXIDE);
    m.at([0, RAIL_TOP + 0.0060, -0.0180], null, () => m.box(0.0300, 0.0130, 0.1240, 0.0018, 0.0030));
    m.mirror(() => { for (const z of [0.0240, -0.0600]) hexX(m, 0.0152, RAIL_TOP + 0.0040, z, 1, 0.0038); });
    m.at([0, y, 0], null, () => {
      const cut = rounded([[0.0200, -0.0250, 0.004], [0.0310, -0.0150, 0.004], [0.0310, 0.0150, 0.004], [0.0200, 0.0270, 0.004]]);
      m.use(COAT);
      m.at([0, 0, -0.0200], null, () => m.front(cut, 0.1300, { bevel: 0.0028, smooth: 45 }));
      m.use(OXIDE_DEEP);
      for (let i = 0; i < 9; i++) m.at([0, 0.0276, 0.0260 - i * 0.0105], null, () => m.box(0.0360, 0.0060, 0.0036, 0.0010));
      m.mirror(() => {
        for (let i = 0; i < 6; i++) m.at([0.0318, 0, 0.0100 - i * 0.0105], null, () => m.box(0.0036, 0.0240, 0.0036, 0.0010));
        for (const z of [0.0360, -0.0760]) screwX(m, 0.0312, 0.0100, z, 1, 0.0024);
      });
      // Two eyes in front: the big bronze one, and the ranging one beside it.
      m.at([-0.0070, 0, -0.0850], null, () => {
        m.use(OXIDE);
        m.lathe([[0.0140, 0.0040, 0], [0.0210, 0.0030], [0.0210, -0.0240], [0.0196, -0.0260], [0.0180, -0.0260], [0.0172, -0.0140, 0]], 34, { chamfer: 0.0010 });
        m.use(GERMANIUM);
        m.lathe([[0, -0.0190, 0], [0.0090, -0.0176, 0], [0.0174, -0.0136, 0]], 32);
      });
      m.use(BLACK);
      m.at([0.0220, 0.0060, -0.0858], null, () => m.cyl(0.0060, 0.0040, 22, 0.0008));
      m.use(LENS);
      m.at([0.0220, 0.0060, -0.0882], null, () => m.cyl(0.0046, 0.0010, 20, 0.0003));
      // The screen the player sees from the hip, deep in a rubber hood.
      m.use(F.rubber);
      m.at([0, 0.0010, 0.0560], null, () => m.front(rect(-0.0270, -0.0215, 0.0270, 0.0215, 0.0060, 5), 0.0260, { bevel: 0.0020, holes: [rect(-0.0230, -0.0175, 0.0230, 0.0175, 0.0030, 4)] }));
      m.use(BLACK);
      m.at([0, 0.0010, 0.0458], null, () => m.box(0.0470, 0.0360, 0.0012, 0));
      m.glow('readerScreen', () => {
        m.at([0, 0.0010, 0.0468], null, () => m.box(0.0400, 0.0290, 0.0004, 0));
      });
      m.glow('reader', () => m.at([0, 0.0010, 0.0474], null, () => {
        // What it shows at rest: a hair cross and two men behind a wall, small and dim.
        m.box(0.0240, 0.0004, 0.0003, 0);
        m.box(0.0004, 0.0180, 0.0003, 0);
        for (const [x, y, k] of [[-0.0110, -0.0030, 1], [0.0128, -0.0046, 0.72]] as const) m.at([x, y, 0], null, () => m.scaled(k, () => {
          m.at([0, 0.0052, 0], null, () => m.cyl(0.0014, 0.0002, 10, 0));
          m.front(poly([[-0.0012, -0.0070], [0.0012, -0.0070], [0.0024, 0.0030, 0.001], [-0.0024, 0.0030, 0.001]], 0.0004, 2), 0.0002, { bevel: 0 });
        }));
      }));
    });
    void circle;
  });
}
