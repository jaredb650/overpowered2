/** The Bodkin's body: the one-piece shell with its inlays, the swept guard and grip, the barrel, and the parts of its action mods. */
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect } from '../kit/shapes';
import { hexX, knurl, rail } from '../kit/details';
import {
  AMBER, BARREL, BLACK, BLUE, BLUE_DEEP, BORE, BREECH, GRAPHITE, GRIPPY, GUNMETAL, MAG_MOUTH_Y, MAG_Z, MUZZLE, SHELL_BACK, SHELL_FRONT,
  STEEL_RAW, TUNGSTEN, WHITE, WHITE_DEEP, along, belly, crown, flank, inlay, rounded, shellRing, steps, sweep,
} from './bodkinParts';

export function shell(m: Mesher): void {
  m.use(WHITE);
  m.loft([...steps(SHELL_FRONT, -0.260, 18), ...steps(-0.235, 0.100, 13), ...steps(0.112, 0.180, 9), ...steps(0.200, SHELL_BACK, 7)].map(z => shellRing(z)), { capStart: true, capEnd: true });

  m.mirror(() => {
    // The speed line: a blue blade from the nose, running out to a point over the trigger.
    m.use(BLUE);
    inlay(m, [-0.3900, 0.0268], [-0.3860, 0.0330], [-0.0850, 0.0216], [-0.0850, 0.0226]);
    // The line the stock parts on: down off the rib, the long slant back, and in to the magazine.
    inlay(m, [0.0600, 0.0440], [0.0740, 0.0635], [0.0634, 0.0440], [0.0774, 0.0635]);
    inlay(m, [0.0604, 0.0410], [0.0604, 0.0446], [0.1500, -0.0040], [0.1500, -0.0004]);
    inlay(m, [0.1424, -0.0200], [0.1478, -0.0026], [0.1456, -0.0200], [0.1512, -0.0026]);
    // Raked cooling slits, shorter to the back.
    m.use(BLACK);
    for (let i = 0; i < 5; i++) {
      const z = -0.3680 + i * 0.0170, top = 0.0560, low = 0.0405 + i * 0.0016, k = 0.42;
      inlay(m, [z, low], [z + (top - low) * k, top], [z + 0.0066, low], [z + 0.0066 + (top - low) * k, top], 0.0007);
    }
    // The heel's inlay: graphite, following the butt.
    m.use(GRAPHITE);
    inlay(m, [0.2420, -0.0300], [0.2470, 0.0040], [0.2790, -0.0385], [0.2880, 0.0230], 0.0007);
    m.use(BLUE);
    inlay(m, [0.2380, -0.0296], [0.2430, 0.0032], [0.2402, -0.0300], [0.2452, 0.0038], 0.0009, 1);
    // The takedown pin, a blue eye in a steel ring.
    m.at([flank(-0.1240, 0.0100) + 0.0002, 0.0100, -0.1240], [0, Math.PI / 2 , 0], () => {
      m.use(GUNMETAL);
      m.lathe([[0, 0.0014, 0], [0.0030, 0.0014], [0.0036, 0.0022], [0.0058, 0.0022], [0.0066, 0.0010], [0.0066, -0.0030], [0, -0.0030, 0]], 26);
      m.use(BLUE);
      m.at([0, 0, 0.0015], null, () => m.cyl(0.0028, 0.0014, 18, 0.0005));
    });
    breechWindow(m);
  });
  // The chamber light, a thread of cyan over the breech window. Left side: the player's.
  m.reflected(() => {
    m.use(BLACK);
    inlay(m, [BREECH.z0 - 0.002, 0.0560], [BREECH.z0 - 0.002, 0.0592], [BREECH.z1 + 0.002, 0.0560], [BREECH.z1 + 0.002, 0.0592], 0.0004);
    m.glow('status', () => inlay(m, [BREECH.z0, 0.0570], [BREECH.z0, 0.0581], [BREECH.z1, 0.0570], [BREECH.z1, 0.0581], 0.0008));
  });

  // The cheek: a soft graphite saddle over the comb, and the butt.
  const comb = (z: number, grow: number): V3[] => {
    const w = flank(z, crown(z) - 0.0120) + grow, top = crown(z);
    return rounded([[w * 0.98, top - 0.0130, 0.0006], [w * 0.955, top - 0.0088 + grow, 0.008], [w * 0.5, top + grow, 0.007]]).map(([x, y]): V3 => [x, y, z]);
  };
  m.use(GRAPHITE);
  m.loft([[0.1500, -0.0006], [0.1520, 0.0010], ...steps(0.170, 0.272, 6).map(z => [z, 0.0013]), [0.2860, 0.0010], [0.2880, -0.0006]].map(([z, g]) => comb(z!, g!)), { capStart: true, capEnd: true });
  m.use(BLUE);
  m.loft([[SHELL_BACK - 0.0020, 0.0006], [SHELL_BACK + 0.0014, 0.0006]].map(([z, g]) => shellRing(SHELL_BACK, g!, z!)), { capStart: true, capEnd: true });
  m.use(F.rubber);
  m.loft([[0.0012, 0.0004], [0.0024, 0.0014], [0.0120, 0.0014], [0.0150, -0.0010], [0.0162, -0.0050]].map(([z, g]) => shellRing(SHELL_BACK, g!, SHELL_BACK + z!)), { capStart: true, capEnd: true });
  m.use(BLACK);
  for (let i = 0; i < 11; i++) m.at([0, 0.0400 - i * 0.0080, SHELL_BACK + 0.0161 + (0.0400 - i * 0.0080 - 0.0540) * 0.16], [-0.16, 0, 0], () => m.box(0.0230, 0.0018, 0.0010, 0.0002));

  // Under the fore-end: the grippy cradle the support hand lies in.
  m.use(GRIPPY);
  m.loft([[-0.3080, -0.0010], [-0.3060, 0.0010], ...steps(-0.290, -0.180, 7).map(z => [z, 0.0014]), [-0.1640, 0.0010], [-0.1620, -0.0010]].map(([z, g]) => {
    const w = flank(z!, belly(z!) + 0.0120) + g!, low = belly(z!) - g!;
    return rounded([[w * 0.54, low, 0.007], [w * 0.93, low + 0.0095, 0.008], [w, low + 0.0135, 0.0006]]).map(([x, y]): V3 => [x, y, z!]);
  }), { capStart: true, capEnd: true });

  // The bottom chute the empties drop from, ahead of the magazine, and the magazine's mouth.
  m.use(GUNMETAL);
  m.at([0, -0.0138, 0.0900], null, () => m.top(rect(-0.0112, -0.0230, 0.0112, 0.0230, 0.0040), 0.0024, { bevel: 0.0008, holes: [rect(-0.0082, -0.0195, 0.0082, 0.0195, 0.0026)] }));
  m.use(BLACK);
  m.at([0, -0.0136, 0.0900], null, () => m.box(0.0168, 0.0010, 0.0396, 0));
  m.use(BLUE);
  m.at([0, MAG_MOUTH_Y - 0.0006, MAG_Z], null, () => m.top(rect(-0.0165, -0.0350, 0.0165, 0.0350, 0.0050), 0.0050, { bevel: 0.0013, holes: [rect(-0.0131, -0.0312, 0.0131, 0.0312, 0.002)] }));
  m.use(BLACK);
  m.at([0, MAG_MOUTH_Y + 0.0010, MAG_Z], null, () => m.box(0.0262, 0.0010, 0.0624, 0));
  // The catch behind it.
  m.use(GUNMETAL);
  m.at([0, -0.0500, 0.2350], [-0.28, 0, 0], () => m.box(0.0200, 0.0160, 0.0052, 0.0016));

  // Small dark marks on the stock.
  m.at([-flank(0.195, 0.012) - 0.0010, 0.0120, 0.1950], [0, -Math.PI / 2, 0.0], () => m.decal('serial', 0.036, 0.0044, 0x39445a));
  m.at([-flank(-0.050, 0.050) - 0.0010, 0.0400, -0.0500], [0, -Math.PI / 2, 0], () => m.decal('op2', 0.026, 0.0064, 0x1c4696));
}

/** The window over the rising chamber: a blue frame standing off the shell, dark inside. The chamber block rides between the two. */
function breechWindow(m: Mesher): void {
  const { z0, z1, y0, y1 } = BREECH;
  m.use(BLACK);
  inlay(m, [z0, y0], [z0, y1], [z1, y0], [z1, y1], 0.0002);
  m.use(BLUE);
  const x = flank((z0 + z1) / 2, (y0 + y1) / 2);
  const cut = 0.0055;
  m.at([x + 0.0004, 0, 0], null, () => m.side(poly([
    [z0 - 0.0026, y0 - 0.0026], [z1 + 0.0026 - cut, y0 - 0.0026], [z1 + 0.0026, y0 - 0.0026 + cut], [z1 + 0.0026, y1 + 0.0026], [z0 - 0.0026 + cut, y1 + 0.0026], [z0 - 0.0026, y1 + 0.0026 - cut],
  ], 0.0016), 0.0044, { bevel: 0.0010, holes: [poly([
    [z0, y0], [z1 - cut, y0], [z1, y0 + cut], [z1, y1], [z0 + cut, y1], [z0, y1 - cut],
  ], 0.0012)] }));
}

/** The chamber that rises to the barrel for every dart: a steel block with a blue witness band, seen in both windows. */
export function chamber(m: Mesher): void {
  m.part('chamber', [0, (BREECH.y0 + BREECH.y1) / 2 - 0.0036, (BREECH.z0 + BREECH.z1) / 2], () => m.mirror(() => {
    const x = flank(0.121, 0.042);
    m.use(STEEL_RAW);
    m.at([x + 0.0002, 0, 0], null, () => m.box(0.0020, 0.0116, 0.0385, 0.0007, 0.0012));
    m.use(GUNMETAL);
    for (let i = 0; i < 6; i++) m.at([x + 0.0013, 0.0010, 0.0140 - i * 0.0032], null, () => m.box(0.0006, 0.0072, 0.0014, 0.0002));
    m.use(BLUE);
    m.at([x + 0.0013, 0, -0.0110], null, () => m.box(0.0005, 0.0116, 0.0044, 0.0002));
  }));
}

/** The grip's cuts, top to bottom: front and back edges `[z, y]`, half width. */
const GRIP: readonly (readonly [fz: number, fy: number, bz: number, by: number, half: number])[] = [
  [-0.0280, -0.0030, 0.0400, -0.0030, 0.0186], [-0.0240, -0.0200, 0.0370, -0.0170, 0.0168], [-0.0200, -0.0360, 0.0372, -0.0320, 0.0163],
  [-0.0150, -0.0560, 0.0410, -0.0500, 0.0168], [-0.0095, -0.0760, 0.0465, -0.0690, 0.0170], [-0.0035, -0.0950, 0.0525, -0.0880, 0.0168],
  [0.0010, -0.1110, 0.0575, -0.1050, 0.0170], [0.0020, -0.1235, 0.0590, -0.1180, 0.0164],
];
const GRIP_ROWS = GRIP.map((r, i) => [i, ...r]);

function gripRing(t: number, grow = 0, u0 = -1, u1 = 1): V3[] {
  const [fz, fy, bz, by, half] = [1, 2, 3, 4, 5].map(c => along(GRIP_ROWS, t * (GRIP.length - 1), c)) as [number, number, number, number, number];
  return Array.from({ length: 32 }, (_, i): V3 => {
    const a = -i / 32 * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const u = Math.min(u1, Math.max(u0, Math.sign(c) * Math.abs(c) ** 0.72));
    const k = 1 + 2 * grow / Math.hypot(bz - fz, by - fy);
    return [Math.sign(s) * Math.abs(s) ** 0.6 * (half + grow) * (1 + 0.06 * u), (fy + by) / 2 + (by - fy) / 2 * u * k, (fz + bz) / 2 + (bz - fz) / 2 * u * k];
  });
}

export function gripAndGuard(m: Mesher): void {
  m.use(WHITE);
  m.loft(steps(0, 1, 24).map(t => gripRing(t)), { capStart: true, capEnd: true });
  // The guard: out of the fore-end's belly, one long sweep down to the foot of the grip.
  sweep(m, [
    [-0.2150, 0.0060, 0.0170, 0.0060], [-0.1750, -0.0010, 0.0172, 0.0066], [-0.1400, -0.0120, 0.0150, 0.0068], [-0.1130, -0.0310, 0.0112, 0.0056],
    [-0.0900, -0.0570, 0.0092, 0.0048], [-0.0670, -0.0840, 0.0088, 0.0046], [-0.0430, -0.1070, 0.0094, 0.0050], [-0.0160, -0.1190, 0.0120, 0.0056],
    [0.0140, -0.1210, 0.0146, 0.0060], [0.0400, -0.1180, 0.0150, 0.0056],
  ], 40);
  // A blue liner along the inside of the sweep, where it is thinnest.
  m.use(BLUE);
  sweep(m, [[-0.1060, -0.0300, 0.0050, 0.0014], [-0.0860, -0.0532, 0.0052, 0.0016], [-0.0636, -0.0802, 0.0052, 0.0016], [-0.0404, -0.1024, 0.0050, 0.0014]], 14, 14);
  // The grip's stippled wrap, back and sides, a plain white spine line left in front.
  m.use(GRIPPY);
  m.loft(steps(0.24, 0.90, 14).map((t, i, all) => gripRing(t, i === 0 || i === all.length - 1 ? -0.0004 : 0.0009, -0.72, 1)), { capStart: true, capEnd: true });
  m.use(GRAPHITE);
  m.at([0, -0.1222, 0.0330], [0.09, 0, 0], () => m.box(0.0270, 0.0060, 0.0420, 0.0020, 0.0030));

  m.part('selector', [0, 0.0130, 0.0190], () => m.mirror(() => m.at([flank(0.019, 0.013) + 0.0004, 0, 0], [0, Math.PI / 2, 0], () => {
    m.use(GUNMETAL);
    m.cyl(0.0068, 0.0024, 26, 0.0007);
    m.use(BLUE);
    m.at([0, 0, 0.0012], null, () => m.box(0.0100, 0.0034, 0.0022, 0.0007));
  })));
  m.part('trigger', [0, -0.0080, -0.0420], () => {
    m.use(GUNMETAL);
    m.side(poly([
      [-0.0050, 0.0040], [0.0050, 0.0040], [0.0040, -0.0080, 0.006], [0.0026, -0.0160, 0.006], [-0.0030, -0.0262, 0.0015],
      [-0.0060, -0.0250, 0.0015], [-0.0016, -0.0150, 0.006], [-0.0018, -0.0070, 0.006],
    ], 0.001, 5), 0.0076, { bevel: 0.0012, smooth: 45 });
  });
}

/** The left-hand charging handle in its slot, forward where the hand comes off the fore-end. It stays still when the gun fires. */
export function chargingHandle(m: Mesher): void {
  m.reflected(() => {
    m.use(BLUE);
    inlay(m, [-0.2060, 0.0438], [-0.2060, 0.0542], [-0.1040, 0.0438], [-0.1040, 0.0542], 0.0008);
    m.use(BLACK);
    inlay(m, [-0.2030, 0.0462], [-0.2030, 0.0518], [-0.1070, 0.0462], [-0.1070, 0.0518], 0.0011);
  });
  m.part('charge', [-0.0210, 0.0490, -0.1900], () => {
    m.use(GUNMETAL);
    m.at([-0.0030, 0, 0], null, () => m.box(0.0070, 0.0044, 0.0120, 0.0010));
    // A swept paddle, not a knob: it lies back along the gun.
    m.at([-0.0098, 0, 0.0020], null, () => m.top(poly([[0.0040, -0.0080, 0.002], [-0.0046, -0.0050, 0.004], [-0.0066, 0.0080, 0.003], [-0.0030, 0.0120, 0.002], [0.0040, 0.0060, 0.002]], 0.001, 5), 0.0098, { bevel: 0.0022, smooth: 45 }));
    m.use(BLUE);
    m.at([-0.0148, 0, 0.0040], [0, -0.16, 0], () => m.box(0.0014, 0.0044, 0.0100, 0.0005));
  });
}

/** The barrel out of the nose: a blue collar, a plain slim barrel, a flash hider with raked slots. */
export function barrel(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(BLUE);
    m.lathe([[0.0130, -0.4040, 0], [0.0150, -0.4100], [0.0150, -0.4158], [0.0136, -0.4184], [0.0092, -0.4184, 0]], 30);
    m.use(BARREL);
    m.lathe([[0.0112, -0.4100, 0], [0.0112, -0.4300], [0.0098, -0.4340], [0.0098, -0.4500], [0, -0.4500, 0]], 26);
    m.use(GUNMETAL);
    m.lathe([[0.0098, -0.4440, 0], [0.0126, -0.4460], [0.0130, -0.4490], [0.0130, -0.4560], [0.0120, -0.4590], [0.0120, -0.4840], [0.0108, MUZZLE], [0.0062, MUZZLE], [0.0056, MUZZLE + 0.0060], [0.0050, MUZZLE + 0.0300, 0]], 28);
    m.use(BLACK);
    m.at([0, 0, MUZZLE + 0.0290], null, () => m.cyl(0.0052, 0.0020, 16, 0));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
      m.at([Math.cos(a) * 0.0119, Math.sin(a) * 0.0119, -0.4715], [0, 0, a], () => m.top(poly([[-0.0010, -0.0098], [0.0006, -0.0098], [0.0006, 0.0098], [-0.0010, 0.0098]], 0.0002), 0.0040, { bevel: 0.0002 }));
    }
  });
}

/** The parts of the trigger, dart and magazine-well mods. */
export function actionMods(m: Mesher): void {
  const plate = poly([[0.0250, 0.0110, 0.004], [0.0250, -0.0060, 0.004], [0.0170, -0.0110, 0.004], [-0.0230, -0.0110, 0.004], [-0.0280, 0.0010, 0.004], [-0.0200, 0.0110, 0.004]], 0.002, 5);
  // Five to a burst: a graphite cam plate each side, a ratchet drum, five blue pips.
  m.part('burstCam', [0, 0.0200, 0.0230], () => m.mirror(() => {
    m.use(GRAPHITE);
    m.at([0.0214, 0, 0], null, () => m.side(plate, 0.0060, { bevel: 0.0014, smooth: 45 }));
    m.at([0.0250, 0.0020, 0.0080], [0, Math.PI / 2, 0], () => knurl(m, 0.0072, 0.0034, STEEL_RAW, 14, 0.0007));
    m.use(BLUE);
    m.at([0.0270, 0.0020, 0.0080], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.0014, 18, 0.0005));
    for (let i = 0; i < 5; i++) m.at([0.0247, -0.0068, 0.0150 - i * 0.0064], null, () => m.box(0.0010, 0.0032, 0.0036, 0.0003));
  }));
  // Full auto: the same plate, a long lever, one unbroken bar.
  m.part('autoSear', [0, 0.0200, 0.0230], () => m.mirror(() => {
    m.use(GRAPHITE);
    m.at([0.0214, 0, 0], null, () => m.side(plate, 0.0060, { bevel: 0.0014, smooth: 45 }));
    m.use(STEEL_RAW);
    m.at([0.0252, 0.0020, 0.0100], [0, Math.PI / 2, 0], () => m.cyl(0.0060, 0.0030, 22, 0.0008));
    m.use(GUNMETAL);
    m.at([0.0266, 0.0026, -0.0020], [0.05, 0, 0], () => m.box(0.0028, 0.0050, 0.0250, 0.0011));
    m.use(BLUE);
    m.at([0.0247, -0.0068, 0.0020], null, () => m.box(0.0010, 0.0030, 0.0300, 0.0003));
  }));

  // Tungsten: a heavy collar on the muzzle and a plate round the breech window.
  m.part('tungstenMuzzle', [0, BORE, 0], () => {
    m.use(TUNGSTEN);
    m.lathe([[0.0112, -0.4220, 0], [0.0146, -0.4240], [0.0152, -0.4280], [0.0152, -0.4560], [0.0140, -0.4620], [0.0140, -0.4820], [0.0126, MUZZLE + 0.0010], [0.0104, MUZZLE + 0.0010, 0]], 30);
    m.use(F.copper);
    m.at([0, 0, -0.4420], null, () => m.cyl(0.0156, 0.0036, 30, 0.0008));
    m.use(BLACK);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      m.at([Math.cos(a) * 0.0138, Math.sin(a) * 0.0138, -0.4715], [0, 0, a], () => m.box(0.0012, 0.0026, 0.0150, 0.0003));
    }
  });
  m.part('tungstenBreech', [0, 0, 0], () => m.mirror(() => {
    const { z0, z1, y0, y1 } = BREECH;
    const x = flank(0.121, 0.042);
    m.use(TUNGSTEN);
    m.at([x + 0.0012, 0, 0], null, () => m.side(rect(z0 - 0.0076, y0 - 0.0066, z1 + 0.0066, y1 + 0.0028, 0.0040), 0.0064, { bevel: 0.0014, holes: [rect(z0 - 0.0002, y0 - 0.0002, z1 + 0.0002, y1 - 0.0004, 0.0020)] }));
    m.use(F.copper);
    m.at([x + 0.0043, y0 - 0.0034, 0.1210], null, () => m.box(0.0010, 0.0014, 0.0420, 0.0003));
  }));

  // The flared funnel round the magazine's mouth.
  m.part('magwell', [0, MAG_MOUTH_Y, MAG_Z], () => {
    m.use(BLUE);
    m.at([0, -0.0020, 0], null, () => m.top(rect(-0.0205, -0.0385, 0.0205, 0.0385, 0.007), 0.0110, { bevel: 0.0020, holes: [rect(-0.0140, -0.0322, 0.0140, 0.0322, 0.002)] }));
    m.use(GUNMETAL);
    m.at([0, -0.0108, 0], null, () => m.top(rect(-0.0246, -0.0425, 0.0246, 0.0425, 0.008), 0.0088, { bevel: 0.0026, holes: [rect(-0.0152, -0.0332, 0.0152, 0.0332, 0.003)] }));
    m.mirror(() => {
      hexX(m, 0.0205, -0.0015, 0.0230, 1, 0.0019);
      hexX(m, 0.0205, -0.0015, -0.0230, 1, 0.0019);
    });
  });
}

/** The rail pad the light (-1, left) or the laser (1, right) clamps to. Only there with its mod. */
export function sidePad(m: Mesher, name: string, side: 1 | -1): void {
  m.part(name, [0, 0, 0], () => {
    m.at([side * 0.0190, 0.0170, -0.3300], [0, 0, side * -Math.PI / 2], () => rail(m, -0.0230, 0.0230, 0.0150, GUNMETAL));
  });
}

export { AMBER, BLUE_DEEP, WHITE_DEEP, circle };
