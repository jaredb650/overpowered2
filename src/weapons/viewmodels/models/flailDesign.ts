/** Flail art kit. Worn phosphate, blued steel and subdued paint. */
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { hexX, screwX } from '../kit/details';
import { poly, rect, slot, slotRow } from '../kit/shapes';

export const STEEL: Finish = { ...F.parkerized, color: 0x595955, rough: 0.51, metal: 0.47, wear: 0.22 };
export const DARK: Finish = { ...F.parkerized, color: 0x363638, metal: 0.39, wear: 0.24 };
export const NICKEL: Finish = { ...F.steel, color: 0x82817b, rough: 0.42, metal: 0.72 };
export const PAINT = 0xb4ac8d;
export const BORE = 0.044;
export const POST = -0.585;
export const IRONS = 0.112;
export const MUZZLE = -0.648;
export const MUZZLE_HEAVY = -0.729;

/** A folded pair of pressed channels. The two kits have opposite silhouettes. */
function runners(m: Mesher, z: number, dir: number, length: number): void {
  m.use(DARK);
  m.at([0, 0.014, z], null, () => m.front(poly([
    [-0.02, 0.013], [0.02, 0.013], [0.018, -0.006], [0.011, -0.012], [-0.011, -0.012], [-0.018, -0.006],
  ]), 0.024));
  m.mirror(() => {
    m.use(F.steelDark);
    m.at([0.017, 0.011, z], null, () => {
      m.side(poly([[-dir * 0.009, -0.006], [-dir * 0.009, 0.006], [0, 0.009],
        [dir * length, 0.004], [dir * length, -0.006], [0, -0.009]], 0.002), 0.009);
      m.use(NICKEL);
      m.at([0.0045, 0, dir * length / 2], null, () => m.side(slot(-length * 0.39, 0, length * 0.39, 0, 0.0016, 3), 0.0014, { bevel: 0.00045 }));
      hexX(m, 0.0046, 0, 0, 1, 0.0042, NICKEL);
      m.use(F.rubber);
      m.at([0, -0.003, dir * length], null, () => m.side(poly([
        [-dir * 0.013, 0.006], [dir * 0.002, 0.008], [dir * 0.012, -0.009],
        [-dir * 0.014, -0.009], [-dir * 0.017, -0.004],
      ]), 0.014));
    });
  });
}

function standard(m: Mesher): void {
  m.use(F.barrel);
  m.at([0, BORE, 0], null, () => m.lathe([
    [0.014, -0.18, 0], [0.014, -0.449], [0.012, -0.459], [0.012, -0.48],
    [0.0105, -0.486], [0.0105, -0.606], [0.016, -0.611], [0.016, MUZZLE + 0.003],
    [0.013, MUZZLE], [0.008, MUZZLE], [0.008, -0.62], [0, -0.618, 0],
  ], 18));
  m.use(DARK);
  m.at([0, 0.023, -0.338], null, () => m.cyl(0.008, 0.24, 12));
  m.use(NICKEL);
  for (const z of [-0.617, -0.639]) m.at([0, BORE, z], null, () => m.pipe(0.0165, 0.014, 0.003, 16));
  m.use(F.black);
  for (let i = 0; i < 8; i++) m.at([0, BORE, -0.628], [0, 0, i * Math.PI / 4], () => {
    m.at([0, 0.0158, 0], null, () => m.top(slot(0, -0.005, 0, 0.005, 0.0024, 3), 0.0012, { bevel: 0 }));
  });

  // Rounded cooling slots in a single pressed panel.
  const hood = poly([[-0.198, 0.068], [-0.416, 0.068], [-0.451, 0.055], [-0.451, 0.034],
    [-0.408, 0.018], [-0.383, 0.018], [-0.363, 0.035], [-0.198, 0.035]], 0.004);
  const vents = Array.from({ length: 7 }, (_, i) => {
    const z = -0.243 - i * 0.028;
    return slot(z - 0.004, 0.056, z - 0.004, 0.044, 0.006, 5);
  });
  m.mirror(() => {
    m.use(STEEL);
    m.at([0.0195, 0, 0], null, () => m.side(hood, 0.004, { bevel: 0.0012, holes: vents }));
    m.use(F.black);
    m.at([0.016, 0.05, -0.336], null, () => m.box(0.002, 0.028, 0.205, 0));
    screwX(m, 0.0216, 0.048, -0.218, 1, 0.0034);
    screwX(m, 0.0216, 0.045, -0.437, 1, 0.0034);
  });
  m.use(DARK);
  m.at([0, 0.066, 0], null, () => m.top(rect(-0.019, -0.417, 0.019, -0.198, 0.005), 0.005,
    { holes: slotRow(0, -0.245, 0, -0.391, 5, 0.016, 0.01) }));
  m.at([0, 0, -0.44], null, () => m.side(poly([[-0.014, 0.013], [0.012, 0.013], [0.027, 0.068], [-0.014, 0.054]]), 0.036));
  runners(m, -0.448, -1, 0.142);
}

/** The heavy kit gets one uninterrupted row of long oval windows, a low spine and a bell silhouette. */
function heavy(m: Mesher): void {
  const steel: Finish = { ...F.barrel, color: 0x676765, metal: 0.74 };
  const jacket: Finish = { ...DARK, color: 0x545451, rough: 0.49, metal: 0.52 };
  const wall = rect(-0.623, 0.025, -0.194, 0.063, 0.003);
  const slots = Array.from({ length: 8 }, (_, i) => {
    const z = -0.244 - i * 0.048;
    return slot(z - 0.0115, BORE, z + 0.0115, BORE, 0.0095, 6);
  });
  m.at([0, BORE, 0], null, () => {
    m.use(steel);
    m.lathe([[0.014, -0.18, 0], [0.014, -0.244], [0.011, -0.25], [0.011, -0.635, 0]], 16);
    for (let i = 0; i < 8; i++) {
      m.at([0, 0, 0], [0, 0, i * Math.PI / 4], () => {
        m.use(F.barrelBlack);
        m.at([0, 0.0109, -0.433], null, () => m.box(0.0028, 0.0007, 0.363, 0));
      });
    }
  });
  m.mirror(() => {
    m.use(jacket);
    m.at([0.019, 0, 0], null, () => m.side(wall, 0.0038, { holes: slots, bevel: 0.00115 }));
    for (const y of [0.0255, 0.0625]) {
      m.at([0.0174, y, -0.408], [0, 0, y > BORE ? -0.78 : 0.78], () => m.box(0.0038, 0.009, 0.424, 0.001));
    }
  });
  m.use(jacket);
  m.at([0, 0.0646, 0], null, () => m.top(rect(-0.016, -0.621, 0.016, -0.198, 0.001), 0.0036,
    { holes: slotRow(0, -0.266, 0, -0.554, 7, 0.025, 0.012), bevel: 0.001 }));
  m.at([0, 0.0235, -0.41], null, () => m.box(0.032, 0.004, 0.424, 0.001));
  for (const z of [-0.213, -0.612]) {
    m.use(DARK);
    m.at([0, BORE, z], null, () => m.front(poly([[-0.024, -0.016], [-0.017, -0.024], [0.017, -0.024],
      [0.024, -0.016], [0.024, 0.016], [0.016, 0.026], [-0.016, 0.026], [-0.024, 0.016]]), 0.023));
    m.mirror(() => hexX(m, 0.024, BORE, z, 1, 0.0044, NICKEL));
  }
  runners(m, -0.612, 1, 0.213);
  m.use(DARK);
  m.at([0.0365, 0.023, -0.353], null, () => m.side(rect(-0.025, -0.01, 0.025, 0.01, 0.004), 0.012, {
    holes: [slot(-0.014, 0, 0.014, 0, 0.004)],
  }));
  m.at([0, BORE, 0], null, () => {
    m.use(F.barrelBlack);
    m.lathe([[0.02, -0.62, 0], [0.02, -0.639], [0.017, -0.642], [0.017, -0.659],
      [0.014, -0.666], [0.014, -0.681], [0.026, -0.718], [0.028, -0.721],
      [0.028, MUZZLE_HEAVY + 0.002], [0.026, MUZZLE_HEAVY], [0.023, MUZZLE_HEAVY],
      [0.008, -0.68], [0, -0.672, 0]], 24);
    m.use(steel);
    for (const z of [-0.645, -0.653]) m.at([0, 0, z], null, () => m.pipe(0.0198, 0.016, 0.004, 20));
    m.use(NICKEL);
    m.at([0, 0, -0.678], null, () => m.pipe(0.015, 0.013, 0.004, 20));
    m.use(F.black);
    m.at([0, 0, -0.685], null, () => m.cyl(0.009, 0.004, 14));
  });
}

/** Shared lower grip and a flush pad so the laser fits either front. */
export function flailFront(m: Mesher): void {
  m.part('frontStd', [0, 0, 0], () => standard(m));
  m.part('frontHeavy', [0, 0, 0], () => heavy(m));
  m.use(DARK);
  m.at([0, 0.039, -0.192], null, () => m.front(poly([[-0.03, -0.021], [-0.017, -0.037],
    [0.017, -0.037], [0.03, -0.021], [0.03, 0.021], [0.019, 0.034], [-0.019, 0.034], [-0.03, 0.021]]), 0.025));
  m.mirror(() => {
    m.use(DARK);
    m.at([0.024, 0, 0], null, () => m.side(poly([[-0.19, 0.036], [-0.375, 0.036], [-0.385, 0.024],
      [-0.364, 0.009], [-0.224, 0.009], [-0.192, 0.015]], 0.004), 0.006));
    m.use(F.rubber);
    for (let i = 0; i < 9; i++) {
      m.at([0.027, 0.022, -0.219 - 0.016 * i], [0.11, 0, 0], () => m.box(0.0026, 0.018, 0.008, 0.0008));
    }
  });
  m.use(F.polymerStipple);
  m.side(poly([[-0.192, 0.032], [-0.377, 0.032], [-0.362, -0.005, 0.004],
    [-0.344, -0.005], [-0.336, 0], [-0.24, 0], [-0.228, -0.006], [-0.198, 0.001]], 0.004), 0.046, { bevel: 0.005 });
  m.use(STEEL);
  m.at([0.029, 0.023, -0.353], null, () => m.side(rect(-0.025, -0.01, 0.025, 0.01, 0.005), 0.004));
  m.part('post', [0, BORE, POST], () => {
    m.use(DARK);
    m.pipe(0.015, 0.0105, 0.021, 16);
    m.side(poly([[-0.012, 0.01], [0.013, 0.01], [0.006, 0.054], [-0.006, 0.054]], 0.002), 0.011);
    m.at([0, IRONS - BORE, 0], null, () => {
      m.front(poly([[-0.014, 0.009], [-0.011, -0.01], [-0.006, -0.016], [0.006, -0.016],
        [0.011, -0.01], [0.014, 0.009], [0.0105, 0.007], [0.007, -0.009], [-0.007, -0.009], [-0.0105, 0.007]], 0.001), 0.009);
      m.use(F.black);
      m.at([0, -0.005, 0], null, () => m.box(0.003, 0.01, 0.005, 0.0005));
      m.use({ ...F.white, color: 0xdcd8be });
      m.at([0, -0.0016, 0.0026], null, () => m.box(0.0017, 0.003, 0.0006, 0));
    });
  });
}
