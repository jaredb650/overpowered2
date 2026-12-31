/**
 * What stands on the Bodkin's back: the tall black rib with its two windows, the long scope, and the 20 mm launcher (`bodkinOicw`),
 * whose barrel runs through the rib so it adds a muzzle and a side magazine and no height. The launcher is ours from end to end.
 */
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { poly, rect, slot } from '../kit/shapes';
import { hexX, knurl, rail, screwX } from '../kit/details';
import {
  BARREL, BLACK, BRASS, GUNMETAL, OICW_BORE, OICW_MUZZLE, OXIDE, OXIDE_DEEP, POLYMER, RIB_AXIS, RIB_DECK, RUST, SHELL_DARK, STEEL_RAW, rounded,
} from './bodkinParts';
import { F } from '../kit/finishes';

/** The rib's windows: the launcher's charging handle runs in the rear one. */
const WINDOWS = [[-0.2780, -0.2110], [-0.1920, -0.1080]] as const;
const WALL = 0.0160;

export function rib(m: Mesher): void {
  const side = poly([
    [0.0900, 0.0630, 0.002], [0.0480, RIB_DECK, 0.004], [-0.2600, RIB_DECK, 0.006], [-0.3620, 0.0610, 0.002],
  ], 0.002, 5);
  m.mirror(() => {
    m.use(OXIDE);
    m.at([WALL, 0, 0], null, () => m.side(side, 0.0040, { bevel: 0.0012, smooth: 45, holes: WINDOWS.map(([a, b]) => slot(a + 0.0068, OICW_BORE, b - 0.0068, OICW_BORE, 0.0068, 8)) }));
    // Milled away between a foot flange and the top edge, over the solid back half.
    m.use(OXIDE_DEEP);
    m.at([WALL + 0.0021, 0, 0], null, () => m.side(poly([[0.0620, 0.0745, 0.002], [0.0400, 0.0890, 0.002], [-0.0940, 0.0890, 0.002], [-0.0940, 0.0745, 0.002]], 0.002), 0.0004, { bevel: 0.0001 }));
    m.use(OXIDE);
    m.at([WALL + 0.0020, 0.0688, -0.1250], null, () => m.box(0.0030, 0.0040, 0.3760, 0.0008));
    m.at([WALL + 0.0024, 0, 0], null, () => m.side(poly([[0.0300, 0.0775, 0.001], [0.0230, 0.0860, 0.001], [-0.0120, 0.0860, 0.001], [-0.0120, 0.0775, 0.001]], 0.001), 0.0020, { bevel: 0.0006 }));
    for (const z of [0.0560, -0.0320, -0.1000, -0.2015, -0.2880]) hexX(m, WALL + 0.0034, 0.0690, z, 1, 0.0023);
  });
  // The deck over the channel, its end piece, and cross grooves to clamp to.
  m.use(OXIDE);
  m.at([0, RIB_DECK - 0.0016, 0], null, () => m.top(poly([[-0.0172, -0.2540, 0.002], [-0.0070, -0.2400, 0.003], [0.0070, -0.2400, 0.003], [0.0172, -0.2540, 0.002], [0.0172, 0.0480, 0.003], [-0.0172, 0.0480, 0.003]], 0.002, 4), 0.0032, { bevel: 0.0010 }));
  m.side(poly([[0.0890, 0.0640], [0.0490, 0.0950], [0.0360, 0.0950], [0.0360, 0.0640]], 0.0010), 0.0290, { bevel: 0.0006 });
  m.use(BLACK);
  for (let i = 0; i < 11; i++) m.at([0, RIB_DECK - 0.0002, -0.2260 + i * 0.0100], null, () => m.box(0.0250, 0.0008, 0.0040, 0.0001));
  m.at([0, 0.0683, -0.1400], null, () => m.box(0.0270, 0.0012, 0.3600, 0));
  // The front of the empty channel, closed. The launcher's barrel takes its place.
  m.part('ribPlug', [0, 0, 0], () => {
    m.use(POLYMER);
    m.side(poly([[-0.3500, 0.0640], [-0.2620, 0.0930, 0.006], [-0.2340, 0.0930], [-0.2340, 0.0640]], 0.001, 5), 0.0280, { bevel: 0.0008 });
    m.use(BLACK);
    for (let i = 0; i < 4; i++) m.at([0, 0.0906 - i * 0.0052, -0.2720 - i * 0.0160], [0.318, 0, 0], () => m.box(0.0180, 0.0012, 0.0050, 0.0003));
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
      m.use(OXIDE);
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
      // Two split rings on a low base, a cross bolt through each.
      m.use(OXIDE);
      m.at([0, RIB_DECK + 0.0008, -0.0310], null, () => m.box(0.0230, 0.0030, 0.0960, 0.0009, 0.0020));
      for (const z of [0.0000, -0.0660]) {
        m.at([0, RIB_AXIS, z], null, () => m.lathe([[0.0182, 0.0066, 0], [0.0206, 0.0066], [0.0206, -0.0066], [0.0182, -0.0066, 0]], 32, { chamfer: 0.0007 }));
        m.use(OXIDE);
        m.at([0, RIB_DECK + 0.0034, z], null, () => m.box(0.0190, 0.0068, 0.0128, 0.0010));
        m.mirror(() => m.at([0.0204, RIB_AXIS, z], null, () => m.box(0.0050, 0.0068, 0.0126, 0.0009)));
        m.mirror(() => { for (const dz of [-0.0034, 0.0034]) m.at([0.0212, RIB_AXIS + 0.0034, z + dz], [-Math.PI / 2, 0, 0], () => { m.use(STEEL_RAW); m.cyl(0.0014, 0.0012, 10, 0.0003); }); });
        hexX(m, 0.0095, RIB_DECK + 0.0036, z, 1, 0.0028);
        hexX(m, -0.0095, RIB_DECK + 0.0036, z, -1, 0.0028);
        m.use(OXIDE);
      }
    });
  });
}

/** The tube: black, dull, its hood cut back underneath, a wider bell in front, capped turrets on top and to the right. */
function tube(m: Mesher): void {
  const R = 0.0184;
  const ring = (z: number, r: number, cut = 0): V3[] => Array.from({ length: 32 }, (_, i): V3 => {
    const a = (i / 32) * Math.PI * 2;
    return [Math.cos(a) * r, RIB_AXIS + Math.sin(a) * r, z - cut * Math.sin(a)];
  });
  m.use(OXIDE);
  m.loft([ring(-0.1560, R + 0.0006, 0.0060), ring(-0.1550, R + 0.0014, 0.0060), ring(-0.1250, R + 0.0014, 0.0020), ring(-0.1070, R + 0.0014), ring(-0.1000, R - 0.0004), ring(0.0300, R - 0.0004), ring(0.0310, R - 0.0008)], { edge: (_, j) => (j <= 1 || j === 3 ? 1 : 0) });
  m.use(BLACK);
  m.loft([ring(-0.1558, R + 0.0007, 0.0060), ring(-0.1240, 0.0170)], { flip: true });
  m.at([0, RIB_AXIS, 0], null, () => {
    m.use(LENS);
    m.at([0, 0, -0.1245], null, () => m.cyl(0.0174, 0.0014, 32, 0));
    m.lathe([[0, -0.1282, 0], [0.0060, -0.1276, 0], [0.0120, -0.1262, 0], [0.0172, -0.1240, 0]], 32);
    m.use(OXIDE_DEEP);
    for (let i = 0; i < 3; i++) m.at([0, 0, -0.1120 - i * 0.0040], null, () => m.cyl(R + 0.0020, 0.0018, 32, 0.0005));
    m.use(OXIDE);
    m.lathe([[0, 0.0482, 0], [0.0192, 0.0482, 0], [0.0196, 0.0476], [0.0196, 0.0420], [R + 0.0009, 0.0405], [R + 0.0009, 0.0200], [R - 0.0004, 0.0190, 0]], 32);
    m.at([0, 0, 0.0300], null, () => knurl(m, 0.0206, 0.0110, OXIDE_DEEP, 26, 0.0010));
    // The eye glass as it looks from the hip: a shallow dark bowl. It goes with the tube when aimed.
    m.use(LENS);
    m.lathe([[0.0176, 0.0486, 0], [0.0130, 0.0504, 0], [0.0070, 0.0514, 0], [0, 0.0518, 0]].reverse() as [number, number, number?][], 36, { chamfer: 0 });
    m.use(OXIDE_DEEP);
    m.at([0, 0, 0.0486], null, () => m.lathe([[0.0172, 0.0006, 0], [0.0182, 0.0008], [0.0182, -0.0006, 0]].reverse() as [number, number, number?][], 36));
    // The turrets' block and their caps: elevation on top, windage on the right, the lamp's switch on the left.
    m.use(OXIDE);
    m.at([0, 0, -0.0330], null, () => m.front(poly([[-0.0190, -0.0100], [0.0200, -0.0100], [0.0200, 0.0100], [0.0100, 0.0200], [-0.0100, 0.0200], [-0.0190, 0.0100]], 0.0030), 0.0230, { bevel: 0.0014, smooth: 45 }));
    const cap = (h: number): void => {
      m.use(OXIDE);
      m.at([0, 0, h / 2], null, () => m.cyl(0.0074, h, 20, 0.0010));
      m.at([0, 0, h * 0.62], null, () => knurl(m, 0.0080, h * 0.55, OXIDE_DEEP, 16, 0.0009));
      m.use(STEEL_RAW);
      m.at([0, 0, h + 0.0001], null, () => m.box(0.0088, 0.0011, 0.0005, 0));
    };
    m.at([0, 0.0196, -0.0330], [-Math.PI / 2, 0, 0], () => cap(0.0082));
    m.at([0.0196, 0, -0.0330], [0, Math.PI / 2, 0], () => cap(0.0074));
    m.at([-0.0186, 0, -0.0330], [0, -Math.PI / 2, 0], () => cap(0.0050));
  });
}
const LENS = { color: 0x101a22, rough: 0.10, metal: 0.9, wear: 0 } as const;

/** Where the 20 mm magazine goes in, and its lean: it hangs down the gun's left flank, the player's side, its foot a little out. */
const MAG20: V3 = [-0.0345, 0.0705, -0.0500];
const LEAN20 = -0.21;
/** The way out of the housing, in the gun's frame. */
export const MAG20_OUT: V3 = [Math.sin(LEAN20), -Math.cos(LEAN20), 0];
export const NADES = 5;
/** A real 20 mm round is 85 mm long and as thick as a thumb: these are drawn at that size and a touch over (owner, 2026-12-30). */
const NADE_R = 0.0108;
export const NADE_PITCH = 0.0226;
/** The top round's middle under the magazine's mouth. */
const NADE_TOP = -0.0130;
const MAG20_LEN = 0.1265;

export function launcher(m: Mesher): void {
  m.part('oicw', [0, 0, 0], () => {
    m.part('oicwBarrel', [0, OICW_BORE, 0], () => {
      m.use(BARREL);
      m.lathe([[0, 0.0300, 0], [0.0134, 0.0300], [0.0134, -0.3560], [0.0128, -0.3600], [0.0128, -0.4500], [0, -0.4500, 0]], 30);
      // Steps where the windows show it, so the recoil can be seen going by.
      m.use(STEEL_RAW);
      for (const z of [-0.2700, -0.2560]) m.at([0, 0, z], null, () => m.cyl(0.0138, 0.0030, 30, 0.0006));
      // A shroud with real slots over the last hand's breadth of it.
      m.use(OXIDE);
      m.lathe([[0.0128, -0.3440, 0], [0.0158, -0.3470], [0.0164, -0.3510], [0.0164, -0.4150], [0.0150, -0.4210], [0.0128, -0.4220, 0]], 32);
      m.use(BLACK);
      for (const a of [0.42, Math.PI - 0.42, -0.42, Math.PI + 0.42]) for (let i = 0; i < 3; i++) m.at([Math.cos(a) * 0.0163, Math.sin(a) * 0.0163, -0.3620 - i * 0.0190], [0, 0, a], () => m.side(slot(-0.0055, 0, 0.0055, 0, 0.0024, 6), 0.0012, { bevel: 0.0002 }));
      // The brake: a fat drum with three open ports a side.
      m.use(GUNMETAL);
      m.lathe([[0.0128, -0.4380, 0], [0.0160, -0.4400], [0.0170, -0.4440], [0.0170, -0.4980], [0.0156, OICW_MUZZLE], [0.0118, OICW_MUZZLE], [0.0108, OICW_MUZZLE + 0.0060], [0.0104, OICW_MUZZLE + 0.0300, 0]], 34);
      m.use(BLACK);
      m.at([0, 0, OICW_MUZZLE + 0.0290], null, () => m.cyl(0.0108, 0.0020, 24, 0));
      m.mirror(() => m.at([0.0160, 0, 0], null, () => { for (let i = 0; i < 3; i++) m.side(slot(-0.4560 - i * 0.0140, -0.0056, -0.4560 - i * 0.0140, 0.0056, 0.0036, 6), 0.0030, { bevel: 0.0002 }); }));
    });
    // The yoke that ties the two barrels together ahead of the shell.
    m.use(OXIDE);
    m.at([0, 0, -0.4290], null, () => m.front(rounded([[0.0090, 0.0280, 0.004], [0.0146, 0.0350, 0.004], [0.0146, 0.0490, 0.004], [0.0110, 0.0590, 0.004], [0.0170, 0.0680, 0.004], [0.0170, 0.0880, 0.005], [0.0100, 0.0960, 0.004]]), 0.0120, { bevel: 0.0014, smooth: 45 }));
    m.mirror(() => hexX(m, 0.0122, 0.0590, -0.4290, 1, 0.0026));

    // The receiver over the rib's solid half: a coated plate on the right with its port, on the left the magazine's housing.
    m.use(SHELL_DARK);
    m.at([WALL + 0.0044, 0, 0], null, () => m.side(poly([[0.0480, 0.0715, 0.002], [0.0330, 0.0900, 0.003], [-0.0780, 0.0900, 0.003], [-0.0960, 0.0760, 0.002], [-0.0920, 0.0715, 0.002]], 0.002, 5), 0.0056, { bevel: 0.0016, smooth: 45 }));
    m.at([WALL + 0.0072, 0, 0], null, () => {
      m.use(BLACK);
      m.side(rect(-0.0840, 0.0750, 0.0100, 0.0868, 0.0020), 0.0008, { bevel: 0.0002 });
      m.use(STEEL_RAW);
      m.side(rect(-0.0800, 0.0766, 0.0060, 0.0852, 0.0014), 0.0016, { bevel: 0.0005 });
    });
    for (const z of [0.0240, 0.0360]) screwX(m, WALL + 0.0072, 0.0790, z, 1, 0.0021);
    housing(m);
    rangefinder(m);

    // The charging handle: a hook through the rib's rear window, running along it.
    m.part('oicwBolt', [-0.0176, OICW_BORE, -0.1780], () => {
      m.use(GUNMETAL);
      m.at([0.0010, 0, 0], null, () => m.box(0.0110, 0.0080, 0.0140, 0.0014));
      m.at([-0.0110, 0, 0.0030], null, () => m.top(poly([[0.0080, -0.0080, 0.002], [-0.0060, -0.0060, 0.003], [-0.0100, 0.0080, 0.003], [-0.0060, 0.0110, 0.002], [0.0080, 0.0060, 0.002]], 0.001, 5), 0.0104, { bevel: 0.0018, smooth: 45 }));
      m.use(STEEL_RAW);
      for (let i = 0; i < 3; i++) m.at([-0.0182 - i * 0.0008, 0, -0.0006 + i * 0.0034], [0, -0.28, 0], () => m.box(0.0012, 0.0084, 0.0012, 0.0003));
    });

    magazine20(m);
  });
}

const leaned = (m: Mesher, fn: () => void): void => m.at([0, 0, 0], [0, 0, LEAN20], fn);

/** The block on the left that takes the top round off the magazine and across into the barrel. */
function housing(m: Mesher): void {
  m.at([MAG20[0], MAG20[1], MAG20[2]], null, () => leaned(m, () => {
    m.use(SHELL_DARK);
    // Seen from behind: a flat outer cheek, a chamfer over the round, a deck running into the rib.
    m.front(poly([[-0.0162, -0.0050, 0.001], [-0.0162, 0.0120, 0.003], [-0.0070, 0.0215, 0.003], [0.0230, 0.0215, 0.001], [0.0170, -0.0050, 0.001]], 0.0015, 4), 0.1120, { bevel: 0.0018, smooth: 45 });
    m.use(OXIDE);
    m.at([-0.0004, -0.0042, 0], null, () => m.top(rect(-0.0180, -0.0574, 0.0170, 0.0574, 0.0030), 0.0066, { bevel: 0.0014, holes: [rect(-0.0140, -0.0490, 0.0140, 0.0490, 0.002)] }));
    m.use(BLACK);
    m.at([0, -0.0050, 0], null, () => m.box(0.0280, 0.0010, 0.0980, 0));
    // Milled flutes down the cheek, a screw at each end, and the armed light in the corner the player sees.
    for (let i = 0; i < 5; i++) m.at([-0.0162, 0.0046, -0.0300 + i * 0.0120], null, () => m.box(0.0008, 0.0070, 0.0050, 0.0002));
    for (const z of [-0.0480, 0.0470]) screwX(m, -0.0162, 0.0046, z, -1, 0.0024);
    m.at([-0.0118, 0.0170, 0.0380], [0, 0, 0.80], () => m.box(0.0062, 0.0010, 0.0190, 0.0002));
    m.glow('oicwStatus', () => m.at([-0.0122, 0.0174, 0.0380], [0, 0, 0.80], () => m.box(0.0022, 0.0006, 0.0140, 0)));
  }));
}

/** Right: the rangefinder, a black pod with two eyes looking down the barrel. */
function rangefinder(m: Mesher): void {
  m.at([0.0285, 0.0920, -0.1300], null, () => {
    m.use(OXIDE);
    m.front(rounded([[0.0064, -0.0104, 0.002], [0.0086, -0.0074, 0.002], [0.0086, 0.0074, 0.002], [0.0054, 0.0106, 0.002]]), 0.0680, { bevel: 0.0016, smooth: 45 });
    m.at([-0.0095, -0.0050, 0.0040], null, () => m.box(0.0080, 0.0080, 0.0420, 0.0012));
    m.use(POLYMER);
    m.at([0, 0, -0.0346], null, () => m.front(rounded([[0.0060, -0.0098, 0.002], [0.0080, -0.0070, 0.002], [0.0080, 0.0070, 0.002], [0.0050, 0.0098, 0.002]]), 0.0060, { bevel: 0.0010, smooth: 45 }));
    m.use(LENS);
    m.at([0, 0.0040, -0.0378], null, () => m.cyl(0.0044, 0.0010, 20, 0.0003));
    m.at([0, -0.0054, -0.0378], null, () => m.cyl(0.0028, 0.0010, 16, 0.0003));
    m.glow('oicwStatus', () => m.at([0, -0.0054, -0.0385], null, () => m.cyl(0.0008, 0.0004, 10, 0)));
    for (const z of [-0.0200, 0.0240]) screwX(m, 0.0086, 0, z, 1, 0.0020);
  });
}

const EXPLOSIVE: Finish = { color: 0x353b2c, rough: 0.5, metal: 0.1, wear: 0 };
const YELLOW: Finish = { color: 0xa5831f, rough: 0.55, metal: 0.02, wear: 0 };

/** One 20 mm airburst round, nose forward: rimmed brass case, copper band, olive body with a yellow ring, steel fuze. */
function nade(m: Mesher): void {
  m.use(BRASS);
  m.lathe([[0.0040, 0.0424, 0], [0.0044, 0.0432, 0], [0.0098, 0.0432], [NADE_R + 0.0004, 0.0420], [NADE_R + 0.0004, 0.0402], [NADE_R - 0.0014, 0.0392, 0], [NADE_R - 0.0014, 0.0380, 0], [NADE_R, 0.0366], [NADE_R, 0.0100], [NADE_R - 0.0010, 0.0082, 0]], 20, { chamfer: 0.0003 });
  // The primer, sunk in the base: the player looks straight at it.
  m.use(GUNMETAL);
  m.lathe([[0, 0.0428, 0], [0.0034, 0.0428], [0.0042, 0.0420, 0]], 14, { chamfer: 0.0004 });
  m.use(F.copper);
  m.lathe([[NADE_R - 0.0012, 0.0084, 0], [NADE_R - 0.0002, 0.0078], [NADE_R - 0.0002, 0.0050], [NADE_R - 0.0012, 0.0044, 0]], 20, { chamfer: 0.0003 });
  m.use(EXPLOSIVE);
  m.lathe([[NADE_R - 0.0008, 0.0046, 0], [NADE_R - 0.0008, -0.0140, 0], [NADE_R - 0.0016, -0.0200, 0], [NADE_R - 0.0034, -0.0268, 0]], 20, { chamfer: 0 });
  m.use(YELLOW);
  m.lathe([[NADE_R - 0.0007, -0.0070, 0], [NADE_R - 0.0005, -0.0072, 0], [NADE_R - 0.0005, -0.0108, 0], [NADE_R - 0.0007, -0.0110, 0]], 20, { chamfer: 0 });
  m.use(STEEL_RAW);
  m.lathe([[NADE_R - 0.0032, -0.0264, 0], [NADE_R - 0.0036, -0.0278, 0], [NADE_R - 0.0054, -0.0348, 0], [0.0036, -0.0402], [0, -0.0412, 0]], 20, { chamfer: 0.0004 });
}

/**
 * The 20 mm magazine: a skeleton of steel round smoked plastic, five fat rounds in a single stack behind it. Its outer face and its
 * back are the ones the player looks at. Each round is its own part; the clip moves them up as they feed.
 */
function magazine20(m: Mesher): void {
  m.part('oicwMag', MAG20, () => {
    leaned(m, () => {
      const L = MAG20_LEN, T = 0.0120, H = L + T, mid = (T - L) / 2;
      m.use(POLYMER);
      m.at([0.0126, mid, 0], null, () => m.box(0.0024, H, 0.0920, 0.0008));
      m.at([0, mid, -0.0465], null, () => m.box(0.0272, H, 0.0044, 0.0012, 0.0018));
      // The back wall is a frame: the rounds' bases show in it.
      m.at([0, 0, 0.0465], null, () => m.front(rect(-0.0136, -L, 0.0136, T, 0.0024), 0.0044, { bevel: 0.0010, holes: [slot(0, -L + 0.0215, 0, -0.0140, 0.0070, 8)] }));
      // Steel straps round the outside, as on a crate: under the mouth, at the waist, over the foot.
      m.use(OXIDE);
      m.at([-0.0002, -0.0110, 0], null, () => m.top(rect(-0.0150, -0.0498, 0.0144, 0.0498, 0.0024), 0.0050, { bevel: 0.0009, holes: [rect(-0.0128, -0.0440, 0.0128, 0.0440, 0.001)] }));
      m.at([-0.0142, -0.0690, 0], null, () => m.box(0.0014, 0.0024, 0.0930, 0.0004));
      for (const z of [-0.0455, 0.0455]) m.at([-0.0142, mid - 0.0100, z], null, () => m.box(0.0016, H - 0.0300, 0.0056, 0.0005));
      // The foot: a thick rubber boot with finger ridges, what the hand closes on.
      m.use(POLYMER);
      m.at([-0.0002, -L + 0.0010, 0], null, () => m.top(rect(-0.0158, -0.0512, 0.0152, 0.0512, 0.0040), 0.0130, { bevel: 0.0018, smooth: 45 }));
      m.use(F.rubber);
      for (let i = 0; i < 3; i++) m.at([-0.0002, -L + 0.0050 - i * 0.0042, 0], null, () => m.top(rect(-0.0166, -0.0520, 0.0160, 0.0520, 0.0046), 0.0022, { bevel: 0.0007 }));
      m.smokeGlass(() => m.at([-0.0134, mid - 0.0060, 0], null, () => m.box(0.0010, H - 0.0200, 0.0880, 0.0003)));
    });
    m.part('nadeFollower', [0, 0, 0], () => leaned(m, () => {
      m.use(RUST);
      m.at([0, NADE_TOP - NADES * NADE_PITCH + 0.0080, 0], null, () => m.box(0.0230, 0.0046, 0.0840, 0.0012));
      // The spring's leaves hang from it, into the boot.
      m.use(STEEL_RAW);
      for (const z of [-0.0240, 0.0240]) m.at([0, NADE_TOP - NADES * NADE_PITCH - 0.0010, z], null, () => m.box(0.0100, 0.0140, 0.0012, 0.0003));
    }));
    for (let i = 0; i < NADES; i++) m.part(`nade${i}`, [0, 0, 0], () => leaned(m, () => {
      m.at([0, NADE_TOP - (NADES - 1 - i) * NADE_PITCH, 0], null, () => nade(m));
    }));
  });
}

type Parts = Record<string, { visible: boolean; position: { x: number; y: number } }>;

/**
 * Stands `n` rounds against the top of the 20 mm magazine. `behind` is how much of the last shot's step the stack still has to climb,
 * 1 to 0: while it climbs, the round that is being fed is still seen going up into the housing.
 */
export function feed20(P: Parts, n: number, behind = 0): void {
  const up = (NADES - n - behind) * NADE_PITCH;
  for (let i = 0; i < NADES; i++) {
    const r = P[`nade${i}`]!;
    r.visible = i < n || (i === n && behind > 0);
    r.position.x -= MAG20_OUT[0] * up;
    r.position.y -= MAG20_OUT[1] * up;
  }
  const f = P.nadeFollower!;
  f.position.x -= MAG20_OUT[0] * up;
  f.position.y -= MAG20_OUT[1] * up;
}
