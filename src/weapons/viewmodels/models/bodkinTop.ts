/**
 * What stands on the Bodkin's back: the tall blue rib with its two windows, the long scope, and the 20 mm launcher (`bodkinOicw`),
 * whose barrel runs through the rib so it adds a muzzle and a side magazine and no height. The launcher is ours from end to end.
 */
import type { Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect, slot } from '../kit/shapes';
import { knurl, rail, screwX } from '../kit/details';
import {
  AMBER, BARREL, BLACK, BLUE, BLUE_DEEP, GRAPHITE, GUNMETAL, OICW_BORE, OICW_MUZZLE, RIB_AXIS, RIB_DECK, STEEL_RAW, WHITE, WHITE_DEEP, rounded, steps,
} from './bodkinParts';
import { F } from '../kit/finishes';

/** The rib's windows: the launcher's charging handle runs in the rear one. */
const WINDOWS = [[-0.2640, -0.1990], [-0.1800, -0.0880]] as const;
const WALL = 0.0138;

export function rib(m: Mesher): void {
  const side = poly([
    [0.0900, 0.0630, 0.002], [0.0480, RIB_DECK, 0.010], [-0.2560, RIB_DECK, 0.016], [-0.3620, 0.0610, 0.002],
  ], 0.002, 5);
  m.use(BLUE);
  m.mirror(() => {
    m.at([WALL, 0, 0], null, () => m.side(side, 0.0040, { bevel: 0.0013, smooth: 45, holes: WINDOWS.map(([a, b]) => slot(a + 0.0058, OICW_BORE, b - 0.0058, OICW_BORE, 0.0058, 8)) }));
    // A groove along the foot, and the latch let into the solid back half.
    m.use(BLACK);
    m.at([WALL + 0.0020, 0.0699, -0.1300], null, () => m.box(0.0006, 0.0010, 0.3900, 0));
    m.at([WALL + 0.0018, 0, 0], null, () => m.side(slot(-0.0420, OICW_BORE + 0.0020, 0.0020, OICW_BORE + 0.0020, 0.0040, 7), 0.0010, { bevel: 0.0002 }));
    m.use(GUNMETAL);
    m.at([WALL + 0.0024, 0, 0], null, () => m.side(slot(-0.0290, OICW_BORE + 0.0020, -0.0110, OICW_BORE + 0.0020, 0.0032, 7), 0.0018, { bevel: 0.0006 }));
    m.use(BLUE);
  });
  // The deck over the channel, its end pieces, and a rail only under the optic.
  m.at([0, RIB_DECK - 0.0015, 0], null, () => m.top(poly([[-0.0150, -0.2480, 0.002], [-0.0070, -0.2320, 0.004], [0.0070, -0.2320, 0.004], [0.0150, -0.2480, 0.002], [0.0150, 0.0480, 0.004], [-0.0150, 0.0480, 0.004]], 0.002, 4), 0.0030, { bevel: 0.0011 }));
  m.side(poly([[0.0890, 0.0640], [0.0490, 0.0925], [0.0360, 0.0925], [0.0360, 0.0640]], 0.0010), 0.0250, { bevel: 0.0006 });
  m.use(BLACK);
  m.at([0, 0.0689, -0.1400], null, () => m.box(0.0236, 0.0012, 0.3600, 0));
  // The front of the empty channel, closed. The launcher's barrel takes its place.
  m.part('ribPlug', [0, 0, 0], () => {
    m.use(GRAPHITE);
    m.side(poly([[-0.3500, 0.0640], [-0.2580, 0.0905, 0.012], [-0.2300, 0.0905], [-0.2300, 0.0640]], 0.001, 5), 0.0236, { bevel: 0.0008 });
    m.use(BLACK);
    for (let i = 0; i < 4; i++) m.at([0, 0.0888 - i * 0.0046, -0.2700 - i * 0.0160], [0.282, 0, 0], () => m.box(0.0150, 0.0012, 0.0050, 0.0003));
  });
}

/** The rail the 4x optic clamps to, only there with it. */
export function opticRail(m: Mesher): void {
  m.part('ribRail', [0, RIB_DECK - 0.0012, 0], () => rail(m, 0.0100, -0.0900, 0.0196, GUNMETAL));
}

/** Clear radius of the eyepiece. */
const EYE_R = 0.0184;

/**
 * The scope: a long slim tube with a hood cut back at the bottom, low on two feet. Aimed, everything ahead of the eyepiece
 * (`scopeFront`) is hidden by the clip, as the ACOG's is, so the player looks through a thin ring and not down a pipe.
 */
export function scope(m: Mesher): void {
  m.part('ribOptic', [0, 0, 0], () => {
    m.at([0, RIB_AXIS, 0], null, () => {
      m.use(GRAPHITE);
      m.lathe([[EYE_R, 0.0590], [0.0198, 0.0600], [0.0207, 0.0590], [0.0207, 0.0500], [0.0200, 0.0480], [EYE_R, 0.0480], [EYE_R, 0.0590]], 44);
      m.use(F.rubber);
      for (let i = 0; i < 3; i++) m.at([0, 0, 0.0572 - i * 0.0026], null, () => m.lathe([[0.0205, 0.0008], [0.0212, 0.0005], [0.0212, -0.0005], [0.0205, -0.0008]], 44));
      m.sightGlass(() => m.at([0, 0, 0.0490], null, () => m.cyl(EYE_R, 0.0006, 36, 0)));
      m.glow('reticle', () => m.at([0, 0, -0.0200], null, () => {
        m.cyl(0.00062, 0.0002, 14, 0);
        m.mirror(() => m.at([0.0052, 0, 0], null, () => m.box(0.0040, 0.00034, 0.0002, 0)));
        m.at([0, -0.0052, 0], null, () => m.box(0.00034, 0.0040, 0.0002, 0));
      }));
    });
    m.part('scopeFront', [0, 0, 0], () => {
      tube(m);
      // One long saddle, waisted, faired into the tube at both ends.
      m.use(GRAPHITE);
      const foot = (z: number, w: number, lift: number): V3[] => rounded([[w, RIB_DECK - 0.0010, 0.001], [w * 0.92, RIB_DECK + 0.0035, 0.003], [w * 0.80, RIB_DECK + 0.0060 + lift, 0.003]]).map(([x, y]): V3 => [x, y, z]);
      m.loft([[-0.1080, 0.0050, -0.0050], [-0.0980, 0.0092, 0], [-0.0700, 0.0122, 0.0016], [-0.0300, 0.0128, 0.0020], [0.0060, 0.0122, 0.0016], [0.0260, 0.0100, 0], [0.0350, 0.0060, -0.0050]].map(([z, w, l]) => foot(z!, w!, l!)), { capStart: true, capEnd: true });
      m.mirror(() => { for (const z of [0.0020, -0.0640]) m.at([0.0122, RIB_DECK + 0.0024, z], [0, Math.PI / 2, 0], () => { m.use(STEEL_RAW); m.cyl(0.0021, 0.0020, 14, 0.0005); }); });
    });
  });
}

/** The tube: one straight run, its hood cut back underneath, a blue band behind the hood and a dial let into its flank. */
function tube(m: Mesher): void {
  const R = 0.0184;
  const ring = (z: number, r: number, cut = 0): V3[] => Array.from({ length: 40 }, (_, i): V3 => {
    const a = (i / 40) * Math.PI * 2;
    return [Math.cos(a) * r, RIB_AXIS + Math.sin(a) * r, z - cut * Math.sin(a)];
  });
  m.use(WHITE);
  m.loft([ring(-0.1540, R - 0.0009, 0.0070), ring(-0.1530, R, 0.0070), ring(-0.1250, R, 0.0030), ring(-0.1040, R), ring(0.0300, R), ring(0.0310, R - 0.0006)]);
  m.use(BLACK);
  m.loft([ring(-0.1538, R - 0.0008, 0.0070), ring(-0.1240, 0.0164)], { flip: true });
  m.at([0, RIB_AXIS, 0], null, () => {
    m.use(LENS);
    m.at([0, 0, -0.1245], null, () => m.cyl(0.0168, 0.0014, 32, 0));
    m.lathe([[0, -0.1282, 0], [0.0060, -0.1276, 0], [0.0120, -0.1262, 0], [0.0166, -0.1240, 0]], 32);
    m.use(BLUE);
    m.lathe([[R - 0.0004, -0.1010, 0], [R + 0.0007, -0.1016], [R + 0.0007, -0.1052], [R - 0.0004, -0.1058, 0]], 40);
    m.use(GRAPHITE);
    m.lathe([[0, 0.0482, 0], [0.0192, 0.0482, 0], [0.0196, 0.0476], [0.0196, 0.0420], [R + 0.0009, 0.0405], [R + 0.0009, 0.0200], [R - 0.0004, 0.0190, 0]], 40);
    // The eye glass as it looks from the hip: a shallow blue bowl with a bright rim. It goes with the tube when aimed.
    m.use(LENS);
    m.lathe([[0.0176, 0.0486, 0], [0.0130, 0.0504, 0], [0.0070, 0.0514, 0], [0, 0.0518, 0]].reverse() as [number, number, number?][], 36, { chamfer: 0 });
    m.use(BLUE);
    m.at([0, 0, 0.0486], null, () => m.lathe([[0.0172, 0.0006, 0], [0.0182, 0.0008], [0.0182, -0.0006, 0]].reverse() as [number, number, number?][], 36));
    m.use(BLUE);
    m.lathe([[0.0190, 0.0462, 0], [0.0204, 0.0458], [0.0204, 0.0434], [0.0190, 0.0430, 0]], 40);
    // A crease of shadow down each flank, and the dial in it.
    m.mirror(() => {
      m.use(BLACK);
      m.at([R - 0.0003, 0.0010, -0.0400], null, () => m.box(0.0012, 0.0020, 0.0980, 0.0003));
      m.at([R - 0.0004, 0.0010, -0.0330], [0, Math.PI / 2, 0], () => { m.use(GRAPHITE); m.cyl(0.0068, 0.0044, 26, 0.0010); m.use(BLUE); m.at([0, 0, 0.0020], null, () => m.cyl(0.0042, 0.0012, 22, 0.0005)); });
    });
    m.at([0, R - 0.0003, -0.0330], [-Math.PI / 2, 0, 0], () => { m.use(GRAPHITE); m.cyl(0.0068, 0.0044, 26, 0.0010); m.use(BLUE); m.at([0, 0, 0.0020], null, () => m.cyl(0.0042, 0.0012, 22, 0.0005)); });
  });
}
const LENS = { color: 0x0b2350, rough: 0.08, metal: 0.9, wear: 0 } as const;

/** Where the 20 mm magazine goes in, and how it leans: out to the left and a little down, where the left hand comes from. */
const MAG20: V3 = [-0.0290, 0.0705, -0.0180];
const LEAN20 = -1.224;
/** The way out of the housing, in the gun's frame. */
export const MAG20_OUT: V3 = [Math.sin(LEAN20), -Math.cos(LEAN20), 0];
export const NADES = 5;

export function launcher(m: Mesher): void {
  m.part('oicw', [0, 0, 0], () => {
    m.part('oicwBarrel', [0, OICW_BORE, 0], () => {
      m.use(BARREL);
      m.lathe([[0, 0.0300, 0], [0.0106, 0.0300], [0.0106, -0.3560], [0.0098, -0.3600], [0.0098, -0.4500], [0, -0.4500, 0]], 28);
      // Blue bands where the windows show it, so the recoil can be seen going by.
      m.use(BLUE_DEEP);
      for (const z of [-0.2700, -0.2520, -0.2340]) m.at([0, 0, z], null, () => m.cyl(0.0110, 0.0060, 28, 0.0008));
      m.use(WHITE);
      m.lathe([[0.0098, -0.3560, 0], [0.0128, -0.3580], [0.0134, -0.3620], [0.0134, -0.4080], [0.0118, -0.4160], [0.0098, -0.4170, 0]], 30);
      m.use(BLACK);
      m.mirror(() => m.at([0.0131, 0, 0], null, () => { for (let i = 0; i < 3; i++) m.at([0, 0, -0.3700 - i * 0.0130], null, () => m.side(poly([[0.0040, -0.0032], [0.0010, 0.0032], [-0.0060, 0.0032], [-0.0030, -0.0032]], 0.0012), 0.0010, { bevel: 0.0002 })); }));
      // The brake: a drum with three open ports a side.
      m.use(GUNMETAL);
      m.lathe([[0.0098, -0.4420, 0], [0.0126, -0.4440], [0.0134, -0.4480], [0.0134, -0.4940], [0.0122, OICW_MUZZLE], [0.0092, OICW_MUZZLE], [0.0086, OICW_MUZZLE + 0.0060], [0.0084, OICW_MUZZLE + 0.0300, 0]], 32);
      m.use(BLACK);
      m.at([0, 0, OICW_MUZZLE + 0.0290], null, () => m.cyl(0.0086, 0.0020, 22, 0));
      m.mirror(() => m.at([0.0126, 0, 0], null, () => { for (let i = 0; i < 3; i++) m.side(slot(-0.4580 - i * 0.0125, -0.0040, -0.4580 - i * 0.0125, 0.0040, 0.0030, 6), 0.0026, { bevel: 0.0002 }); }));
      m.use(BLUE);
      m.at([0, 0, -0.4450], null, () => m.cyl(0.0137, 0.0030, 32, 0.0008));
    });
    // The yoke that ties the two barrels together ahead of the shell.
    m.use(GRAPHITE);
    m.at([0, 0, -0.4270], null, () => m.front(rounded([[0.0090, 0.0280, 0.006], [0.0142, 0.0360, 0.006], [0.0142, 0.0490, 0.005], [0.0092, 0.0600, 0.005], [0.0128, 0.0700, 0.005], [0.0128, 0.0850, 0.006], [0.0080, 0.0915, 0.005]]), 0.0130, { bevel: 0.0018, smooth: 45 }));
    m.mirror(() => screwX(m, 0.0110, 0.0600, -0.4270, 1, 0.0026, STEEL_RAW));

    // The receiver: a white saddle over the rib's solid half, swelling on the left into the magazine's housing.
    m.use(WHITE);
    m.at([WALL + 0.0040, 0, 0], null, () => m.side(poly([[0.0500, 0.0700, 0.003], [0.0330, 0.0885, 0.006], [-0.0540, 0.0885, 0.004], [-0.0760, 0.0735, 0.003], [-0.0720, 0.0700, 0.002]], 0.003, 5), 0.0054, { bevel: 0.0020, smooth: 45 }));
    // Its ejection port, a shutter in a dark slot, and vents raked like the shell's.
    m.at([WALL + 0.0066, 0, 0], null, () => {
      m.use(BLACK);
      m.side(poly([[0.0260, 0.0742], [0.0190, 0.0842], [-0.0230, 0.0842], [-0.0160, 0.0742]], 0.0016), 0.0008, { bevel: 0.0002 });
      m.use(BLUE);
      m.side(poly([[0.0225, 0.0756], [0.0175, 0.0828], [-0.0040, 0.0828], [0.0010, 0.0756]], 0.0010), 0.0018, { bevel: 0.0006 });
      m.use(BLACK);
      for (let i = 0; i < 3; i++) m.side(poly([[-0.0300 - i * 0.0085, 0.0752], [-0.0360 - i * 0.0085, 0.0838], [-0.0395 - i * 0.0085, 0.0838], [-0.0335 - i * 0.0085, 0.0752]], 0.0008), 0.0008, { bevel: 0.0002 });
    });
    m.use(WHITE);
    m.at([MAG20[0], MAG20[1], MAG20[2]], [0, 0, LEAN20], () => {
      m.use(WHITE);
      m.at([0, 0.0050, 0], null, () => m.top(poly([[-0.0190, -0.0440, 0.007], [0.0168, -0.0440, 0.005], [0.0168, 0.0440, 0.005], [-0.0190, 0.0520, 0.009]], 0.004, 5), 0.0180, { bevel: 0.0028, smooth: 45 }));
      m.use(BLUE);
      m.at([0, -0.0046, 0], null, () => m.top(poly([[-0.0178, -0.0418, 0.005], [0.0160, -0.0418, 0.004], [0.0160, 0.0418, 0.004], [-0.0178, 0.0440, 0.006]], 0.003, 5), 0.0040, { bevel: 0.0012, holes: [poly([[-0.0146, -0.0360], [0.0146, -0.0360], [0.0146, 0.0360], [-0.0146, 0.0360]], 0.003)] }));
      m.use(BLACK);
      m.at([0, -0.0042, 0], null, () => m.box(0.0290, 0.0010, 0.0716, 0));
      // Armed: an amber thread along the housing's top edge.
      m.at([-0.0190, 0.0040, 0.0020], null, () => m.box(0.0010, 0.0030, 0.0560, 0.0003));
      m.glow('oicwStatus', () => m.at([-0.0195, 0.0040, 0.0020], null, () => m.box(0.0008, 0.0011, 0.0520, 0)));
    });

    // Right: the rangefinder, a slim white pod with two eyes looking down the barrel.
    m.at([0.0250, 0.0905, -0.1130], null, () => {
      m.use(WHITE);
      m.front(rounded([[0.0060, -0.0098, 0.003], [0.0080, -0.0070, 0.003], [0.0080, 0.0070, 0.003], [0.0050, 0.0100, 0.003]]), 0.0680, { bevel: 0.0022, smooth: 45 });
      m.use(GRAPHITE);
      m.at([-0.0085, -0.0040, 0.0040], null, () => m.box(0.0080, 0.0080, 0.0420, 0.0014));
      m.at([0, 0, -0.0346], null, () => m.front(rounded([[0.0056, -0.0092, 0.003], [0.0074, -0.0066, 0.003], [0.0074, 0.0066, 0.003], [0.0046, 0.0092, 0.003]]), 0.0040, { bevel: 0.0010, smooth: 45 }));
      m.use(LENS);
      m.at([0, 0.0038, -0.0368], null, () => m.cyl(0.0040, 0.0010, 20, 0.0003));
      m.at([0, -0.0050, -0.0368], null, () => m.cyl(0.0026, 0.0010, 16, 0.0003));
      m.glow('oicwStatus', () => m.at([0, -0.0050, -0.0375], null, () => m.cyl(0.0010, 0.0004, 10, 0)));
      m.use(BLUE);
      m.at([0.0081, 0, 0.0100], null, () => m.box(0.0010, 0.0030, 0.0360, 0.0004));
    });

    // The charging handle: a hook through the rib's rear window, running along it.
    m.part('oicwBolt', [-0.0160, OICW_BORE, -0.1660], () => {
      m.use(GUNMETAL);
      m.at([0.0010, 0, 0], null, () => m.box(0.0110, 0.0072, 0.0140, 0.0014));
      m.at([-0.0110, 0, 0.0030], null, () => m.top(poly([[0.0080, -0.0080, 0.002], [-0.0060, -0.0060, 0.004], [-0.0100, 0.0080, 0.003], [-0.0060, 0.0110, 0.002], [0.0080, 0.0060, 0.002]], 0.001, 5), 0.0094, { bevel: 0.0022, smooth: 45 }));
      m.use(AMBER);
      m.at([-0.0192, 0, 0.0040], [0, -0.28, 0], () => m.box(0.0012, 0.0040, 0.0100, 0.0004));
    });

    magazine20(m);
  });
}

/** Five 20 mm rounds in a short box, seen from above through its blue glass, each leaving as it is fired. */
function magazine20(m: Mesher): void {
  const lean = (fn: () => void): void => m.at([0, 0, 0], [0, 0, LEAN20], fn);
  m.part('oicwMag', MAG20, () => {
    lean(() => {
      const L = 0.0520;
      m.use(WHITE);
      // The outer shell: two ends, a floor, the far side. The near side is glass.
      m.at([0.0010, -L / 2 + 0.0070, 0], null, () => {
        m.at([0.0118, 0, 0], null, () => m.box(0.0040, L + 0.0060, 0.0680, 0.0012, 0.0016));
        m.at([-0.0010, 0, -0.0318], null, () => m.box(0.0256, L + 0.0060, 0.0046, 0.0014, 0.0020));
        // The back, which the player looks at, is a frame: the rounds' bases show in it.
        const H = (L + 0.0060) / 2;
        m.at([-0.0010, 0, 0.0318], null, () => m.front(rect(-0.0128, -H, 0.0128, H, 0.0024), 0.0046, { bevel: 0.0014, holes: [slot(-0.0010, -H + 0.0165, -0.0010, H - 0.0130, 0.0082, 8)] }));
      });
      m.use(BLUE);
      for (const s of [-1, 1]) m.at([-0.0132, -L / 2 + 0.0030, s * 0.0318], null, () => m.box(0.0020, L - 0.0060, 0.0052, 0.0006));
      // A shaped foot with a finger ridge: what the hand closes on.
      m.use(GRAPHITE);
      m.at([-0.0002, -L + 0.0060, 0], null, () => m.top(poly([[-0.0160, -0.0360, 0.006], [0.0160, -0.0360, 0.006], [0.0160, 0.0360, 0.006], [-0.0160, 0.0360, 0.006]], 0.004, 5), 0.0080, { bevel: 0.0024, smooth: 45 }));
      m.use(AMBER);
      m.at([-0.0002, -L + 0.0112, 0], null, () => m.top(poly([[-0.0151, -0.0351, 0.005], [0.0151, -0.0351, 0.005], [0.0151, 0.0351, 0.005], [-0.0151, 0.0351, 0.005]], 0.004, 4), 0.0018, { bevel: 0.0004 }));
      m.use(BLUE_DEEP);
      m.at([0.0088, -L / 2 + 0.0060, 0], null, () => m.box(0.0030, L - 0.0040, 0.0580, 0.0004));
      m.glass(() => m.at([-0.0134, -L / 2 + 0.0040, 0], null, () => m.box(0.0010, L - 0.0080, 0.0590, 0.0003)));
    });
    for (let i = 0; i < NADES; i++) m.part(`nade${i}`, [0, 0, 0], () => lean(() => {
      m.at([i % 2 ? 0.0010 : -0.0050, -0.0040 - (NADES - 1 - i) * 0.0082, 0.0082], null, () => {
        m.use(WHITE_DEEP);
        m.lathe([[0.0040, 0.0206, 0], [0.0064, 0.0210], [0.0064, -0.0120], [0.0058, -0.0130, 0]], 16);
        m.use(AMBER);
        m.at([0, 0, 0.0200], null, () => m.cyl(0.0040, 0.0014, 14, 0.0004));
        m.use(AMBER);
        m.lathe([[0.0060, -0.0126, 0], [0.0066, -0.0130], [0.0066, -0.0156], [0.0060, -0.0160, 0]], 16);
        m.use(BLUE);
        m.lathe([[0.0060, -0.0156, 0], [0.0054, -0.0220], [0.0034, -0.0300], [0, -0.0330, 0]], 16, { chamfer: 0 });
      });
    }));
  });
}

export { circle, steps };
