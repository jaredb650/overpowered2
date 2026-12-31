/**
 * The Autoraffica behind its housing: the alloy frame with its hinge block, guard and swept tang, the rubber grip with the deep skirt
 * round its foot, the controls, the open-topped slide with its tall sight block, the ring hammer and the magazine.
 */
import { knurl } from '../kit/details';
import type { Mesher, V3 } from '../kit/mesher';
import { circle, type V2 } from '../kit/shapes';
import { round } from './common';
import {
  BLACK, CONTROL, DECK, FRAME, FRAME_COAT, HOUSING, JOINT, MAG_AT, MAG_COAT, PAINT_WHITE, PALM, RAKE, RED, REAR_Z, RUBBER,
  RUBBER_SMOOTH, S, SIGHT_COAT, SIGHT_Y, SKIRT, SLIDE, SLIDE_COAT, STEEL, Y, Z, along, bar, outline, rounded, slotScrew, steps,
} from './autorafficaParts';

const TAU = Math.PI * 2;

export function frame(m: Mesher): void {
  m.use(FRAME_COAT);
  // The upper frame, deck to guard, with the tang swept out over the web of the hand.
  m.side(outline([
    [398, 84.3], [640, 84.3, 2], [647, 89, 5], [654, 98, 12], [666, 104.5, 10], [679, 105, 3], [683.5, 110.5, 4], [679, 116.5, 4], [664, 117.5, 16],
    [648, 123, 18], [638, 134, 18], [634, 147, 10], [560, 160], [538, 146, 14], [528, 125, 14], [510, 120, 12], [455, 121, 10], [398, 122],
  ], 0, 4), FRAME * 2, { bevel: 0.0016, smooth: 50 });
  // The grip's metal core: the front strap and the back strap that show between the panels.
  m.side(outline([
    [540, 140], [630, 140], [638, 157, 20], [655, 197, 40], [674, 257, 30], [688, 318, 6], [584, 318, 4], [566, 254, 30], [551, 197, 24], [544, 181, 10], [533, 172, 8],
  ], 0, 4), 0.0240, { bevel: 0.0040, smooth: 50 });
  // Grooves down both straps.
  m.use(BLACK);
  for (const x of [-0.0056, -0.0028, 0, 0.0028, 0.0056]) {
    bar(m, [x, Y(200), Z(552.6)], [x, Y(250), Z(565.4)], [0, 0.25, -0.968], 0.0010, 0.0002);
    const back = [[172, 645.4], [186, 650.7], [203, 656.9], [222, 663.4], [242, 669.9], [258, 674.8]] as const;
    for (let i = 1; i < back.length; i++) {
      const [a, b] = [back[i - 1]!, back[i]!];
      bar(m, [x, Y(a[0]), Z(a[1])], [x, Y(b[0]), Z(b[1])], [0, -0.32, 0.947], 0.0010, 0.0004);
    }
  }
  // A raised pad behind the takedown lever, where the frame thickens into the grip.
  m.use(FRAME_COAT);
  m.mirror(() => m.at([FRAME, 0, 0], null, () => m.side(outline([[490, 86, 1], [634, 86, 1], [634, 99, 3], [548, 100, 2], [546, 116, 3], [508, 117, 6], [490, 110, 4]]), 0.0016, { bevel: 0.0006, capBack: false })));

  // The hinge block ahead of the guard, its fairing run forward under the heel, and the pin through it.
  m.side(outline([[372, 131.6], [390, 143, 4], [408, 162, 2], [415.5, 162, 1.5], [416, 117], [392, 117], [388, 131.6]]), 0.0214, { bevel: 0.0013 });
  m.use(CONTROL);
  m.at([0, Y(133), Z(402)], [0, Math.PI / 2, 0], () => m.cyl(0.0037, 0.0236, 18, 0.0007));
  m.use(BLACK);
  m.mirror(() => m.at([0.0119, Y(133), Z(402)], [0, Math.PI / 2, 0], () => m.cyl(0.0012, 0.0002, 6, 0)));

  // The guard: a long hollow bow, thin underneath.
  m.use(FRAME_COAT);
  m.side(outline([
    [405, 118], [405, 158], [412, 165, 3], [429, 181, 9], [441, 184, 12], [500, 184, 30], [530, 178.5, 20], [552, 180], [556, 118],
  ], 0, 5), 0.0128, {
    bevel: 0.0019, smooth: 55,
    holes: [outline([[438, 129, 12], [462, 121.5, 14], [512, 120, 14], [530, 126, 12], [537, 147, 14], [532, 167, 12], [500, 178, 26], [441, 178, 14], [424, 167, 12], [418, 150, 14], [423, 136, 12]], 0, 5)],
  });
}

/** A cut across the grip at height `y`: front and back in z, half width. Seen from above, a rectangle with very round corners. */
function slice(y: number, front: number, back: number, half: number, square = 0.60, n = 36): V3[] {
  const mid = (front + back) / 2, deep = (back - front) / 2;
  return Array.from({ length: n }, (_, i): V3 => {
    const a = (i / n) * TAU, c = Math.cos(a), s = Math.sin(a);
    return [Math.sign(c) * Math.abs(c) ** square * half, y, mid - Math.sign(s) * Math.abs(s) ** square * deep];
  });
}

/** The rubber: photograph's y, front edge, back edge, half width. It swells for the palm, then the skirt steps out round the foot. */
const PANEL: readonly (readonly number[])[] = [
  [100, 545, 622, 0.0152], [118, 548, 626, 0.0170], [140, 553, 631, 0.0178], [170, 561, 641, PALM], [205, 570, 654, 0.0186], [240, 578, 665, 0.0184], [290, 590, 681, 0.0184],
];

export function grip(m: Mesher): void {
  m.use(RUBBER);
  const ys = steps(100, 290, 15);
  const at = (y: number, grow = 0): V3[] => slice(Y(y), Z(along(PANEL, y, 1)) - grow, Z(along(PANEL, y, 2)) + grow, along(PANEL, y, 3) + grow, 0.5);
  // A soft lip at the top, then the panels.
  m.loft([...ys.map(y => at(y)).reverse(), at(99.4, -0.0008)], { capEnd: true });
  // The skirt, thick smooth rubber with a rolled lip above and a rolled foot.
  m.use(RUBBER_SMOOTH);
  const SK: readonly (readonly [number, number, number, number])[] = [
    [330.5, 588, 688, 0.0186], [329.6, 581, 691, 0.0204], [326, 577, 693, SKIRT], [300, 570.5, 687, SKIRT], [280, 565.5, 682, SKIRT], [266, 562, 678.6, SKIRT],
    [262.4, 562.4, 677.4, 0.0208], [261, 566, 674, 0.0196], [260.6, 575, 667, 0.0170],
  ];
  // The lip slopes down to the back, as the photograph's does.
  const lean = (r: V3[], k: number): V3[] => r.map(([x, y, z]): V3 => [x, y - (z - 0.045) * 0.075 * k, z]);
  m.loft(SK.map(([y, f, b, h]) => lean(slice(Y(y), Z(f), Z(b), h, 0.42), y < 290 ? 1 : 0)), { capStart: true, capEnd: true });
  // The well's mouth round the magazine.
  m.use(BLACK);
  m.at([0, Y(330.8), Z(627)], null, () => m.top(outlineTop(0.0136, 0.0270), 0.0010, { bevel: 0 }));
  m.mirror(() => {
    slotScrew(m, PALM - 0.0010, Y(122), Z(587), 0.0050, 0.7);
    slotScrew(m, PALM + 0.0001, Y(236), Z(613), 0.0050, -0.6);
    m.use(BLACK);
    m.at([SKIRT - 0.0002, Y(306), Z(670)], [0, Math.PI / 2, 0], () => m.cyl(0.0034, 0.0006, 14, 0));
  });
}

/** A round-cornered rectangle from above, x by z. */
function outlineTop(hx: number, hz: number): V2[] {
  return Array.from({ length: 24 }, (_, i): V2 => {
    const a = (i / 24) * TAU, c = Math.cos(a), s = Math.sin(a);
    return [Math.sign(c) * Math.abs(c) ** 0.35 * hx, Math.sign(s) * Math.abs(s) ** 0.35 * hz];
  });
}

export function controls(m: Mesher): void {
  const x = FRAME;
  // The takedown lever, left: a round leaf with its catch, and the button's other end on the right.
  m.use(CONTROL);
  m.at([-x - 0.0008, 0, 0], null, () => m.side(outline([[440, 86, 2], [463, 86, 2], [463, 99, 9], [454, 109, 9], [444, 107, 6], [439, 97, 6]], 0, 4), 0.0020, { bevel: 0.0006 }));
  m.at([-x - 0.0006, Y(90), Z(472)], null, () => m.box(0.0028, 0.0050, 0.0098, 0.0007));
  m.at([-x - 0.0005, Y(109), Z(443)], [0, Math.PI / 2, 0], () => m.cyl(0.0024, 0.0030, 12, 0.0006));
  m.at([x + 0.0003, Y(97), Z(450)], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.0020, 16, 0.0006));
  // The slide stop: a long plate with a grooved thumb shelf at its back.
  m.part('slideStop', [-x - 0.0014, Y(97), Z(500)], () => m.at([0, -Y(97), -Z(500)], null, () => {
    m.use(CONTROL);
    m.side(outline([[494, 92, 4], [503, 87.6, 3], [522, 87.4, 1], [526, 85.4, 1], [541, 85.4, 1], [541, 106, 2], [502, 106.5, 5], [494, 100, 4]]), 0.0020, { bevel: 0.0006 });
    m.at([-0.0012, Y(89.4), Z(555)], null, () => m.box(0.0046, 0.0050, 0.0150, 0.0008));
    m.use(BLACK);
    for (let i = 0; i < 5; i++) m.at([-0.0012, Y(85.3), Z(548.5 + i * 3.4)], null, () => m.box(0.0040, 0.0003, 0.0007, 0));
  }));
  // The selector on both sides: its drum, the grooved lever, the button behind it, and what it points at. Three white dots, one red.
  m.mirror(() => {
    m.use(CONTROL);
    m.at([x + 0.0014, 0, 0], null, () => m.side(outline([[593, 88, 3], [600, 85.6, 1], [622, 85.6, 1], [634, 90, 7], [634, 99, 7], [624, 107, 4], [617, 99, 3], [594, 97, 3]]), 0.0034, { bevel: 0.0008 }));
    m.at([x + 0.0030, Y(95), Z(625)], [0, Math.PI / 2, 0], () => m.cyl(0.0026, 0.0014, 14, 0.0004));
    m.at([x - 0.0004, Y(102), Z(643)], [0, Math.PI / 2, 0], () => m.cyl(0.0036, 0.0036, 16, 0.0008));
    m.use(BLACK);
    for (const y of [89.4, 92.4]) m.at([x + 0.0031, Y(y), Z(606)], null, () => m.box(0.0003, 0.0006, 0.0130, 0));
    m.use(PAINT_WHITE);
    for (const [dx, dy] of [[-2.7, 2], [2.7, 2], [0, -2.6]] as const) m.at([x + 0.0008, Y(92.4 + dy), Z(582 + dx)], [0, Math.PI / 2, 0], () => m.cyl(0.0011, 0.0003, 8, 0));
    m.use(RED);
    m.at([x + 0.0001, Y(112.4), Z(645)], [0, Math.PI / 2, 0], () => m.cyl(0.0015, 0.0004, 10, 0));
    // Frame pins.
    m.use(CONTROL);
    m.at([x + 0.0008, Y(112.6), Z(498)], [0, Math.PI / 2, 0], () => m.cyl(0.0019, 0.0008, 10, 0.0002));
  });
  // The magazine release: a chequered button in its ring, behind the guard.
  m.mirror(() => m.at([0.0126, Y(167), Z(548)], [0, Math.PI / 2, 0], () => {
    m.use(FRAME_COAT);
    m.lathe([[0.0052, 0.0014], [0.0066, 0.0008], [0.0070, -0.0030, 0], [0.0052, -0.0030, 0]], 20);
    knurl(m, 0.0043, 0.0050, STEEL, 14, 0.0004);
    m.use(STEEL);
    m.at([0, 0, 0.0024], null, () => m.cyl(0.0042, 0.0004, 16, 0.0002));
  }));

  // The trigger: a thin, deeply curved blade.
  m.part('trigger', [0, Y(119), Z(498)], () => m.at([0, -Y(119), -Z(498)], null, () => {
    m.use(CONTROL);
    m.side(outline([
      [489, 114], [505, 114], [504.6, 138, 1], [500, 141, 3], [495.5, 153, 14], [485, 163.5, 12], [471, 168, 1], [469.4, 165.8, 1], [481, 158, 14], [489.6, 145, 16], [491.6, 130, 14],
    ], 0, 5), 0.0078, { bevel: 0.0012, smooth: 55 });
  }));
  // The hammer: a ring on a curved arm.
  m.part('hammer', [0, Y(93), Z(640)], () => m.at([0, -Y(93), -Z(640)], null, () => {
    m.use(CONTROL);
    m.side(outline([[633, 94], [646, 94], [647, 78, 6], [653.6, 55, 5], [652, 45, 6], [644, 42.6, 6], [636.6, 46, 6], [637, 54, 3], [639, 66, 8], [634, 80, 6]], 0, 5), 0.0076, {
      bevel: 0.0010, smooth: 50, holes: [circle(Z(645), Y(50.4), 4.1 * S, 18)],
    });
  }));
}

/**
 * The slide's cut at one station, right half from the foot up: flank, chamfer, the roof's edge, then down into the channel the barrel
 * lies in. `floor` at the roof's own height is a closed top; the points stay the same in number, so either lofts into the other.
 */
interface Cut { z: number; half: number; shoulder: number; roof: number; crown: number; mouth: number; floor: number; lean?: number; inset?: number }
function cut(c: Cut): V3[] {
  const i = c.inset ?? 0, low = DECK + 0.0002 + i;
  return rounded([
    [c.half - i, low, 0.0004], [c.half - i, c.shoulder, 0.0010], [c.crown - i, c.roof - i, 0.0008],
    [Math.min(c.mouth, c.crown - i - 0.0004), c.roof - i, 0.0002], [Math.min(c.mouth, c.crown - i - 0.0004), Math.min(c.floor, c.roof - i), 0.0002],
  ]).map(([x, y]): V3 => [x, y, c.z - (y - low) * (c.lean ?? 0)]);
}
/** Where the edges of that cut are rubbed. */
const rub = (point: number): number => (point >= 4 && point < 12) || (point >= 28 && point < 36) ? 1 : 0;

export function slide(m: Mesher): void {
  m.part('slide', [0, 0, 0], () => {
    m.use(SLIDE_COAT);
    const closed = { mouth: 0.006, floor: 1 };
    const nose = { half: HOUSING, shoulder: Y(46), roof: Y(35), crown: 0.0112, ...closed };
    const thin = { half: SLIDE, shoulder: Y(60), roof: Y(47), crown: 0.0117, mouth: 0.0100, floor: Y(68) };
    const mix = (t: number, roof: number, open: boolean): Omit<Cut, 'z'> => ({
      half: nose.half + (thin.half - nose.half) * t, shoulder: nose.shoulder + (thin.shoulder - nose.shoulder) * t,
      roof: Y(roof), crown: 0.0112 + 0.0005 * t, mouth: open ? 0.0100 : 0.006, floor: open ? thin.floor : 1,
    });
    // The nose, as wide as the housing it butts against, scooped down to the thin rails either side of the bare barrel.
    m.loft([
      cut({ z: JOINT + 0.0004, ...nose, inset: 0.0009 }), cut({ z: JOINT + 0.0013, ...nose }), cut({ z: Z(284), ...nose }), cut({ z: Z(287), ...nose }),
      cut({ z: Z(290), ...mix(0.10, 36, false) }), cut({ z: Z(293), ...mix(0.30, 38, false) }), cut({ z: Z(296), ...mix(0.58, 40.6, false) }), cut({ z: Z(299), ...mix(0.84, 43.6, false) }),
      cut({ z: Z(299.2), ...mix(0.86, 43.8, true) }), cut({ z: Z(302), ...mix(1, 46.4, true) }), cut({ z: Z(304), ...thin }), cut({ z: Z(330), ...thin }),
      cut({ z: Z(492), ...thin }),
    ], { capStart: true, capEnd: true, edge: rub });
    // Behind the breech it is solid, and its tail leans forward to the hammer.
    const tail = { half: SLIDE, shoulder: Y(60), roof: Y(35.4), crown: 0.0106, ...closed };
    m.loft([
      cut({ z: Z(490), ...tail, inset: 0.0007 }), cut({ z: Z(490) + 0.0007, ...tail }), cut({ z: Z(505), ...tail }), cut({ z: Z(600), ...tail, lean: 0 }),
      cut({ z: Z(637) - 0.0010, ...tail, lean: 0.36 }), cut({ z: Z(637), ...tail, lean: 0.36, inset: 0.0010 }),
    ], { capStart: true, capEnd: true, edge: rub });

    m.mirror(() => {
      // Flanks: a lower rail the whole length, and the long shallow panel over it.
      m.use(SLIDE_COAT);
      m.at([SLIDE, 0, 0], null, () => m.side(outline([[306, 82.5, 1], [634, 82.5, 1], [633, 77.5, 1], [306, 77.5, 1]]), 0.0012, { bevel: 0.0004, capBack: false }));
      m.at([SLIDE, 0, 0], null, () => m.side(outline([[312, 74.5, 1.5], [486, 74.5, 1.5], [480, 63, 1.5], [312, 63, 1.5]]), 0.0008, { bevel: 0.0003, capBack: false }));
      // The rear grip: slanted ribs over the shoulder, dark between.
      const n: V3 = [0.918, 0.397, 0];
      const face = (y: number): number => 0.0106 + (SLIDE - 0.0106) * ((y - 35.4) / (60 - 35.4));
      for (let i = 0; i < 29; i++) {
        const a = 511 + i * 3.4, rib = i % 2 === 0;
        m.use(rib ? SLIDE_COAT : BLACK);
        bar(m, [face(rib ? 36.4 : 37.2), Y(rib ? 36.4 : 37.2), Z(a)], [face(rib ? 56.6 : 56), Y(rib ? 56.6 : 56), Z(a + (rib ? 10 : 9.4))], n, 0.0021, rib ? 0.0008 : 0.0001);
      }
      // The one white dot over the selector.
      m.use(PAINT_WHITE);
      m.at([SLIDE + 0.0001, Y(73), Z(596)], [0, Math.PI / 2, 0], () => m.cyl(0.0013, 0.0004, 10, 0));
    });
    // The extractor, right of the breech.
    m.use(CONTROL);
    m.at([SLIDE + 0.0001, Y(66), Z(508)], null, () => m.box(0.0016, 0.0044, 0.0190, 0.0005));
    m.at([-SLIDE - 0.0009, Y(68.8), Z(396)], [0, -Math.PI / 2, 0], () => m.decal('op2', 0.0150, 0.0050, 0x7c8086));
    // The breech face.
    m.use(STEEL);
    m.at([0, Y(57), Z(490) - 0.0002], null, () => m.box(0.0150, 0.0110, 0.0010, 0.0003));
    sightBlock(m);
  });
}

/** The tall rear sight: a wedge as long as the grip is deep, a trough down its middle ending in the notch, the status slot in its cheeks. */
function sightBlock(m: Mesher): void {
  const half = 0.0112, notch = 0.0025, floor = SIGHT_Y - 0.0056;
  const top = (x: number): number => SIGHT_Y - (627 - x) * S * 0.068;
  const wedge = (low: number): V2[] => [
    [Z(492), low], [Z(620), low], [REAR_Z, top(627)], [Z(504), top(504)], [Z(492.5), Y(27)],
  ];
  m.use(SIGHT_COAT);
  m.side([[Z(492), Y(35.8)], [Z(620.4), Y(35.8)], [Z(625), floor], [Z(498), floor], [Z(492), Y(27.5)]], half * 2, { bevel: 0.0011 });
  m.mirror(() => m.at([(half + notch) / 2, 0, 0], null, () => m.side(wedge(Y(33)), half - notch, { bevel: 0.0007 })));
  // Its rear leaf, a separate blade let in at a lean, and the foot that locks it down.
  m.use(BLACK);
  m.mirror(() => {
    bar(m, [half, Y(34.5), Z(612.6)], [half, top(618) - 0.0008, Z(618.6)], [1, 0, 0], 0.0007, 0.00012);
    m.at([half + 0.0001, top(590) - 0.0042, Z(593)], [-0.068, 0, 0], () => m.side(slotLoop(0.0098, 0.0015), 0.0004, { bevel: 0 }));
  });
  m.use(CONTROL);
  m.mirror(() => m.at([0.0109, Y(36.4), Z(603)], null, () => m.box(0.0012, 0.0024, 0.0064, 0.0004)));
  // Lit red while the smart aim is on: the player sees the left one over the gun.
  m.glow('eye', () => m.mirror(() => m.at([half + 0.0004, top(590) - 0.0042, Z(593)], [-0.068, 0, 0], () => m.side(slotLoop(0.0088, 0.0006), 0.0003, { bevel: 0 }))));
  m.glow('sight', () => m.mirror(() => m.at([0.0058, SIGHT_Y - 0.0022, REAR_Z - 0.0022 * 0.32 + 0.0004], [-0.31, 0, 0], () => m.cyl(0.0010, 0.0005, 12, 0))));
}

/** A lying stadium, z by y. */
function slotLoop(hz: number, r: number): V2[] {
  return Array.from({ length: 16 }, (_, i): V2 => {
    const a = ((i + 0.5) / 16) * TAU;
    return [Math.sign(Math.cos(a)) * (hz - r) + Math.cos(a) * r, Math.sin(a) * r];
  });
}

/** Down the magazine from its pivot to its floor, as issued and with the extended one. */
const FLOOR = 0.1475;
export const EXTRA = 0.054;

export function magazine(m: Mesher): void {
  m.part('mag', MAG_AT, () => m.at([0, 0, 0], [-RAKE, 0, 0], () => {
    const body = (from: number, to: number): void => m.at([0, -(from + to) / 2, 0], null, () => m.top(outlineBox(0.0122, 0.0232), to - from, { bevel: 0.0008 }));
    m.use(MAG_COAT);
    body(-0.0240, FLOOR - 0.0010);
    // Its pressed channel each side and the count holes up its back.
    m.use(BLACK);
    m.mirror(() => m.at([0.0122, -0.075, 0.004], null, () => m.box(0.0003, 0.135, 0.0050, 0)));
    for (let i = 0; i < 5; i++) m.at([0, -0.030 - i * 0.026, 0.0233], null, () => m.cyl(0.0018, 0.0006, 8, 0));
    m.use(STEEL);
    m.mirror(() => m.at([0.0074, 0.0252, 0.004], null, () => m.box(0.0026, 0.0030, 0.0300, 0.0006)));
    m.part('magRound', [0, 0.0270, 0.0190], () => m.at([0, 0, 0], [-RAKE * 0.7, 0, 0], () => round(m, 0.0056, 0.0226, 0.0125)));

    const foot = (y: number): void => {
      m.use(RUBBER_SMOOTH);
      m.at([0, -y - 0.0030, 0.0004], null, () => m.top(outlineBox(0.0158, 0.0272), 0.0060, { bevel: 0.0018 }));
      m.use(BLACK);
      m.at([0, -y + 0.0002, 0.0002], null, () => m.top(outlineBox(0.0130, 0.0240), 0.0008, { bevel: 0 }));
    };
    m.part('magStd', [0, 0, 0], () => m.at([0, 0, 0], [-RAKE, 0, 0], () => foot(FLOOR)));
    // The extended magazine: the same box run on, a steel collar where it leaves the grip, open slots with the brass in them.
    m.part('magExt', [0, 0, 0], () => m.at([0, 0, 0], [-RAKE, 0, 0], () => {
      const end = FLOOR + EXTRA;
      m.use(MAG_COAT);
      body(FLOOR - 0.0040, end - 0.0010);
      m.use(CONTROL);
      m.at([0, -FLOOR + 0.0010, 0], null, () => m.top(outlineBox(0.0136, 0.0246), 0.0050, { bevel: 0.0010 }));
      m.mirror(() => {
        for (let i = 0; i < 4; i++) {
          const y = -FLOOR - 0.0110 - i * 0.0100;
          m.use(BLACK);
          m.at([0.0123, y, 0.001], null, () => m.side(slotLoop(0.0120, 0.0026), 0.0004, { bevel: 0 }));
          m.use(STEEL);
          m.at([0.0122, y, 0.001], null, () => m.side(slotLoop(0.0104, 0.0013), 0.0012, { bevel: 0.0004 }));
        }
      });
      foot(end);
    }));
    // A painted band just under the skirt for each kind of round.
    for (const [name, color] of [['ammoAp', 0x4b93bf], ['ammoHp', 0xc2462d], ['ammoPlusP', 0xcfaa46]] as const) {
      m.part(name, [0, 0, 0], () => m.at([0, 0, 0], [-RAKE, 0, 0], () => {
        m.use({ color, rough: 0.42, metal: 0.4, wear: 0 });
        m.at([0, -FLOOR + 0.0062, 0], null, () => m.top(outlineBox(0.0125, 0.0235), 0.0030, { bevel: 0.0003 }));
      }));
    }
  }));
}

function outlineBox(hx: number, hz: number): V2[] {
  return rounded([[hx, -hz, 0.0030], [hx, hz, 0.0030]]);
}
