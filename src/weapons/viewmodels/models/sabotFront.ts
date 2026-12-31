/**
 * The front of the Sabot: the cut-open shroud, the fluted barrel that slides back into it on every shot, its muzzle devices, the
 * accelerator coils (`sabotCoil`) and the bipod (`sabotBipod`).
 */
import type { Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect, slot, type V2 } from '../kit/shapes';
import { coil, hexX, knurl, screwX } from '../kit/details';
import {
  BIG_BRAKE_LEN, BLACK, BORE, BRAKE_LEN, CAN_LEN, COAT, COAT_DARK, COPPER, FLUTED, OXIDE, OXIDE_DEEP, POLY, SHROUD_FRONT, SHROUD_HALF, STEEL_RAW, TIP, UPPER_FRONT, rounded,
} from './sabotParts';

const LOW = 0.0385, HIGH = 0.0675;

/** Two cut plates and two folded caps round open air, so the barrel and its spring are really seen in there. */
export function shroud(m: Mesher): void {
  const z0 = UPPER_FRONT + 0.0020, z1 = SHROUD_FRONT;
  const cut = (i: number): V2[] => {
    const z = -0.2660 - i * 0.0500;
    return poly([[z, LOW + 0.0060], [z - 0.0130, HIGH - 0.0060], [z - 0.0390, HIGH - 0.0060], [z - 0.0260, LOW + 0.0060]], 0.0030, 4);
  };
  m.use(COAT);
  m.mirror(() => m.at([SHROUD_HALF, 0, 0], null, () => m.side(poly([
    [z0, LOW, 0.001], [z0, HIGH, 0.001], [z1 + 0.0120, HIGH, 0.003], [z1, HIGH - 0.0090, 0.003], [z1, LOW + 0.0070, 0.003], [z1 + 0.0100, LOW, 0.003],
  ], 0.001, 4), 0.0032, { bevel: 0.0010, holes: Array.from({ length: 6 }, (_, i) => cut(i)) })));
  // The caps: one folded sheet over the top, one under, tapering away at the nose.
  const w = SHROUD_HALF + 0.0016;
  const cap = (s: 1 | -1, y: number, rise: number): V2[] => {
    const p: V2[] = [[-w, y], [-0.0112, y + s * rise], [0.0112, y + s * rise], [w, y], [w - 0.0034, y - s * 0.0010], [0.0098, y + s * (rise - 0.0032)], [-0.0098, y + s * (rise - 0.0032)], [-w + 0.0034, y - s * 0.0010]];
    return s > 0 ? p.reverse() : p;
  };
  m.use(OXIDE);
  m.at([0, 0, (z0 + z1) / 2 + 0.0030], null, () => {
    m.front(cap(1, HIGH, 0.0110), z0 - z1 - 0.0060, { bevel: 0.0007 });
    m.front(cap(-1, LOW, 0.0110), z0 - z1 - 0.0060, { bevel: 0.0007 });
  });
  // The deck over it: a low spine with dark cuts between its lands; under it, ribs for the hand.
  m.use(OXIDE_DEEP);
  for (let i = 0; i < 9; i++) m.at([0, HIGH + 0.0116, -0.2620 - i * 0.0330], null, () => m.box(0.0130, 0.0024, 0.0220, 0.0009, 0.0020));
  m.use(POLY);
  for (let i = 0; i < 13; i++) m.at([0, LOW - 0.0114, -0.2900 - i * 0.0130], null, () => m.box(0.0210, 0.0030, 0.0076, 0.0010, 0.0020));
  // The nose ring the barrel runs in.
  m.use(OXIDE);
  m.at([0, 0, z1 + 0.0050], null, () => m.front(rounded([[0.0108, LOW - 0.0100, 0.003], [SHROUD_HALF - 0.0014, LOW + 0.0016, 0.003], [SHROUD_HALF - 0.0014, HIGH - 0.0016, 0.003], [0.0108, HIGH + 0.0098, 0.003]]), 0.0110, { bevel: 0.0014, smooth: 40, holes: [circle(0, BORE, 0.0166, 26)] }));
  m.mirror(() => {
    for (const z of [-0.2440, z1 + 0.0220]) hexX(m, SHROUD_HALF + 0.0016, (LOW + HIGH) / 2, z, 1, 0.0028);
    for (const z of [-0.2440, z1 + 0.0300]) screwX(m, SHROUD_HALF + 0.0014, HIGH - 0.0050, z, 1, 0.0018);
  });
  // The lug the bipod hangs from: there with or without it.
  m.at([0, LOW - 0.0140, z1 + 0.0360], null, () => m.box(0.0190, 0.0080, 0.0260, 0.0014, 0.0030));
}

/** One arrowhead brake with its back at `z`: `n` swept wings on a collar, a plate over and under, open to the sides. */
function arrowhead(m: Mesher, z: number, n: number, half: number, tall: number, length: number): void {
  const pitch = (length - 0.0240) / n;
  m.use(OXIDE);
  m.lathe([[0.0110, z + 0.0160, 0], [0.0166, z + 0.0140], [0.0176, z + 0.0080], [0.0176, z - 0.0080], [0.0120, z - 0.0140, 0]], 26, { chamfer: 0.0010 });
  // Each wing: a chevron seen from above, its tips swept back at the shooter, the bore clear through it.
  for (let i = 0; i < n; i++) {
    const at = z - 0.0220 - i * pitch, w = half * (1 - i * 0.09), lean = pitch * 0.62;
    m.use(i === n - 1 ? OXIDE : OXIDE_DEEP);
    m.mirror(() => m.at([0, BORE * 0, 0], null, () => m.top(poly([
      [0.0098, at + 0.0030], [w - 0.0030, at + lean, 0.001], [w, at + lean - 0.0070, 0.002], [0.0098, at - 0.0080],
    ], 0.0010, 3), tall - 0.0060, { bevel: 0.0008 })));
    m.use(BLACK);
    m.at([0, 0, at - 0.0020], null, () => m.pipe(0.0112, 0.0082, 0.0080, 20));
  }
  // The plates, outlined as the arrowhead they close.
  const back = z - 0.0130, front = z - length;
  const outline = poly([
    [-half * 0.44, back], [-half * 0.96, back + 0.0030, 0.002], [-half, back - pitch * 0.42, 0.003], [-half * 0.90, back - pitch * 0.42 - 0.003, 0.002], [-half * 0.74, front + 0.0060, 0.004], [-half * 0.50, front, 0.003],
    [half * 0.50, front, 0.003], [half * 0.74, front + 0.0060, 0.004], [half * 0.90, back - pitch * 0.42 - 0.003, 0.002], [half, back - pitch * 0.42, 0.003], [half * 0.96, back + 0.0030, 0.002], [half * 0.44, back],
  ], 0.0015, 4);
  m.use(OXIDE);
  for (const s of [-1, 1]) m.at([0, s * (tall / 2 - 0.0020), 0], null, () => m.top(outline, 0.0044, { bevel: 0.0012 }));
  m.at([0, 0, front + 0.0050], null, () => m.front(rect(-half * 0.52, -tall / 2 + 0.0010, half * 0.52, tall / 2 - 0.0010, 0.0040, 4), 0.0100, { bevel: 0.0018, holes: [circle(0, 0, 0.0088, 24)] }));
  m.use(STEEL_RAW);
  m.mirror(() => { for (let i = 0; i < n; i++) m.at([half * 0.62, tall / 2 + 0.0002, z - 0.0260 - i * pitch * 0.9], [-Math.PI / 2, 0, 0], () => m.cyl(0.0024, 0.0010, 10, 0.0003)); });
}

export function barrel(m: Mesher): void {
  m.part('barrel', [0, BORE, 0], () => {
    // Inside the shroud: a plain tube with bright rings, so the run back is seen through the cuts.
    m.use(FLUTED);
    m.lathe([[0.0100, -0.2100, 0], [0.0138, -0.2120], [0.0138, SHROUD_FRONT - 0.0280], [0.0120, SHROUD_FRONT - 0.0290, 0]], 24, { chamfer: 0.0008 });
    m.use(STEEL_RAW);
    for (const z of [-0.2960, -0.3960, -0.4960]) m.at([0, 0, z], null, () => m.cyl(0.0146, 0.0050, 24, 0.0008));
    m.at([0, 0, SHROUD_FRONT - 0.0200], null, () => m.lathe([[0.0130, 0.0060, 0], [0.0160, 0.0050], [0.0160, -0.0050], [0.0130, -0.0060, 0]], 26, { chamfer: 0.0008 }));
    // Bare of the shroud: deep flutes, ending in plain steel for the muzzle.
    const flutes = 8, a0 = SHROUD_FRONT - 0.0270, a1 = TIP + 0.0420;
    m.use(FLUTED);
    m.surface(flutes * 8, 14, (u, v, out) => {
      const a = u * Math.PI * 2, end = Math.min(1, v * 14, (1 - v) * 14);
      const groove = Math.max(0, Math.cos(a * flutes)) ** 0.7 * 0.0024 * end;
      const r = 0.0136 - v * 0.0014 - groove;
      out.set(Math.cos(a) * r, Math.sin(a) * r, a0 + v * (a1 - a0));
    }, { wrapU: true, flip: true });
    m.lathe([[0.0100, a1 + 0.0004, 0], [0.0124, a1, 0], [0.0124, TIP + 0.0020], [0.0100, TIP, 0]], 24, { chamfer: 0.0008 });
    m.part('brakeStd', [0, 0, 0], () => arrowhead(m, TIP + 0.0060, 2, 0.0400, 0.0350, BRAKE_LEN));
    m.part('brakeBig', [0, 0, 0], () => arrowhead(m, TIP + 0.0060, 3, 0.0540, 0.0450, BIG_BRAKE_LEN));
    m.part('can', [0, 0, 0], () => can(m));
    m.part('coils', [0, 0, 0], () => coils(m));
    m.at([0, -BORE, 0], null, () => saddle(m));
  });
  // The spring round it, in the shroud: squeezed as the barrel comes back.
  m.part('spring', [0, BORE, UPPER_FRONT], () => m.at([0, 0, -0.1600], null, () => coil(m, 0.0164, 0.0013, 0.3000, 15, STEEL_RAW)));
}

/** Where the saddle sits with the barrel home. */
const SADDLE_Z = -0.5260;

/**
 * The barrel's saddle: a bright steel hood over the shroud's nose, fixed to the barrel through the deck. Seen from behind the gun the
 * barrel's own run is all depth; this is what the shooter sees fly at him and back.
 */
function saddle(m: Mesher): void {
  const w = SHROUD_HALF + 0.0050, foot = HIGH - 0.0120, brow = HIGH + 0.0020, top = HIGH + 0.0176;
  const hood = poly([
    [w, foot, 0.001], [w, brow, 0.004], [0.0126, top, 0.004], [-0.0126, top, 0.004], [-w, brow, 0.004], [-w, foot, 0.001],
    [-w + 0.0028, foot], [-w + 0.0028, brow - 0.0010, 0.002], [-0.0116, top - 0.0030, 0.002], [0.0116, top - 0.0030, 0.002], [w - 0.0028, brow - 0.0010, 0.002], [w - 0.0028, foot],
  ], 0.0006, 4);
  m.use(STEEL_RAW);
  m.at([0, 0, SADDLE_Z], null, () => m.front(hood, 0.0460, { bevel: 0.0010, smooth: 40 }));
  // Four cuts across its back, and the two pins that hold it to the barrel.
  m.use(OXIDE_DEEP);
  for (let i = 0; i < 4; i++) m.at([0, top + 0.0001, SADDLE_Z - 0.0135 + i * 0.0090], null, () => m.box(0.0200, 0.0012, 0.0034, 0.0004));
  m.mirror(() => { for (const s of [-1, 1]) hexX(m, w, HIGH - 0.0060, SADDLE_Z + s * 0.0130, 1, 0.0026); });
}

/** The suppressor: long, flat-sided, a scorched steel nose and a worn cloth wrap held by two bands. */
function can(m: Mesher): void {
  const z = TIP + 0.0180, end = TIP - CAN_LEN;
  m.use(OXIDE);
  m.lathe([[0.0110, z, 0], [0.0190, z - 0.0020], [0.0250, z - 0.0180], [0.0250, z - 0.0400, 0]], 30, { chamfer: 0.0012 });
  const body = rounded([[0.0110, -0.0255, 0.006], [0.0255, -0.0110, 0.006], [0.0255, 0.0110, 0.006], [0.0110, 0.0255, 0.006]]);
  m.at([0, 0, (z - 0.0300 + end + 0.0180) / 2], null, () => m.front(body, z - 0.0300 - end - 0.0180, { bevel: 0.0020, smooth: 40 }));
  m.use(COAT_DARK);
  const wrap = rounded([[0.0116, -0.0272, 0.006], [0.0272, -0.0116, 0.006], [0.0272, 0.0116, 0.006], [0.0116, 0.0272, 0.006]]);
  m.at([0, 0, z - 0.1340], null, () => m.front(wrap, 0.1560, { bevel: 0.0018, smooth: 40 }));
  m.use(OXIDE_DEEP);
  const band = rounded([[0.0120, -0.0282, 0.006], [0.0282, -0.0120, 0.006], [0.0282, 0.0120, 0.006], [0.0120, 0.0282, 0.006]]);
  for (const dz of [-0.0660, -0.1340, -0.2020]) m.at([0, 0, z + dz], null, () => m.front(band, 0.0090, { bevel: 0.0014, smooth: 40 }));
  m.mirror(() => { for (const dz of [-0.0660, -0.1340, -0.2020]) hexX(m, 0.0282, 0, z + dz, 1, 0.0026); });
  m.use(STEEL_RAW);
  m.lathe([[0.0120, end + 0.0220, 0], [0.0236, end + 0.0200], [0.0236, end + 0.0040], [0.0200, end], [0.0092, end], [0.0084, end + 0.0080, 0]], 30, { chamfer: 0.0014 });
  m.use(BLACK);
  m.at([0, 0, end + 0.0070], null, () => m.cyl(0.0090, 0.0010, 20, 0));
  for (let i = 0; i < 6; i++) m.at([Math.cos(i * Math.PI / 3) * 0.0152, Math.sin(i * Math.PI / 3) * 0.0152, end + 0.0002], null, () => m.cyl(0.0022, 0.0010, 10, 0));
}

/** Where each accelerator stage sits on the barrel, breech to muzzle. */
export const STAGES = [-0.7240, -0.7960, -0.8680] as const;

/** The accelerator: three wound stages round the bare barrel, tied by rails, a capacitor each and one heavy cable home. */
function coils(m: Mesher): void {
  STAGES.forEach((z, i) => m.at([0, 0, z], null, () => {
    m.use(OXIDE);
    for (const s of [-1, 1]) m.at([0, 0, s * 0.0260], null, () => m.front(rounded([[0.0140, -0.0300, 0.005], [0.0300, -0.0130, 0.005], [0.0300, 0.0130, 0.005], [0.0140, 0.0300, 0.005]]), 0.0080, { bevel: 0.0014, smooth: 40, holes: [circle(0, 0, 0.0140, 22)] }));
    // Real windings: a dozen turns of copper, side by side.
    m.use(COPPER);
    m.lathe(Array.from({ length: 23 }, (_, k): [number, number, number] => [k % 2 ? 0.0246 : 0.0232, 0.0215 - k * 0.00195, 0]), 26, { chamfer: 0 });
    m.use(BLACK);
    m.lathe([[0.0140, 0.0220, 0], [0.0222, 0.0220], [0.0222, -0.0220], [0.0140, -0.0220, 0]], 20);
    m.glow(`coil${i}`, () => { for (const s of [-1, 1]) m.at([0, 0, s * 0.0214], null, () => m.pipe(0.0258, 0.0236, 0.0011, 30)); });
    // Its capacitor, slung under.
    m.at([0, -0.0370, 0], null, () => {
      m.use(POLY);
      m.cyl(0.0104, 0.0440, 20, 0.0016);
      m.use(STEEL_RAW);
      for (const s of [-1, 1]) m.at([0, 0, s * 0.0214], null, () => m.cyl(0.0108, 0.0032, 20, 0.0006));
    });
  }));
  m.use(OXIDE);
  m.mirror(() => m.at([0.0240, 0.0240, (STAGES[0] + STAGES[2]) / 2], [0, 0, Math.PI / 4], () => m.box(0.0080, 0.0050, 0.1900, 0.0014)));
  m.at([0, -0.0300, (STAGES[0] + STAGES[2]) / 2], null, () => m.box(0.0100, 0.0060, 0.1900, 0.0012));
  m.use(POLY);
  const cable: V3[] = [[-0.0120, -0.0360, STAGES[0] + 0.0220], [-0.0170, -0.0380, STAGES[0] + 0.0440], [-0.0150, -0.0330, SHROUD_FRONT - 0.0100], [-0.0110, -0.0290, SHROUD_FRONT + 0.0200]];
  m.tube(cable, 0.0040, { seg: 10 });
}

const BIPOD: V3 = [0, LOW - 0.0190, SHROUD_FRONT + 0.0360];
const LEG = 0.2050;

/** Drawn hanging; folded, it lies forward along the barrel. The clip swings it down when the shooter stands still. */
export function bipod(m: Mesher): void {
  m.part('bipod', BIPOD, () => {
    m.use(OXIDE);
    m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0060, 0.0340, 16));
    m.at([0, -0.0110, 0], null, () => m.box(0.0300, 0.0140, 0.0180, 0.0020, 0.0040));
    m.mirror(() => hexX(m, 0.0168, 0, 0, 1, 0.0036));
    for (const s of [1, -1] as const) m.part(s > 0 ? 'legR' : 'legL', [s * 0.0120, -0.0140, 0], () => {
      // A flat drilled leg, a bright sliding foot, a spiked shoe.
      m.use(COAT);
      m.side(poly([[-0.0080, 0.0040, 0.003], [0.0080, 0.0040, 0.003], [0.0062, -LEG * 0.62, 0.002], [-0.0062, -LEG * 0.62, 0.002]], 0.002, 3), 0.0080, { bevel: 0.0012, holes: Array.from({ length: 6 }, (_, i) => circle(0, -0.0180 - i * 0.0180, 0.0036, 12)) });
      m.use(STEEL_RAW);
      m.at([0, -LEG * 0.79, 0], [Math.PI / 2, 0, 0], () => m.cyl(0.0036, LEG * 0.36, 12));
      m.use(OXIDE);
      m.at([0, -LEG * 0.63, 0], [Math.PI / 2, 0, 0], () => knurl(m, 0.0072, 0.0120, OXIDE, 16, 0.0007));
      m.at([0, -LEG, 0], null, () => m.side(poly([[-0.0150, 0.0030, 0.002], [0.0110, 0.0030, 0.002], [0.0140, -0.0060, 0.003], [-0.0110, -0.0060, 0.003], [-0.0190, 0.0010, 0.002]], 0.0015, 3), 0.0150, { bevel: 0.0014 }));
    });
  });
  void slot;
}
