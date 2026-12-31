/**
 * The Autoraffica's barrel housing: a tall slab with three ports a side cut through to the barrel, a sight rib on it with two long
 * windows, and under it the finned block, its four fins run on past the face like the bars of a grille. The barrel's end stands out of
 * the face. In the grille's second gap is the sensor: a visor slit that lights with the smart aim (glow `eye`).
 */
import { screwX } from '../kit/details';
import type { Mesher, V3 } from '../kit/mesher';
import type { V2 } from '../kit/shapes';
import { BARREL, BLACK, BORE, CONTROL, CORE, CORE_COAT, DECK, FACE, FIN, FIN_COAT, FRONT_Z, HOUSING, HOUSING_COAT, JOINT, MUZZLE, RED, SIGHT_COAT, SIGHT_Y, STEEL, Y, Z, outline, rounded } from './autorafficaParts';

/** The three ports, front to back, in the photograph's pixels. */
const PORTS: readonly (readonly [number, number])[] = [[45, 57], [69, 81], [93, 105]];
/** The fins' middles, and half their height, in the same. */
export const FINS = [86.8, 98, 109.3, 121] as const;
const FIN_H = 2.45;
const TOP = Y(34.5);
const SHOULDER = Y(46);
const CROWN = 0.0112;

/** The slab's cut: upright flanks, broad chamfers, a flat top. */
const slab = (low: number, grow = 0): V2[] => [
  [-HOUSING - grow, low], [HOUSING + grow, low], [HOUSING + grow, SHOULDER], [CROWN, TOP + grow], [-CROWN, TOP + grow], [-HOUSING - grow, SHOULDER],
];

function slabs(m: Mesher): void {
  const run = (a: number, b: number, cut: readonly V2[], bevel: number, ends?: { front?: boolean; back?: boolean }): void =>
    m.at([0, 0, (a + b) / 2], null, () => m.front(cut, b - a, { bevel, capBack: ends?.front !== false, capFront: ends?.back !== false }));
  m.use(HOUSING_COAT);
  // Solid lengths between the ports, then the long plain one back to the joint.
  let at = 27;
  for (const [a, b] of PORTS) { run(Z(at), Z(a), slab(DECK), at === 27 ? 0.0016 : 0.0008); at = b; }
  run(Z(at), JOINT, slab(DECK), 0.0009);
  // Across the ports: the slab's foot, its roof, and between them the liner round the barrel with a window through it.
  const [front, back] = [Z(45) - 0.0010, Z(105) + 0.0010];
  run(front, back, [[-HOUSING, DECK], [HOUSING, DECK], [HOUSING, Y(66)], [-HOUSING, Y(66)]], 0);
  run(front, back, [[-0.0100, Y(39)], [0.0100, Y(39)], [CROWN, TOP], [-CROWN, TOP]], 0);
  m.use(CORE_COAT);
  m.side(outline([[45, 67], [105, 67], [105, 36], [45, 36]]), 0.0232, {
    bevel: 0, holes: PORTS.map(([a, b]) => outline([[a + 2.6, 60.5, 2], [b - 1.2, 60.5, 2], [b - 1.2, 47, 2], [a + 2.6, 47, 2]])),
  });
  // A bright lip round each window, the first thing the light finds in the dark of a port.
  m.use(CONTROL);
  m.mirror(() => {
    for (const [a, b] of PORTS) {
      m.at([0.0118, 0, 0], null, () => m.side(outline([[a + 1.4, 61.8, 2.6], [b - 0.2, 61.8, 2.6], [b - 0.2, 45.7, 2.6], [a + 1.4, 45.7, 2.6]]), 0.0010, {
        bevel: 0.0003, holes: [outline([[a + 2.8, 60.3, 1.8], [b - 1.6, 60.3, 1.8], [b - 1.6, 47.2, 1.8], [a + 2.8, 47.2, 1.8]])],
      }));
    }
  });
  // The long flat behind the ports: a raised plate with a cut corner, a seam under it, and the bolts that hold the slab to the barrel.
  m.mirror(() => {
    m.use(HOUSING_COAT);
    m.at([HOUSING, 0, 0], null, () => m.side(outline([[113, 80, 2], [261, 80, 2], [261, 57, 2], [254, 50, 2], [113, 50, 2]]), 0.0018, { bevel: 0.0006, capBack: false }));
    m.use(BLACK);
    m.at([HOUSING + 0.0001, Y(82.4), Z(148)], null, () => m.box(0.0004, 0.0007, 238 * 0.000622, 0));
    screwX(m, HOUSING + 0.0008, Y(75), Z(119), 1, 0.0021, CONTROL);
    screwX(m, HOUSING + 0.0008, Y(75), Z(255), 1, 0.0021, CONTROL);
    screwX(m, HOUSING, Y(74), Z(36), 1, 0.0018, CONTROL);
  });
  // The number on the left, the side its owner sees.
  m.at([-HOUSING - 0.0011, Y(65), Z(187)], [0, -Math.PI / 2, 0], () => m.decal('autoraffica', 0.050, 0.00625, 0x7c8086));
  m.at([HOUSING + 0.0011, Y(65), Z(187)], [0, Math.PI / 2, 0], () => m.decal('serial', 0.030, 0.0050, 0x6c7076));
}

/** The rib along the top: two long windows under it, a grooved strip down its back, the red blade at its nose. */
function sightRib(m: Mesher): void {
  m.use(SIGHT_COAT);
  m.side(outline([[30, 36], [26.6, 25, 1], [286.5, 24.5, 1.4], [292, 36]]), 0.0112, {
    bevel: 0.0009,
    holes: [[106, 174.5], [185, 253.5]].map(([a, b]) => outline([[a!, 35.2, 1.4], [b!, 35.2, 2.6], [b!, 28.6, 2.6], [a!, 28.6, 2.6]], 0, 4)),
  });
  m.use(BLACK);
  for (const x of [-0.0028, 0, 0.0028]) m.at([x, Y(24.7) + 0.0001, Z(172)], null, () => m.box(0.0009, 0.0005, 226 * 0.000622, 0));
  // The blade: undercut at the front, a short upright face for the lit dot, then the long ramp.
  m.use(RED);
  const top = SIGHT_Y;
  const blade: V2[] = [[Z(31), Y(25.5)], [Z(24), top - 0.0012], [Z(25.5), top], [FRONT_Z, top], [FRONT_Z, top - 0.0030], [Z(58), Y(25.5)]];
  m.side(blade, 0.0040, { bevel: 0.0003 });
  m.use(SIGHT_COAT);
  m.side(outline([[30.5, 26], [27.4, 20, 1], [55, 20, 1], [62, 26]]), 0.0074, { bevel: 0.0008 });
  m.glow('sight', () => m.at([0, top - 0.0015, FRONT_Z + 0.0002], null, () => m.cyl(0.0010, 0.0004, 12, 0)));
}

/** The finned block. */
function grille(m: Mesher): void {
  // Its core, dark at the bottom of the grooves.
  m.use(CORE_COAT);
  m.side(outline([[27.5, 84.5], [399, 84.5], [399, 126], [27.5, 126]]), CORE * 2, { bevel: 0.0008 });
  // The keel: chamfered along its foot, drawn up at the nose.
  m.use(FIN_COAT);
  const keel = (k: number, low: number): V3[] => rounded([[0.0150, low, 0.0008], [0.0186, low + 0.0024, 0.0008], [0.0186, Y(125.4), 0.0003]]).map(([x, y]): V3 => [x, y, k]);
  m.loft([keel(Z(27.6), Y(128.4)), keel(Z(30), Y(131.6)), keel(Z(32), Y(132.4)), keel(Z(34), Y(132.4)), keel(Z(394), Y(132.4)), keel(Z(395), Y(132.2))], { capStart: true, capEnd: true, edge: i => (i < 8 || i >= 16 ? 1 : 0) });
  // Four fins, one plate each from side to side, 6 mm proud of the face.
  for (const y of FINS) m.side(outline([[17, y + FIN_H, 0.9], [368, y + FIN_H], [368, y - FIN_H], [17, y - FIN_H, 0.9]]), FIN * 2, { bevel: 0.0007 });
  // The solid heel they run into, stepped where it meets the frame.
  m.side(outline([[366, 84.3], [396, 84.3, 1.5], [399, 88, 1.5], [399, 121, 1.5], [395, 125.6, 1.5], [366, 125.6]]), FIN * 2, { bevel: 0.0012 });
  m.mirror(() => {
    screwX(m, FIN, Y(94), Z(385), 1, 0.0024, CONTROL);
    screwX(m, FIN, Y(115), Z(385), 1, 0.0024, CONTROL);
    m.use(BLACK);
    m.at([FIN + 0.0001, Y(104.5), Z(374)], null, () => m.box(0.0004, 40 * 0.000622, 0.0007, 0));
  });
  // Cross bolts deep in the grooves.
  m.use(CONTROL);
  m.mirror(() => {
    for (const x of [60, 150, 240, 330]) for (const y of [92.4, 115.2]) m.at([CORE + 0.0004, Y(y), Z(x)], [0, Math.PI / 2, 0], () => m.cyl(0.0019, 0.0012, 10, 0.0003));
  });

  // The visor: a black slit in the second gap, the lamp behind it.
  const slit = Y((FINS[1] + FINS[2]) / 2);
  m.use(BLACK);
  m.at([0, slit, FACE - 0.0004], null, () => m.box(0.0290, 0.0038, 0.0008, 0));
  m.glow('eye', () => m.at([0, slit, FACE - 0.0010], null, () => m.box(0.0230, 0.0012, 0.0005, 0)));
}

/** The barrel: its thick crowned end out of the face, and its length seen in the ports, over the slide and in the open joint. */
export function barrel(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(BARREL);
    m.lathe([[0.0078, Z(478), 0], [0.0078, Z(31), 0], [0.0098, Z(31), 0], [0.0098, Z(25.4)], [0.0084, Z(24.6)], [0.0084, MUZZLE + 0.0012], [0.0074, MUZZLE], [0.0054, MUZZLE + 0.0004], [0.0046, MUZZLE + 0.0016, 0]], 28, { chamfer: 0.0004 });
    m.use(BLACK);
    m.lathe([[0.0047, MUZZLE + 0.0014, 0], [0.0045, MUZZLE + 0.028, 0], [0, MUZZLE + 0.029, 0]], 16, { chamfer: 0 });
    // Three fine rings on the stub.
    for (const x of [13, 16, 19]) m.at([0, 0, Z(x)], null, () => m.lathe([[0.00845, 0.0003, 0], [0.00845, -0.0003, 0]], 28, { chamfer: 0 }));
  });
  // The chamber block under the slide's open top, in bright steel, and the spring's rod in the joint.
  m.use(STEEL);
  m.at([0, (Y(44.5) + Y(70)) / 2, (Z(446) + Z(491)) / 2], null, () => m.box(0.0186, Y(44.5) - Y(70), Z(491) - Z(446), 0.0012, 0.0030));
  m.at([0, BORE - 0.0128, Z(300)], null, () => m.cyl(0.0028, 0.050, 12));
}

export function housing(m: Mesher): void {
  slabs(m);
  sightRib(m);
  grille(m);
}
