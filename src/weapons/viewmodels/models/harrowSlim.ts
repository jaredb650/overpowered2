/**
 * The Harrow's slim metal and handguards, for its calibre conversions (owner, 2026-12-27: "it looks like a 308 barrel when it's
 * 9 mm"). Both conversions take the slim barrels, front collars and muzzle devices, in dark steel. The 9 mm also takes a slimmer
 * handguard of the same kind for every barrel: each is drawn for the size, not shrunk. `dressHarrow` (harrow.ts) picks.
 */
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { circle, ngon, poly, slot, type V2 } from '../kit/shapes';
import { hexX } from '../kit/details';
import {
  BORE, CHARGE_REST_Z, CHARGE_TRAVEL, FRONT_SIGHT_LONG, FRONT_SIGHT_SHORT, FRONT_SIGHT_STD, GUNMETAL, GUNMETAL_DARK, LONG_CHARGE_SHIFT,
  REC_FRONT, SD_DARK, SD_GRIP, SD_POLY, SHORT_CHARGE_SHIFT, SLIM_BARREL, STEEL_BRIGHT, TIP_AT, TIP_LONG, TIP_SHORT, TUBE_Y, cockingTube,
} from './harrowParts';
import type { Finish } from '../kit/mesher';

type Barrel = 'Std' | 'Short' | 'Long';
/** What a furniture finish brings: its colour, its shadow colour and its grip surface (harrow.ts `FINISHES`). */
interface Furniture { base: Finish; dark: Finish; grip: Finish }

/** The front sight's clamp on a slim barrel, local to the sight: a neat ring on the barrel, a waisted web, the tube's sleeve and plug. */
export function slimCollar(m: Mesher, onBarrel = true): void {
  m.use(GUNMETAL);
  if (onBarrel) m.at([0, BORE, 0], null, () => m.cyl(0.0112, 0.0190, 24, 0.0010));
  m.at([0, (BORE + TUBE_Y) / 2, 0], null, () => m.front(poly([
    [-0.0074, -0.0145], [0.0074, -0.0145], [0.0050, -0.0020, 0.003], [0.0066, 0.0145], [-0.0066, 0.0145], [-0.0050, -0.0020, 0.003],
  ], 0.0008), 0.0165, { bevel: 0.0012, smooth: 45 }));
  m.at([0, TUBE_Y, 0], null, () => m.cyl(0.0125, 0.0215, 24, 0.0010));
  m.use(GUNMETAL_DARK);
  m.at([0, TUBE_Y, -0.0130], null, () => m.lathe([[0, -0.0050, 0], [0.0078, -0.0050], [0.0098, -0.0030], [0.0098, 0.0040], [0, 0.0040, 0]], 22));
  m.mirror(() => hexX(m, 0.0054, (BORE + TUBE_Y) / 2 - 0.001, 0, 1, 0.0019, STEEL_BRIGHT));
}

const BORES: Readonly<Record<Barrel, [from: number, tip: number]>> = {
  Std: [FRONT_SIGHT_STD + 0.010, TIP_AT], Short: [FRONT_SIGHT_SHORT + 0.020, TIP_SHORT], Long: [FRONT_SIGHT_LONG + 0.010, TIP_LONG],
};

/** A slim barrel from inside its handguard to the muzzle thread: two steps, a fine shoulder before the device. */
export function slimBarrel(m: Mesher, barrel: Barrel): void {
  const [from, tip] = BORES[barrel];
  const step = from + (tip - from) * 0.45;
  m.use(SLIM_BARREL);
  m.at([0, BORE, 0], null, () => m.lathe([
    [0, from, 0], [0.0086, from], [0.0086, step], [0.0077, step - 0.004], [0.0077, tip + 0.010], [0.0086, tip + 0.008], [0.0086, tip], [0, tip, 0],
  ], 24));
}

/** The 5.56's flash hider: the three open prongs, on a slim collar. */
export function slimProngs(m: Mesher): void {
  m.use(GUNMETAL);
  m.at([0, 0, -0.007], null, () => m.front(ngon(0, 0, 0.0092, 6, Math.PI / 6), 0.014, { bevel: 0.0009 }));
  m.at([0, 0, -0.018], null, () => m.cyl(0.0084, 0.011, 20));
  m.use(F.black);
  m.at([0, 0, -0.0225], null, () => m.cyl(0.0056, 0.004, 14, 0));
  m.use(GUNMETAL);
  for (let i = 0; i < 3; i++) {
    m.at([0, 0, 0], [0, 0, -Math.PI / 2 + (i * Math.PI * 2) / 3], () => m.at([0.0067, 0, -0.041], null, () => m.side(poly([
      [0.022, -0.0032], [-0.021, -0.0024], [-0.021, 0.0024], [0.022, 0.0032],
    ], 0.0006), 0.0032, { bevel: 0.0005 })));
  }
}

/** The 9 mm's bare muzzle: three locking lugs round a slim barrel, a crowned mouth. */
export function triLug(m: Mesher): void {
  m.use(SLIM_BARREL);
  m.lathe([[0, 0.002, 0], [0.0074, 0.002], [0.0074, -0.0555], [0.0062, -0.0585], [0.0046, -0.0585], [0.0046, -0.0500, 0], [0, -0.0500, 0]], 24);
  m.use(GUNMETAL);
  for (let i = 0; i < 3; i++) {
    m.at([0, 0, -0.0120], [0, 0, Math.PI / 2 + (i * Math.PI * 2) / 3], () => m.at([0.0080, 0, 0], null, () => m.box(0.0052, 0.0058, 0.0100, 0.0009)));
  }
  m.at([0, 0, -0.0300], null, () => m.cyl(0.0084, 0.0050, 24, 0.0008));
  m.use(F.black);
  m.at([0, 0, -0.0520], null, () => m.cyl(0.0045, 0.0050, 16, 0));
}

/** The ported brake, slim. As long as the big one, so the same muzzle point serves. */
export function slimBrake(m: Mesher): void {
  m.use(GUNMETAL);
  m.at([0, 0, -0.007], null, () => m.cyl(0.0090, 0.014, 20));
  m.at([0, 0, -0.044], null, () => m.front(poly([
    [-0.0096, -0.0068], [-0.0068, -0.0094], [0.0068, -0.0094], [0.0096, -0.0068], [0.0096, 0.0068], [0.0068, 0.0094], [-0.0068, 0.0094], [-0.0096, 0.0068],
  ], 0.0010), 0.064, { bevel: 0.0014 }));
  m.use(F.black);
  for (const z of [-0.030, -0.056]) {
    m.at([0, 0, z], null, () => m.box(0.0200, 0.0106, 0.0165, 0.0008));
    m.at([0, 0.0096, z], [Math.PI / 2, 0, 0], () => m.cyl(0.0027, 0.0014, 12, 0));
  }
  m.use(GUNMETAL_DARK);
  m.at([0, 0, -0.043], null, () => m.box(0.0186, 0.0140, 0.006, 0.0007));
  m.use(F.black);
  m.at([0, 0, -0.0755], null, () => m.cyl(0.0052, 0.003, 16, 0));
}

/** The suppressor, slim: one clean tube with a knurl-ringed collar. */
export function slimCan(m: Mesher): void {
  m.use(GUNMETAL_DARK);
  m.at([0, 0, -0.012], null, () => m.front(ngon(0, 0, 0.0142, 8, Math.PI / 8), 0.024, { bevel: 0.0012 }));
  m.use(GUNMETAL);
  m.at([0, 0, -0.107], null, () => m.cyl(0.0134, 0.166, 28, 0.0014));
  m.use(GUNMETAL_DARK);
  for (const z of [-0.034, -0.040, -0.180]) m.at([0, 0, z], null, () => m.cyl(0.0138, 0.0022, 28, 0.0005));
  m.at([0, 0, -0.1865], null, () => m.pipe(0.0128, 0.0056, 0.0070, 28));
  m.use(F.black);
  m.at([0, 0, -0.1870], null, () => m.cyl(0.0057, 0.006, 18, 0));
}

const BACK = REC_FRONT - 0.0085;

/** Each 9 mm handguard with its cocking tube. `finished` draws the furniture in every finish the shop sells. */
export function slimGuard(m: Mesher, barrel: Barrel, finished: (draw: (f: Furniture) => void) => void): void {
  const shift = barrel === 'Short' ? SHORT_CHARGE_SHIFT : barrel === 'Long' ? LONG_CHARGE_SHIFT : 0;
  cockingTube(m, barrel === 'Short' ? FRONT_SIGHT_SHORT : barrel === 'Long' ? FRONT_SIGHT_LONG : FRONT_SIGHT_STD, CHARGE_REST_Z + shift + CHARGE_TRAVEL, GUNMETAL, GUNMETAL_DARK);
  if (barrel === 'Short') tropical(m, finished);
  else if (barrel === 'Long') slotted(m, finished);
  else slab(m, finished);
}

/** A thin steel cap over a handguard's end, cut to its outline, with the barrel's hole through it. */
function endCap(m: Mesher, outline: readonly V2[], z: number, depth: number): void {
  m.use(GUNMETAL);
  m.at([0, 0, z], null, () => m.front(outline, depth, { bevel: 0.0009, smooth: 45, holes: [circle(0, BORE, 0.0092, 24)] }));
}

/** Standard barrel: the slab-sided handguard with its three vents, slim, a chequered palm panel, a push pin at the front. */
function slab(m: Mesher, finished: (draw: (f: Furniture) => void) => void): void {
  const front = -0.408;
  const mid = (BACK + front) / 2, len = BACK - front;
  const outline = (k: number): V2[] => poly([
    [-0.0112 * k, 0.0150, 0.003], [0.0112 * k, 0.0150, 0.003], [0.0166 * k, 0.0222, 0.004], [0.0166 * k, 0.0535, 0.004],
    [0.0116 * k, 0.0610, 0.003], [-0.0116 * k, 0.0610, 0.003], [-0.0166 * k, 0.0535, 0.004], [-0.0166 * k, 0.0222, 0.004],
  ], 0.001, 4);
  finished(f => {
    m.use(f.base);
    m.at([0, 0, mid], null, () => m.front(outline(1), len, { bevel: 0.0022, smooth: 45 }));
    m.mirror(() => {
      m.use(f.grip);
      m.at([0.0164, 0, 0], null, () => m.side(poly([[BACK - 0.016, 0.0245], [BACK - 0.016, 0.0400], [front + 0.020, 0.0400], [front + 0.026, 0.0245]], 0.003), 0.0016, { bevel: 0.0006, smooth: 45 }));
      m.use(f.dark);
      for (let i = 0; i < 13; i++) m.at([0.0172, 0.0322, BACK - 0.030 - i * 0.0155], [0.6, 0, 0], () => m.box(0.0006, 0.0150, 0.0012, 0.0002));
    });
  });
  m.mirror(() => {
    m.use(F.black);
    for (const z of [-0.232, -0.284, -0.336]) m.at([0.0160, 0, 0], null, () => m.side(slot(z - 0.012, 0.0472, z + 0.012, 0.0472, 0.0027, 6), 0.0022, { bevel: 0.0002 }));
    hexX(m, 0.0170, 0.0480, front + 0.016, 1, 0.0030, STEEL_BRIGHT);
  });
  endCap(m, outline(1.04), front - 0.0020, 0.0060);
  endCap(m, outline(1.04), BACK - 0.0010, 0.0050);
}

/** Short barrel: the wide sculpted handguard, drawn in: a smooth palm swell deepening to the rear, a flared lip at the front. */
function tropical(m: Mesher, finished: (draw: (f: Furniture) => void) => void): void {
  // z, half width at the palm, half width at the shoulder, belly, palm height, shoulder height.
  const st: readonly (readonly [number, number, number, number, number, number])[] = [
    [-0.3745, 0.0198, 0.0158, 0.0205, 0.0350, 0.0500], [-0.3715, 0.0212, 0.0166, 0.0186, 0.0345, 0.0505], [-0.3630, 0.0214, 0.0168, 0.0180, 0.0342, 0.0505],
    [-0.3540, 0.0204, 0.0164, 0.0192, 0.0342, 0.0505], [-0.3300, 0.0205, 0.0166, 0.0182, 0.0338, 0.0505], [-0.2900, 0.0212, 0.0170, 0.0166, 0.0330, 0.0502],
    [-0.2450, 0.0216, 0.0172, 0.0150, 0.0322, 0.0500], [-0.2000, 0.0214, 0.0172, 0.0140, 0.0318, 0.0500], [-0.1700, 0.0204, 0.0168, 0.0140, 0.0320, 0.0502], [BACK, 0.0190, 0.0162, 0.0145, 0.0325, 0.0505],
  ];
  const rings = st.map(([z, w, s, yb, yp, ys]): V3[] => {
    const half: V2[] = [[0, yb], [w * 0.40, yb + 0.0006], [w * 0.72, yb + 0.0034], [w * 0.93, yb + (yp - yb) * 0.5], [w, yp], [w * 0.99, yp + 0.0060], [(w + s) / 2, ys - 0.0040], [s, ys], [s * 0.86, ys + 0.0065], [0.0100, 0.0608]];
    return [...half.map(([x, y]): V3 => [x, y, z]), ...half.slice(1).reverse().map(([x, y]): V3 => [-x, y, z])];
  });
  finished(f => {
    m.use(f.base);
    m.loft(rings, { capStart: true, capEnd: true });
    // Fine ribs under the palm, and a thumb groove along the shoulder.
    m.use(f.dark);
    for (let i = 0; i < 9; i++) {
      const z = -0.196 - i * 0.0165;
      const t = i / 8;
      m.at([0, 0.0146 + t * 0.0040, z], null, () => m.box(0.0220, 0.0020, 0.0048, 0.0009));
    }
    m.mirror(() => m.at([0.0196, 0.0462, -0.262], [0.002, 0, -0.30], () => m.box(0.0012, 0.0030, 0.150, 0.0005)));
  });
  m.mirror(() => {
    m.use(GUNMETAL_DARK);
    m.at([0.0196, 0.0420, -0.3560], [0, Math.PI / 2, 0], () => m.pipe(0.0050, 0.0032, 0.0030, 20));
    m.use(F.black);
    m.at([0.0196, 0.0420, -0.3560], [0, Math.PI / 2, 0], () => m.cyl(0.0032, 0.0022, 16, 0));
  });
  endCap(m, poly([[-0.0120, 0.0230, 0.003], [0.0120, 0.0230, 0.003], [0.0165, 0.0320, 0.004], [0.0150, 0.0520, 0.004], [0.0095, 0.0600, 0.002], [-0.0095, 0.0600, 0.002], [-0.0150, 0.0520, 0.004], [-0.0165, 0.0320, 0.004]], 0.001, 4), -0.3765, 0.0046);
}

/** Long barrel: the slotted shroud over a ribbed forearm, both slim. */
function slotted(m: Mesher, finished: (draw: (f: Furniture) => void) => void): void {
  const front = -0.548;
  const mid = (BACK + front) / 2, len = BACK - front;
  const holes: V2[][] = [];
  for (let i = 0; i < 6; i++) holes.push(slot(-0.206 - i * 0.057, 0.0520, -0.238 - i * 0.057, 0.0520, 0.0030, 5));
  m.use(F.black);
  m.at([0, 0.0480, mid], null, () => m.cyl(0.0112, len, 16));
  const cap = poly([[-0.0118, 0.0150, 0.003], [0.0118, 0.0150, 0.003], [0.0172, 0.0230, 0.004], [0.0172, 0.0550, 0.003], [0.0110, 0.0618, 0.002], [-0.0110, 0.0618, 0.002], [-0.0172, 0.0550, 0.003], [-0.0172, 0.0230, 0.004]], 0.001, 4);
  finished(f => {
    m.use(f.base);
    m.mirror(() => m.at([0.0150, 0, 0], null, () => m.side(poly([[BACK, 0.0405], [front, 0.0405], [front, 0.0595], [BACK, 0.0595]], 0.001), 0.0042, { bevel: 0.0010, holes })));
    m.at([0, 0.0592, mid], null, () => m.box(0.0280, 0.0048, len, 0.0014));
    m.at([0, 0, mid], null, () => m.front(poly([[-0.0118, 0.0152, 0.003], [0.0118, 0.0152, 0.003], [0.0168, 0.0225, 0.004], [0.0168, 0.0412], [-0.0168, 0.0412], [-0.0168, 0.0225, 0.004]], 0.001, 4), len, { bevel: 0.0018, smooth: 45 }));
    m.use(f.grip);
    for (let i = 0; i < 19; i++) m.at([0, 0.0282, BACK - 0.020 - i * 0.0195], null, () => m.box(0.0350, 0.0180, 0.0085, 0.0012));
  });
  endCap(m, cap, front - 0.0020, 0.0070);
  endCap(m, cap, BACK - 0.0010, 0.0050);
}

/** SD barrel: the ribbed black shroud and the suppressor out of it, slim: one clean tube, as long as the big one. */
export function slimSd(m: Mesher): void {
  const y = 0.0435;
  m.use(GUNMETAL);
  m.at([0, y, BACK + 0.0005], null, () => m.cyl(0.0206, 0.0070, 28, 0.0012));
  m.use(SD_POLY);
  m.at([0, y, -0.2590], null, () => m.cyl(0.0190, 0.2060, 28, 0.0012));
  for (let i = 0; i < 17; i++) {
    const z = -0.1660 - i * 0.01165;
    m.use(SD_GRIP);
    m.at([0, y, z], null, () => m.cyl(0.0206, 0.0068, 26, 0.0016));
    m.use(SD_DARK);
    m.at([0, y, z - 0.0058], null, () => m.cyl(0.0188, 0.0030, 24, 0.0003));
  }
  m.use(GUNMETAL);
  m.at([0, y, -0.3635], null, () => m.cyl(0.0200, 0.0060, 28, 0.0014));
  // The can: a long plain tube, one weld ring, a dished mouth.
  m.use(GUNMETAL);
  m.at([0, BORE, (-0.3600 - 0.5630) / 2], null, () => m.cyl(0.0152, 0.2030, 30, 0.0016));
  m.at([0, BORE, FRONT_SIGHT_SHORT], null, () => m.cyl(0.0164, 0.0190, 28, 0.0010));
  m.use(GUNMETAL_DARK);
  m.at([0, BORE, -0.4180], null, () => m.cyl(0.0156, 0.0028, 28, 0.0006));
  m.at([0, BORE, -0.5520], null, () => m.cyl(0.0155, 0.0022, 28, 0.0005));
  m.at([0, BORE, -0.5625], null, () => m.pipe(0.0138, 0.0062, 0.0030, 28));
  m.use(F.black);
  m.at([0, BORE, -0.5630], null, () => m.cyl(0.0063, 0.0036, 18, 0));
}
