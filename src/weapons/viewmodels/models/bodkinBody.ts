/** The Bodkin's body: the shell with its receiver plates and feed window, the swept guard and grip, the barrel, and the parts of its action mods. */
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { poly, rect } from '../kit/shapes';
import { hexX, knurl, rail, screwX } from '../kit/details';
import {
  BARREL, BLACK, BORE, BREECH, CASE, FEED, GRIPPY, GUNMETAL, MAG_MOUTH_Y, MAG_Z, MUZZLE, OXIDE, OXIDE_DEEP, POLYMER, RISER, SHELL_BACK, SHELL_COAT,
  SHELL_DARK, SHELL_FRONT, SILL, STEEL_RAW, TUNGSTEN, along, belly, crown, flank, inlay, notchedRing, rounded, shellEdge, shellRing, steps, sweep,
} from './bodkinParts';

/** A pin head let into both flanks, or one. */
function pin(m: Mesher, y: number, z: number, r = 0.0034, finish: Finish = STEEL_RAW): void {
  m.at([flank(z, y) + 0.0004, y, z], [0, Math.PI / 2, 0], () => {
    m.use(BLACK);
    m.cyl(r + 0.0011, 0.0010, 20, 0);
    m.use(finish);
    m.at([0, 0, 0.0004], null, () => m.cyl(r, 0.0014, 18, 0.0005));
  });
}

/** A row of slots with real depth: a raised frame built in pieces round a dark floor. Side view, on the right flank. */
function slots(m: Mesher, z0: number, z1: number, y0: number, y1: number, count: number, rake: number, proud = 0.0021): void {
  const bar = 0.0042, lip = 0.0024;
  m.use(BLACK);
  inlay(m, [z0, y0], [z0 + rake, y1], [z1, y0], [z1 + rake, y1], 0.0002);
  m.use(SHELL_DARK);
  const at = (z: number, y: number): readonly [number, number] => [z + rake * (y - y0) / (y1 - y0), y];
  inlay(m, at(z0 - bar, y0 - lip), at(z0 - bar, y0), at(z1 + bar, y0 - lip), at(z1 + bar, y0), proud);
  inlay(m, at(z0 - bar, y1), at(z0 - bar, y1 + lip), at(z1 + bar, y1), at(z1 + bar, y1 + lip), proud);
  const open = (z1 - z0 - (count - 1) * bar) / count;
  for (let i = 0; i <= count; i++) {
    const z = z0 - bar + i * (open + bar);
    inlay(m, at(z, y0 - 0.0002), at(z, y1 + 0.0002), at(z + bar, y0 - 0.0002), at(z + bar, y1 + 0.0002), proud);
  }
}

export function shell(m: Mesher): void {
  m.use(SHELL_COAT);
  const shut = (z: number): V3[] => notchedRing(z, false);
  // One skin from nose to butt, the feed window cut into it on the left.
  m.loft([
    ...[...steps(SHELL_FRONT, -0.260, 16), ...steps(-0.235, 0.100, 11), ...steps(0.112, FEED.z0, 6)].map(shut),
    ...steps(FEED.z0 + 0.0002, FEED.z1 - 0.0002, 4).map(z => notchedRing(z, true)),
    ...[FEED.z1, ...steps(0.236, SHELL_BACK, 6)].map(shut),
  ], { capStart: true, capEnd: true, edge: i => (i < 20 ? shellEdge(i) : 0.5 * Number(i < 27 && i % 4 < 2)) });
  feedWindow(m);

  m.mirror(() => {
    // The fore-end: raked vents over four moulded ribs.
    slots(m, -0.3620, -0.2280, 0.0462, 0.0548, 4, 0.0060);
    m.use(SHELL_DARK);
    for (let i = 0; i < 4; i++) {
      const y = 0.0372 - i * 0.0064;
      inlay(m, [-0.3560 + i * 0.0100, y - 0.0019], [-0.3585 + i * 0.0100, y + 0.0019], [-0.2260, y - 0.0019], [-0.2235, y + 0.0019], 0.0017);
    }
    // The receiver: a black oxide plate let into the shell, its ends cut on the slant, a second one stepped over its rear half.
    m.use(OXIDE);
    inlay(m, [-0.0960, 0.0216], [-0.0850, 0.0560], [0.0890, 0.0216], [0.0890, 0.0560], 0.0014);
    inlay(m, [-0.0100, 0.0250], [-0.0010, 0.0535], [0.0840, 0.0250], [0.0840, 0.0535], 0.0027);
    m.use(OXIDE_DEEP);
    inlay(m, [-0.0790, 0.0270], [-0.0776, 0.0318], [-0.0180, 0.0270], [-0.0166, 0.0318], 0.0024);
    m.use(BLACK);
    inlay(m, [0.0070, 0.0385], [0.0070, 0.0400], [0.0760, 0.0385], [0.0760, 0.0400], 0.0029);
    // The seam the stock parts on.
    inlay(m, [0.0932, -0.0090], [0.0932, -0.0078], [0.1560, -0.0090], [0.1560, -0.0078], 0.0003);
    inlay(m, [0.0894, -0.0090], [0.0894, 0.0200], [0.0906, -0.0090], [0.0906, 0.0200], 0.0003);
    pin(m, 0.0296, -0.0880, 0.0024);
    pin(m, 0.0100, -0.1240);
    pin(m, 0.0060, 0.0800);
    pin(m, 0.0090, -0.2080, 0.0024, GUNMETAL);
    // The butt: a stippled panel in a raised frame.
    m.use(SHELL_DARK);
    inlay(m, [0.2370, -0.0350], [0.2400, 0.0180], [0.2830, -0.0420], [0.2900, 0.0220], 0.0013);
    m.use(GRIPPY);
    inlay(m, [0.2410, -0.0310], [0.2436, 0.0140], [0.2800, -0.0375], [0.2862, 0.0178], 0.0019);
    // The magazine's well: a steel plate over the shell where a magazine gets knocked home, bolted at each end.
    m.use(OXIDE);
    inlay(m, [0.1610, -0.0350], [0.1575, -0.0090], [0.2280, -0.0350], [0.2320, -0.0090], 0.0016);
    breechWindow(m);
  });
  for (const s of [1, -1] as const) for (const z of [0.1660, 0.2240]) screwX(m, s * (flank(z, -0.0150) + 0.0014), -0.0150, z, s, 0.0021);
  screwX(m, flank(-0.050, 0.047) + 0.0014, 0.0470, -0.0720, 1, 0.0025);
  screwX(m, -flank(-0.050, 0.047) - 0.0014, 0.0470, -0.0720, -1, 0.0025);
  for (const s of [1, -1] as const) {
    screwX(m, s * (flank(0.075, 0.048) + 0.0026), 0.0480, 0.0780, s, 0.0022);
    screwX(m, s * (flank(0.075, 0.030) + 0.0026), 0.0300, 0.0780, s, 0.0022);
    screwX(m, s * (flank(0.152, 0.010) + 0.0002), 0.0080, 0.1530, s, 0.0026);
  }
  // Round in the chamber: a pip over the breech window. Left side: the player's.
  m.reflected(() => {
    m.use(BLACK);
    inlay(m, [0.1270, 0.0562], [0.1270, 0.0596], [0.1430, 0.0562], [0.1430, 0.0596], 0.0006);
    m.glow('status', () => inlay(m, [0.1290, 0.0573], [0.1290, 0.0585], [0.1410, 0.0573], [0.1410, 0.0585], 0.0009));
  });
  // Right: a plain cover plate where the left has its window.
  m.use(OXIDE);
  inlay(m, [0.1680, 0.0060], [0.1700, 0.0440], [0.2220, 0.0060], [0.2200, 0.0440], 0.0014);
  for (const z of [0.1720, 0.2170]) screwX(m, flank(z, 0.0250) + 0.0012, 0.0250, z, 1, 0.0022);

  // The cheek: a rubber saddle over the comb, and the butt pad.
  const comb = (z: number, grow: number): V3[] => {
    const w = flank(z, crown(z) - 0.0120) + grow, top = crown(z);
    return rounded([[w * 0.98, top - 0.0130, 0.0006], [w * 0.955, top - 0.0088 + grow, 0.005], [w * 0.5, top + grow, 0.004]]).map(([x, y]): V3 => [x, y, z]);
  };
  m.use(POLYMER);
  m.loft([[0.1500, -0.0006], [0.1520, 0.0018], ...steps(0.170, 0.272, 6).map(z => [z, 0.0021]), [0.2860, 0.0018], [0.2880, -0.0006]].map(([z, g]) => comb(z!, g!)), { capStart: true, capEnd: true });
  m.use(BLACK);
  for (let i = 0; i < 9; i++) {
    const z = 0.1640 + i * 0.0135;
    m.at([0, crown(z) + 0.0020, z], [Math.atan2(crown(z) - crown(z + 0.004), 0.004), 0, 0], () => m.box(0.0190, 0.0008, 0.0020, 0.0002));
  }
  m.use(OXIDE);
  m.loft([[SHELL_BACK - 0.0020, 0.0008], [SHELL_BACK + 0.0020, 0.0008]].map(([z, g]) => shellRing(SHELL_BACK, g!, z!)), { capStart: true, capEnd: true });
  m.use(F.rubber);
  m.loft([[0.0018, 0.0002], [0.0032, 0.0012], [0.0140, 0.0012], [0.0170, -0.0010], [0.0182, -0.0050]].map(([z, g]) => shellRing(SHELL_BACK, g!, SHELL_BACK + z!)), { capStart: true, capEnd: true });
  m.use(BLACK);
  for (let i = 0; i < 11; i++) m.at([0, 0.0400 - i * 0.0080, SHELL_BACK + 0.0181 + (0.0400 - i * 0.0080 - 0.0540) * 0.16], [-0.16, 0, 0], () => m.box(0.0230, 0.0018, 0.0010, 0.0002));
  // The sling's loop under the toe.
  m.use(GUNMETAL);
  m.at([0, belly(0.268) - 0.0010, 0.2680], null, () => {
    m.box(0.0120, 0.0050, 0.0160, 0.0012);
    m.tube([[-0.0085, -0.0010, 0], [-0.0085, -0.0100, 0.0020], [-0.0050, -0.0130, 0.0026], [0.0050, -0.0130, 0.0026], [0.0085, -0.0100, 0.0020], [0.0085, -0.0010, 0]], 0.0014, { seg: 8, caps: true });
  });

  // Under the fore-end: the stippled cradle the support hand lies in.
  m.use(GRIPPY);
  m.loft([[-0.3080, -0.0010], [-0.3060, 0.0010], ...steps(-0.290, -0.180, 7).map(z => [z, 0.0014]), [-0.1640, 0.0010], [-0.1620, -0.0010]].map(([z, g]) => {
    const w = flank(z!, belly(z!) + 0.0120) + g!, low = belly(z!) - g!;
    return rounded([[w * 0.54, low, 0.004], [w * 0.93, low + 0.0095, 0.005], [w, low + 0.0135, 0.0006]]).map(([x, y]): V3 => [x, y, z!]);
  }), { capStart: true, capEnd: true });

  // The bottom chute the empties drop from, ahead of the magazine, and the magazine's mouth.
  m.use(GUNMETAL);
  m.at([0, -0.0138, 0.0900], null, () => m.top(rect(-0.0112, -0.0230, 0.0112, 0.0230, 0.0040), 0.0024, { bevel: 0.0008, holes: [rect(-0.0082, -0.0195, 0.0082, 0.0195, 0.0026)] }));
  m.use(BLACK);
  m.at([0, -0.0136, 0.0900], null, () => m.box(0.0168, 0.0010, 0.0396, 0));
  m.use(OXIDE);
  m.at([0, MAG_MOUTH_Y - 0.0010, MAG_Z], null, () => m.top(rect(-0.0172, -0.0356, 0.0172, 0.0356, 0.0036), 0.0062, { bevel: 0.0013, holes: [rect(-0.0134, -0.0312, 0.0134, 0.0312, 0.002)] }));
  // The catch behind it.
  m.use(GUNMETAL);
  m.at([0, -0.0500, 0.2355], [-0.28, 0, 0], () => m.box(0.0200, 0.0160, 0.0052, 0.0016));

  // Small dull marks.
  m.at([-flank(0.055, 0.031) - 0.0030, 0.0310, 0.0450], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.044, 0.0050, 0x7d8388));
  m.at([-flank(0.050, 0.008) - 0.0006, 0.0060, 0.0500], [0, -Math.PI / 2, 0], () => m.decal('op2', 0.026, 0.0064, 0x23261f));
}

/** The cut-out over the magazine, on the player's side: a steel frame round it, dark behind. */
function feedWindow(m: Mesher): void {
  const { z0, z1, y0, y1 } = FEED;
  const zm = (z0 + z1) / 2, ym = (y0 + y1) / 2;
  m.use(BLACK);
  m.at([0.0126, ym, zm], null, () => m.box(0.0006, y1 - y0, z1 - z0, 0));
  m.use(OXIDE);
  const x = -flank(zm, 0.030);
  m.at([x - 0.0004, 0, 0], null, () => m.side(rect(z0 - 0.0052, y0 - 0.0052, z1 + 0.0052, y1 + 0.0036, 0.0050), 0.0046, { bevel: 0.0012, holes: [rect(z0 + 0.0008, y0 + 0.0008, z1 - 0.0008, y1 - 0.0006, 0.0030)] }));
  for (const [y, z] of [[y0 - 0.0022, z0 - 0.0022], [y0 - 0.0022, z1 + 0.0022]] as const) screwX(m, x - 0.0026, y, z, -1, 0.0016);
}

/** The window the darts climb past: a steel frame standing off the shell, dark inside, with a deep sill. The darts ride between the two. */
function breechWindow(m: Mesher): void {
  const { z0, z1, y0, y1 } = BREECH;
  m.use(BLACK);
  inlay(m, [z0, y0 - 0.0040], [z0, y1], [z1, y0 - 0.0040], [z1, y1], 0.0002);
  m.use(OXIDE);
  const x = flank((z0 + z1) / 2, 0.0400);
  const cut = 0.0055;
  m.at([x + 0.0004, 0, 0], null, () => m.side(poly([
    [z0 - 0.0026, y0 - SILL], [z1 + 0.0026 - cut, y0 - SILL], [z1 + 0.0026, y0 - SILL + cut], [z1 + 0.0026, y1 + 0.0026], [z0 - 0.0026 + cut, y1 + 0.0026], [z0 - 0.0026, y1 + 0.0026 - cut],
  ], 0.0016), 0.0044, { bevel: 0.0010, holes: [poly([
    [z0, y0], [z1 - 0.0030, y0], [z1, y0 + 0.0030], [z1, y1], [z0 + cut, y1], [z0, y1 - cut],
  ], 0.0012)] }));
  // The sill's own edge, and the rail each dart's nose slides up.
  m.use(STEEL_RAW);
  m.at([x + 0.0018, y0 - 0.0012, (z0 + z1) / 2 - 0.0010], null, () => m.box(0.0026, 0.0016, z1 - z0 - 0.0060, 0.0005));
  m.at([x + 0.0004, (y0 + y1) / 2, z0 + 0.0052], null, () => m.box(0.0030, y1 - y0 - 0.0050, 0.0016, 0.0004));
}

/** The darts on their way up to the barrel, seen in both windows, each a part of its own so the last few can run out. */
export function chamber(m: Mesher): void {
  m.part('chamber', [0, RISER.top, (BREECH.z0 + BREECH.z1) / 2], () => {
    for (let i = 0; i < RISER.darts; i++) m.part(`riser${i}`, [0, -i * RISER.step, 0], () => m.mirror(() => m.at([flank(0.121, 0.040) - 0.0026, 0, 0.0030], null, () => {
      m.use(CASE);
      m.lathe([[0, 0.0170, 0], [0.0044, 0.0170], [0.0044, -0.0090, 0], [0.0032, -0.0118, 0], [0.0014, -0.0118, 0]], 14, { chamfer: 0.0004 });
      m.use(BLACK);
      m.lathe([[0.0045, 0.0132, 0], [0.0045, 0.0110, 0]], 14, { chamfer: 0 });
      m.use(STEEL_RAW);
      m.lathe([[0.0014, -0.0116, 0], [0.0013, -0.0160, 0], [0, -0.0190, 0]], 8, { chamfer: 0 });
    })));
  });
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
  m.use(SHELL_DARK);
  m.loft(steps(0, 1, 24).map(t => gripRing(t)), { capStart: true, capEnd: true });
  m.use(SHELL_COAT);
  // The guard: out of the fore-end's belly, one long sweep down to the foot of the grip.
  sweep(m, [
    [-0.2150, 0.0060, 0.0170, 0.0060], [-0.1750, -0.0010, 0.0172, 0.0066], [-0.1400, -0.0120, 0.0150, 0.0068], [-0.1130, -0.0310, 0.0112, 0.0056],
    [-0.0900, -0.0570, 0.0092, 0.0048], [-0.0670, -0.0840, 0.0088, 0.0046], [-0.0430, -0.1070, 0.0094, 0.0050], [-0.0160, -0.1190, 0.0120, 0.0056],
    [0.0140, -0.1210, 0.0146, 0.0060], [0.0400, -0.1180, 0.0150, 0.0056],
  ], 40);
  // A steel strap let into the outside of the sweep, where a guard gets knocked.
  m.use(OXIDE);
  sweep(m, [[-0.1190, -0.0318, 0.0056, 0.0012], [-0.0948, -0.0606, 0.0058, 0.0014], [-0.0712, -0.0872, 0.0058, 0.0014], [-0.0470, -0.1108, 0.0056, 0.0012]], 14, 14);
  // The grip's stippled wrap, back and sides, a plain spine left in front.
  m.use(GRIPPY);
  m.loft(steps(0.24, 0.90, 14).map((t, i, all) => gripRing(t, i === 0 || i === all.length - 1 ? -0.0004 : 0.0009, -0.72, 1)), { capStart: true, capEnd: true });
  m.use(POLYMER);
  m.at([0, -0.1222, 0.0330], [0.09, 0, 0], () => m.box(0.0270, 0.0060, 0.0420, 0.0020, 0.0030));

  m.part('selector', [0, 0.0130, 0.0190], () => m.mirror(() => m.at([flank(0.019, 0.013) + 0.0004, 0, 0], [0, Math.PI / 2, 0], () => {
    m.use(GUNMETAL);
    m.cyl(0.0068, 0.0024, 26, 0.0007);
    m.use(STEEL_RAW);
    m.at([0.0016, 0, 0.0016], null, () => m.box(0.0136, 0.0036, 0.0030, 0.0008));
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
    m.use(OXIDE);
    inlay(m, [-0.2060, 0.0438], [-0.2060, 0.0542], [-0.1040, 0.0438], [-0.1040, 0.0542], 0.0008);
    m.use(BLACK);
    inlay(m, [-0.2030, 0.0462], [-0.2030, 0.0518], [-0.1070, 0.0462], [-0.1070, 0.0518], 0.0011);
  });
  m.part('charge', [-0.0210, 0.0490, -0.1900], () => {
    m.use(GUNMETAL);
    m.at([-0.0030, 0, 0], null, () => m.box(0.0070, 0.0044, 0.0120, 0.0010));
    // A swept paddle, not a knob: it lies back along the gun.
    m.at([-0.0098, 0, 0.0020], null, () => m.top(poly([[0.0040, -0.0080, 0.002], [-0.0046, -0.0050, 0.004], [-0.0066, 0.0080, 0.003], [-0.0030, 0.0120, 0.002], [0.0040, 0.0060, 0.002]], 0.001, 5), 0.0098, { bevel: 0.0022, smooth: 45 }));
    m.use(STEEL_RAW);
    for (let i = 0; i < 3; i++) m.at([-0.0146, 0, 0.0008 + i * 0.0034], [0, -0.16, 0], () => m.box(0.0014, 0.0076, 0.0012, 0.0003));
  });
}

/** The barrel out of the nose: a steel collar, a plain slim barrel, a flash hider with raked slots. */
export function barrel(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(OXIDE);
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
  // Five to a burst: a black cam plate each side, a ratchet drum, five steel pips.
  m.part('burstCam', [0, 0.0200, 0.0230], () => m.mirror(() => {
    m.use(POLYMER);
    m.at([0.0214, 0, 0], null, () => m.side(plate, 0.0060, { bevel: 0.0014, smooth: 45 }));
    m.at([0.0250, 0.0020, 0.0080], [0, Math.PI / 2, 0], () => knurl(m, 0.0072, 0.0034, STEEL_RAW, 14, 0.0007));
    m.use(OXIDE);
    m.at([0.0270, 0.0020, 0.0080], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.0014, 18, 0.0005));
    for (let i = 0; i < 5; i++) m.at([0.0247, -0.0068, 0.0150 - i * 0.0064], null, () => m.box(0.0010, 0.0032, 0.0036, 0.0003));
  }));
  // Full auto: the same plate, a long lever, one unbroken bar.
  m.part('autoSear', [0, 0.0200, 0.0230], () => m.mirror(() => {
    m.use(POLYMER);
    m.at([0.0214, 0, 0], null, () => m.side(plate, 0.0060, { bevel: 0.0014, smooth: 45 }));
    m.use(STEEL_RAW);
    m.at([0.0252, 0.0020, 0.0100], [0, Math.PI / 2, 0], () => m.cyl(0.0060, 0.0030, 22, 0.0008));
    m.use(GUNMETAL);
    m.at([0.0266, 0.0026, -0.0020], [0.05, 0, 0], () => m.box(0.0028, 0.0050, 0.0250, 0.0011));
    m.use(STEEL_RAW);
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
    m.use(OXIDE);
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

