/**
 * The satchel's charges as things you can hold: the demolition block, the two mines, the claymore and the shaped charge. One
 * builder each, used twice: on the first-person hand and the shop's turntable (models/satchel.ts), and, made into one mesh, for
 * the thing lying in the world (ProjectileVisuals `chargeGeometry`). So what is thrown is what was in the hand.
 *
 * Metres, base down (-Y), and what has a front looks along -Z. Origin at the middle of the body.
 */
import * as THREE from 'three';
import type { ChargeKind } from '../../../core/gameplay';
import { bakeAo } from '../kit/ao';
import { F } from '../kit/finishes';
import { layerGeometry, Mesher, type V3 } from '../kit/mesher';
import { rivet, screw } from '../kit/details';
import { poly, type V2 } from '../kit/shapes';

const OLIVE = { color: 0x4b5636, rough: 0.58, metal: 0.06, wear: 0.9 } as const;
const OLIVE_DEEP = { color: 0x343d27, rough: 0.62, metal: 0.06, wear: 0.9 } as const;
const SAND = { color: 0x8a7c58, rough: 0.66, metal: 0.05, wear: 0.9 } as const;
const MYLAR = { color: 0x59603f, rough: 0.36, metal: 0.05, wear: 0.4 } as const;
const YELLOW = { color: 0xd0a326, rough: 0.55, metal: 0.04, wear: 0.8 } as const;
const CORD = { color: 0xc8691c, rough: 0.6, metal: 0, wear: 0 } as const;
const DISH = { color: 0xd07a48, rough: 0.2, metal: 1, wear: 0 } as const;
const PRESSED = { color: 0x5a6440, rough: 0.48, metal: 0.25, wear: 1 } as const;

const CANVAS = { color: 0x525d3e, rough: 0.78, metal: 0.04, wear: 0.9 } as const;
const CANVAS_DARK = { color: 0x3b442c, rough: 0.82, metal: 0.04, wear: 0.9 } as const;
const BLOCK = { color: 0x9b9278, rough: 0.68, metal: 0.04, wear: 0.5 } as const;

/** Points a solid of revolution's axis (local Z, front at -Z) up. */
const up = (m: Mesher, pos: V3, fn: () => void): void => m.at(pos, [Math.PI / 2, 0, 0], fn);

/** Letters five wide and seven high, a row a string: only the ones the charges carry. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
};

/** Each unbroken stroke of `text`, one row at a time, as [middle across, middle up, width] in letter cells, the text centred on 0. */
export function strokes(text: string): [x: number, y: number, w: number][] {
  const out: [number, number, number][] = [];
  const left = -(text.length * 6 - 1) / 2;
  for (let c = 0; c < text.length; c++) {
    const rows = GLYPHS[text[c]!];
    if (!rows) continue;
    for (let y = 0; y < 7; y++) {
      const row = rows[y]!;
      for (let x = 0; x < 5; x++) {
        if (row[x] !== '#') continue;
        let w = 1;
        while (row[x + w] === '#') w++;
        out.push([left + c * 6 + x + w / 2, 3 - y, w]);
        x += w;
      }
    }
  }
  return out;
}

/** The plain satchel: a canvas pouch of two blocks, strapped, with the receiver and its light on top. */
export function buildSatchelPack(m: Mesher): void {
  // Main heavy canvas body: slightly tapered demolition pouch.
  m.use(CANVAS);
  m.box(0.145, 0.095, 0.19, 0.006, 0.008);
  // Reinforced dark canvas bottom & side gussets.
  m.use(CANVAS_DARK);
  m.at([0, -0.044, 0], null, () => m.box(0.148, 0.016, 0.194, 0.004));
  m.at([0, 0.018, 0.088], null, () => m.box(0.142, 0.062, 0.022, 0.004));

  // Twin tan composition explosive bricks peeking out beneath the top canvas flap.
  m.use(BLOCK);
  m.mirror(() => {
    m.at([0.036, 0.044, -0.008], null, () => m.box(0.058, 0.032, 0.155, 0.003));
  });
  // Hazard bands wrapping the explosive bricks.
  m.use(F.yellow);
  m.mirror(() => {
    m.at([0.036, 0.045, -0.048], null, () => m.box(0.06, 0.034, 0.014, 0.001));
  });

  // Heavy webbing straps + steel cinch buckles securing the charge blocks.
  m.use(F.webbing);
  for (const z of [-0.056, 0.048]) {
    m.at([0, 0.006, z], null, () => m.box(0.156, 0.118, 0.024, 0.002));
    m.use(F.steelDark);
    m.at([0.078, 0.014, z], null, () => m.box(0.008, 0.028, 0.028, 0.0014));
    m.at([-0.078, 0.014, z], null, () => m.box(0.008, 0.028, 0.028, 0.0014));
    m.use(F.webbing);
  }
  // Carry handle webbing loop along the right flank for the throwing hand.
  m.at([0.082, -0.006, 0], null, () => m.box(0.012, 0.022, 0.11, 0.002));

  // Top-mounted RF blasting-cap receiver + stub antenna + blinking red armed LED.
  m.at([0, 0.064, -0.006], null, () => {
    m.use(F.anodized);
    m.box(0.052, 0.024, 0.068, 0.002);
    m.use(F.steelDark);
    m.at([0, 0.014, -0.008], [Math.PI / 2, 0, 0], () => m.cyl(0.016, 0.008, 12, 0.001));
    // Twin crimps & detonator lead wires into the explosive bricks.
    m.use(F.copper);
    m.mirror(() => {
      m.at([0.028, -0.004, -0.01], [0, 0, Math.PI / 2], () => m.cyl(0.003, 0.016, 8, 0.0004));
    });
    // Short RF receiver whip antenna.
    m.use(F.black);
    m.at([-0.016, 0.028, 0.022], [Math.PI / 2, 0, 0], () => m.cyl(0.0022, 0.042, 8, 0.0004));
    // Hazard stencil on the blasting-cap module.
    m.at([0, 0.0126, 0.018], [-Math.PI / 2, 0, 0], () => m.decal('hazard', 0.042, 0.012, 0xf0c428));
    // Blinking red armed beacon LED.
    m.glow('packLed', () => m.at([0, 0.019, -0.008], [Math.PI / 2, 0, 0], () => m.cyl(0.0085, 0.006, 12, 0)));
  });
}

/** Six long blocks of plastic explosive in foil, two straps round them, a cap in every one, and the receiver on top. */
export function buildDemo(m: Mesher): void {
  const x = 0.0515, y = 0.047;
  for (const row of [0, 1]) for (const col of [-1, 0, 1]) {
    const at: V3 = [col * x, (row - 0.5) * y, 0];
    m.use(MYLAR);
    m.at(at, null, () => m.box(0.049, 0.0445, 0.232, 0.0055, 0.0075));
    // The foil is folded over and pinched at both ends.
    m.use(OLIVE_DEEP);
    for (const e of [-1, 1]) m.at([at[0], at[1], e * 0.1165], null, () => m.box(0.03, 0.026, 0.004, 0.0014));
    m.use(YELLOW);
    m.at([at[0], at[1], -0.067], null, () => m.box(0.0502, 0.0457, 0.011, 0.0055, 0.0075));
    m.at([at[0], at[1], -0.05], null, () => m.box(0.0498, 0.0453, 0.004, 0.0055, 0.0075));
  }
  m.use(F.webbing);
  for (const z of [-0.022, 0.072]) {
    m.at([0, 0, z], null, () => m.box(0.163, 0.1, 0.026, 0.004, 0.008));
    m.use(F.steelDark);
    m.at([0.05, 0.0515, z], null, () => m.box(0.034, 0.005, 0.033, 0.0014));
    m.use(F.steel);
    m.at([0.05, 0.0545, z], null, () => m.box(0.02, 0.003, 0.009, 0.001));
    m.use(F.webbing);
  }
  // The receiver, and the orange cord that runs from it to a cap in the end of every block.
  m.at([-0.012, 0.062, 0.022], null, () => {
    m.use(F.polymerStipple);
    m.box(0.07, 0.03, 0.056, 0.003, 0.004);
    m.use(F.polymerGrey);
    m.at([0, 0.0155, 0], null, () => m.box(0.058, 0.003, 0.044, 0.001));
    m.use(F.black);
    up(m, [-0.026, 0.045, 0.018], () => m.cyl(0.0024, 0.07, 8, 0.0006));
    m.use(F.steelDark);
    up(m, [0.012, 0.018, -0.006], () => m.cyl(0.0115, 0.006, 16, 0.001));
    m.glow('packLed', () => up(m, [0.012, 0.0215, -0.006], () => m.cyl(0.0075, 0.005, 14, 0)));
    for (const [sx, sz] of [[-0.024, -0.018], [0.026, -0.018], [0.026, 0.018]] as const) up(m, [sx, 0.017, sz], () => screw(m, 0.0024));
  });
  m.use(CORD);
  for (const col of [-1, 0, 1]) {
    m.tube([[-0.012 + col * 0.018, 0.058, -0.004], [col * 0.034, 0.06, -0.05], [col * x, 0.049, -0.1], [col * x, 0.03, -0.128], [col * x, 0.023, -0.116]], 0.0031, { seg: 7 });
    m.tube([[col * x, 0.03, -0.127], [col * x + 0.006, 0.004, -0.13], [col * x, -0.02, -0.126], [col * x, -0.0235, -0.115]], 0.0031, { seg: 7 });
    m.use(F.copper);
    for (const row of [0, 1]) m.at([col * x, (row - 0.5) * y, -0.1195], null, () => m.cyl(0.0048, 0.008, 10, 0.0008));
    m.use(CORD);
  }
}

/** A round pressed-steel can with a rubber-lipped plate on top and the fuze in the middle of it. */
export function buildMine(m: Mesher): void {
  m.use(PRESSED);
  up(m, [0, 0, 0], () => m.lathe([[0, 0.026], [0.054, 0.026, 0.004], [0.066, 0.017, 0.003], [0.067, 0.004], [0.0635, 0.001], [0.0635, -0.005], [0.067, -0.008], [0.0655, -0.017, 0.003], [0.058, -0.021], [0, -0.021]], 44));
  // Ribs pressed into the side of the can.
  m.use(OLIVE_DEEP);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    m.at([Math.sin(a) * 0.0655, 0.0055, Math.cos(a) * 0.0655], [0, a, 0], () => m.box(0.007, 0.013, 0.006, 0.0018));
  }
  m.use(F.rubber);
  up(m, [0, 0, 0], () => m.lathe([[0.047, -0.019], [0.0565, -0.019], [0.0565, -0.0245, 0.002], [0.047, -0.0265, 0.002]], 40));
  // The pressure plate, a cross pressed in it, standing clear of the rim: the part that is trodden on.
  m.use(OLIVE);
  up(m, [0, 0, 0], () => m.lathe([[0, -0.02], [0.0465, -0.02], [0.0465, -0.0285, 0.0022], [0.034, -0.031, 0.002], [0, -0.031]], 40));
  m.use(OLIVE_DEEP);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    m.at([Math.sin(a) * 0.027, 0.0315, Math.cos(a) * 0.027], [0, a, 0], () => m.box(0.0085, 0.0035, 0.027, 0.0016));
  }
  m.use(YELLOW);
  up(m, [0, 0, 0], () => m.lathe([[0.0385, -0.0288], [0.0425, -0.0288], [0.0425, -0.0299, 0.0003], [0.0385, -0.0306, 0.0003]], 40));
  m.use(F.steelDark);
  up(m, [0, 0.0325, 0], () => { m.lathe([[0, 0.004], [0.0125, 0.004], [0.0125, -0.0035, 0.0014], [0.009, -0.0055], [0, -0.0055]], 6); });
  m.glow('packLed', () => up(m, [0, 0.039, 0], () => m.cyl(0.0042, 0.003, 12, 0)));
  // The safety pin's ring, on its lug at the side.
  m.use(F.steelDark);
  m.at([-0.066, 0.012, 0.012], null, () => m.box(0.012, 0.011, 0.012, 0.0014));
  m.use(F.steel);
  const ring: V3[] = Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return [-0.081 + Math.cos(a) * 0.0105, 0.012, 0.012 + Math.sin(a) * 0.0105]; });
  m.tube(ring, 0.0011, { closed: true, seg: 6, samples: 26 });
}

/** Radius the claymore's face is curved to, half its spread, its height, and how far its middle stands in front of the origin. */
const CLAY = { r: 0.21, half: 0.535, height: 0.092, thick: 0.03, front: 0.018 } as const;

/** A claymore mine: a curved plastic plate on two pairs of scissor legs, a slot sight and two cap wells on top, its front marked. */
export function buildClaymore(m: Mesher): void {
  const { r, half, height, thick, front } = CLAY;
  const arc = (rad: number, from: number, to: number): V2[] => Array.from({ length: 15 }, (_, i) => {
    const t = from + ((to - from) * i) / 14;
    return [Math.sin(t) * rad, r - Math.cos(t) * rad - front] as const;
  });
  m.use(OLIVE);
  m.top([...arc(r, -half, half), ...arc(r - thick, half, -half)], height, { bevel: 0.0034 });
  // A lip all round the face, as the moulding has, and a step in the back.
  m.use(OLIVE_DEEP);
  for (const y of [-1, 1]) m.at([0, y * (height / 2 - 0.004), 0], null, () => m.top([...arc(r + 0.0026, -half - 0.004, half + 0.004), ...arc(r - 0.004, half + 0.004, -half - 0.004)], 0.0055, { bevel: 0.0012 }));
  m.at([0, 0, 0], null, () => m.top([...arc(r - thick + 0.002, -half * 0.72, half * 0.72), ...arc(r - thick - 0.006, half * 0.72, -half * 0.72)], height * 0.7, { bevel: 0.002 }));

  /** One stroke of a raised letter on the face (`out` 1) or the back (-1), `t` round the curve. */
  const mark = (text: string, y: number, cell: number, out: 1 | -1): void => {
    const rad = out > 0 ? r : r - thick - 0.006;
    for (const [sx, sy, w] of strokes(text)) {
      // From the front the text runs the other way across the plate.
      const t = (-out * sx * cell) / rad;
      m.at([Math.sin(t) * rad, y + sy * cell, r - Math.cos(t) * rad - front], [0, -t, 0], () => m.box(w * cell, cell * 1.04, 0.0024, 0));
    }
  };
  m.use(SAND);
  mark('FRONT', 0.0185, 0.0031, 1);
  mark('TOWARD ENEMY', -0.0145, 0.0026, 1);
  mark('BACK', -0.0165, 0.0036, -1);

  // On top: the slot sight between the two cap wells, and the caps' wires going off behind.
  m.use(OLIVE_DEEP);
  m.at([0, height / 2 + 0.006, -0.002], null, () => {
    for (const s of [-1, 1]) m.at([s * 0.0085, 0, 0], null, () => m.box(0.007, 0.013, 0.024, 0.0014));
    m.at([0, -0.005, 0], null, () => m.box(0.024, 0.004, 0.024, 0.001));
  });
  for (const s of [-1, 1]) {
    const x = s * 0.05, z = 0.0085;
    m.use(F.polymer);
    up(m, [x, height / 2 + 0.008, z], () => m.lathe([[0, 0.01], [0.0085, 0.01], [0.0085, -0.003, 0.001], [0.0062, -0.007], [0, -0.007]], 6));
    m.use(F.copper);
    up(m, [x, height / 2 + 0.0185, z], () => m.cyl(0.0034, 0.012, 10, 0.0006));
    m.use(F.rubber);
    m.tube([[x, height / 2 + 0.024, z], [x * 0.9, height / 2 + 0.037, z + 0.016], [x * 0.55, height / 2 + 0.02, z + 0.034], [s * 0.012, height / 2 - 0.016, z + 0.036]], 0.0017, { seg: 6 });
  }
  // The little eye that watches for them, under the wires on the back.
  m.use(F.anodized);
  m.at([0, height / 2 - 0.022, 0.028], null, () => m.box(0.036, 0.022, 0.017, 0.0022));
  m.glow('packLed', () => m.at([0, height / 2 - 0.022, 0.0372], null, () => m.cyl(0.0042, 0.003, 12, 0)));

  // Two pairs of legs, each a flat steel A hinged under the ends of the plate.
  for (const s of [-1, 1]) {
    const x = Math.sin(half * 0.62) * (r - thick / 2) * s, z = r - Math.cos(half * 0.62) * (r - thick / 2) - front;
    m.use(F.steelDark);
    m.at([x, -height / 2 - 0.003, z], null, () => m.box(0.014, 0.01, 0.016, 0.0016));
    m.at([x + s * 0.0075, -height / 2 - 0.003, z], [0, Math.PI / 2, 0], () => rivet(m, 0.0028));
    m.use(PRESSED);
    for (const f of [-1, 1]) {
      m.at([x, -height / 2 - 0.004, z], [f * 0.52, 0, s * 0.1], () => m.at([0, -0.033, 0], null, () => m.box(0.0075, 0.066, 0.0032, 0.001)));
    }
  }
}

/** A steel can with a dish of polished copper in its mouth, three clamp feet under it and an eye on its rim. The mouth is up. */
export function buildShaped(m: Mesher): void {
  m.use(F.parkerized);
  up(m, [0, 0, 0], () => m.lathe([[0, 0.041], [0.05, 0.041, 0.003], [0.056, 0.034, 0.002], [0.056, -0.03, 0.001], [0.0625, -0.036, 0.0014], [0.0625, -0.046, 0.0018], [0.0535, -0.046, 0.001], [0.0535, -0.034]], 44));
  // The liner: a shallow bowl of copper, deep enough to catch the light all the way down.
  m.use(DISH);
  m.surface(40, 10, (u, v, out) => {
    const a = u * Math.PI * 2, q = 1 - v;
    out.set(Math.cos(a) * 0.0538 * q, 0.012 + 0.027 * q ** 1.9, Math.sin(a) * 0.0538 * q);
  }, { wrapU: true });
  m.surface(40, 10, (u, v, out) => {
    const a = u * Math.PI * 2, q = 1 - v;
    out.set(Math.cos(a) * 0.0538 * q, 0.0119 + 0.027 * q ** 1.9, Math.sin(a) * 0.0538 * q);
  }, { wrapU: true, flip: true });
  m.use(F.copper);
  up(m, [0, 0, 0], () => m.lathe([[0.0535, -0.036], [0.0565, -0.0455], [0.0545, -0.0475, 0.0006], [0.052, -0.0385]], 44));
  // Bands round the can, a yellow one between two plain.
  m.use(F.steelDark);
  for (const y of [-0.024, 0.022]) up(m, [0, y, 0], () => m.lathe([[0.0555, 0.004], [0.0585, 0.004, 0.0008], [0.0585, -0.004, 0.0008], [0.0555, -0.004]], 44));
  m.use(YELLOW);
  up(m, [0, 0, 0], () => m.lathe([[0.0555, 0.0065], [0.0568, 0.0065, 0.0003], [0.0568, -0.0065, 0.0003], [0.0555, -0.0065]], 44));
  // Clamp feet with rubber pads.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    m.at([Math.sin(a) * 0.056, -0.034, Math.cos(a) * 0.056], [0, a, 0], () => {
      m.use(F.steel);
      m.side(poly([[-0.006, 0.02], [0.003, 0.02], [0.024, -0.004], [0.024, -0.01], [-0.006, -0.01]], 0.0018), 0.018, { bevel: 0.0014 });
      m.use(F.rubber);
      m.at([0, -0.0115, 0.013], null, () => m.box(0.02, 0.005, 0.02, 0.0016));
    });
  }
  // The eye that draws the beam, bolted to the rim, and its lead down into the back of the can.
  m.at([-0.052, 0.024, 0.036], [0, -0.95, 0], () => {
    m.use(F.anodized);
    m.box(0.026, 0.05, 0.022, 0.0026);
    m.use(F.steelDark);
    up(m, [0, 0.0265, 0], () => m.pipe(0.0085, 0.0062, 0.008, 16));
    m.glow('packLed', () => up(m, [0, 0.0265, 0], () => m.cyl(0.006, 0.0045, 14, 0)));
    m.at([0, 0.008, 0.0115], null, () => screw(m, 0.0022));
    m.at([0, -0.014, 0.0115], null, () => screw(m, 0.0022));
  });
  m.use(CORD);
  m.tube([[-0.054, -0.002, 0.042], [-0.052, -0.018, 0.05], [-0.036, -0.03, 0.053], [-0.016, -0.034, 0.053]], 0.0024, { seg: 7 });
}

/** A wide steel pan with a spider plate on top: two hands' worth of mine, held here by its carrying handle. */
export function buildTankMine(m: Mesher): void {
  m.use(PRESSED);
  up(m, [0, 0, 0], () => m.lathe([[0, 0.033], [0.088, 0.033, 0.004], [0.106, 0.018, 0.004], [0.108, 0, 0.002], [0.106, -0.01, 0.002], [0.098, -0.0215, 0.003], [0.078, -0.026, 0.002], [0, -0.026]], 56));
  // The rolled seam round its waist.
  m.use(OLIVE_DEEP);
  up(m, [0, 0.0015, 0], () => m.lathe([[0.105, 0.0045], [0.1105, 0.003, 0.0012], [0.1105, -0.003, 0.0012], [0.105, -0.0045]], 56));
  // The pressure plate and its six pressed arms.
  m.use(OLIVE);
  up(m, [0, 0, 0], () => m.lathe([[0.0, -0.024], [0.07, -0.024], [0.07, -0.0345, 0.0025], [0.055, -0.0385, 0.002], [0.03, -0.0385, 0.001], [0.027, -0.036], [0, -0.036]], 48));
  m.use(OLIVE_DEEP);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    m.at([Math.sin(a) * 0.05, 0.0385, Math.cos(a) * 0.05], [0, a, 0], () => m.box(0.013, 0.0045, 0.031, 0.0021));
  }
  m.use(YELLOW);
  up(m, [0, 0, 0], () => m.lathe([[0.083, -0.0255], [0.089, -0.0242], [0.0888, -0.0256, 0.0003], [0.0828, -0.0268, 0.0003]], 56));
  // The fuze well's plug, with the bar it is turned by, and its light.
  m.use(F.steelDark);
  up(m, [0, 0.037, 0], () => m.lathe([[0, 0.004], [0.022, 0.004], [0.022, -0.004, 0.0014], [0.018, -0.0065], [0, -0.0065]], 24));
  m.use(F.steel);
  m.at([0, 0.0455, 0], null, () => m.box(0.03, 0.005, 0.0075, 0.0014));
  m.glow('packLed', () => up(m, [0, 0.0415, 0.0125], () => m.cyl(0.004, 0.006, 12, 0)));
  // Its handle at the side, on two lugs.
  m.use(F.steelDark);
  for (const s of [-1, 1]) m.at([0.1085, 0.0015, s * 0.034], null, () => m.box(0.012, 0.013, 0.012, 0.0016));
  m.use(F.steel);
  m.tube([[0.112, 0.0015, -0.034], [0.126, -0.004, -0.031], [0.133, -0.0065, -0.012], [0.133, -0.0065, 0.012], [0.126, -0.004, 0.031], [0.112, 0.0015, 0.034]], 0.0034, { seg: 9 });
}

/** Two old artillery shells taped side by side, a battery and a telephone taped on top of them, and too much wire. */
export function buildIed(m: Mesher): void {
  const TAPE = { color: 0x7f858a, rough: 0.42, metal: 0.2, wear: 0.2 } as const;
  const RUST = { color: 0x6b4a33, rough: 0.72, metal: 0.45, wear: 1 } as const;
  const SHELL = { color: 0x4d5238, rough: 0.6, metal: 0.3, wear: 1 } as const;
  for (const s of [-1, 1]) {
    // One points each way, as they fit.
    m.at([s * 0.0385, 0, 0], [0, s > 0 ? Math.PI : 0, 0], () => {
      m.use(s > 0 ? RUST : SHELL);
      m.lathe([[0, 0.118], [0.03, 0.118, 0.003], [0.034, 0.108, 0.002], [0.0375, 0.09], [0.0375, -0.02], [0.0352, -0.056], [0.0285, -0.092], [0.0185, -0.122], [0.0165, -0.128], [0, -0.128]], 32);
      m.use(F.copper);
      m.lathe([[0.037, 0.084], [0.039, 0.082, 0.0008], [0.039, 0.07, 0.0008], [0.037, 0.068]], 32);
      m.use(F.brass);
      m.lathe([[0.0165, -0.126], [0.0165, -0.134, 0.001], [0.0115, -0.147, 0.001], [0.005, -0.152], [0, -0.152]], 20);
      m.use(YELLOW);
      m.lathe([[0.0373, 0.006], [0.0378, 0.006, 0], [0.0376, -0.004, 0], [0.0371, -0.004]], 32);
    });
  }
  // Tape: three turns round both, never quite straight.
  m.use(TAPE);
  for (const [z, tilt, w] of [[0.045, 0.05, 0.034], [-0.012, -0.045, 0.03], [-0.036, 0.03, 0.022]] as const) m.at([0, 0, z], [0, tilt, tilt * 0.4], () => {
    m.box(0.1555, 0.0785, w, 0.0016, 0.036);
  });
  // The telephone that will be rung, face up under its own strip of tape, its little screen lit.
  m.at([0.016, 0.0465, 0.012], [0, 0.14, 0], () => {
    m.use(F.polymer);
    m.box(0.043, 0.0155, 0.088, 0.003, 0.005);
    m.use(F.polymerGrey);
    m.at([0, 0.0082, 0.02], null, () => m.box(0.034, 0.002, 0.036, 0.0006));
    m.use(F.white);
    for (let r = 0; r < 4; r++) for (let c = -1; c <= 1; c++) m.at([c * 0.0105, 0.0098, 0.0075 + r * 0.0084], null, () => m.box(0.0078, 0.0016, 0.0055, 0.0005));
    m.use(F.black);
    m.at([0, 0.0082, -0.022], null, () => m.box(0.035, 0.0022, 0.031, 0.0006));
    m.glow('iedScreen', () => m.at([0, 0.0096, -0.022], null, () => m.box(0.028, 0.0008, 0.0225, 0)));
    m.glow('packLed', () => up(m, [0.0145, 0.0095, -0.041], () => m.cyl(0.0024, 0.0024, 10, 0)));
    m.use(TAPE);
    m.at([0, 0.0012, 0.0465], [0.1, 0.06, 0], () => m.box(0.05, 0.0205, 0.013, 0.0012, 0.004));
  });
  // A square battery beside it.
  m.at([-0.038, 0.0465, 0.012], [0, -0.1, 0], () => {
    m.use(F.black);
    m.box(0.026, 0.0165, 0.046, 0.0022, 0.003);
    m.use(F.copper);
    m.at([0, 0, 0.0125], null, () => m.box(0.0264, 0.0169, 0.02, 0.0022, 0.003));
    m.use(F.steel);
    for (const s of [-1, 1]) m.at([s * 0.0065, 0.001, -0.025], null, () => m.cyl(0.0038, 0.005, 8, 0.0006));
  });
  const wire = (color: number, path: readonly V3[]): void => {
    m.use({ color, rough: 0.5, metal: 0, wear: 0 });
    m.tube(path, 0.0019, { seg: 7 });
  };
  wire(0xb3201a, [[-0.0445, 0.0475, -0.015], [-0.047, 0.053, -0.04], [-0.044, 0.045, -0.085], [-0.0385, 0.02, -0.128], [-0.0385, 0.004, -0.139]]);
  wire(0x1b1c1f, [[-0.0315, 0.0475, -0.015], [-0.028, 0.06, -0.036], [-0.006, 0.062, -0.044], [0.009, 0.053, -0.036]]);
  wire(0xb3201a, [[0.02, 0.05, -0.032], [0.024, 0.066, -0.05], [0.044, 0.052, -0.03], [0.066, 0.036, 0.05], [0.052, 0.024, 0.12], [0.0385, 0.004, 0.139]]);
  wire(0xc9a227, [[0.012, 0.05, 0.056], [0.004, 0.06, 0.08], [-0.02, 0.048, 0.094], [-0.032, 0.034, 0.108]]);
}

/** Pivots of the flip phone in the left hand, from the phone's own middle: the lid's hinge, and the antenna's foot. */
export const PHONE = { lid: [0, 0.046, 0.0085], antenna: [0.0272, 0.044, -0.0015], pull: 0.088 } as const satisfies { lid: V3; antenna: V3; pull: number };

/** A flip phone, keys toward the eye, shut: `phoneLid` swings up on its hinge and `phoneAntenna` draws out of the sleeve down its right side. */
export function buildPhone(m: Mesher): void {
  const CASE = { color: 0x5b626b, rough: 0.3, metal: 0.55, wear: 0.8 } as const;
  m.use(CASE);
  m.box(0.047, 0.094, 0.0135, 0.0032, 0.007);
  m.use(F.polymer);
  m.at([0, -0.002, 0.0068], null, () => m.box(0.041, 0.082, 0.0016, 0.0006, 0.005));
  // Twelve keys, the two calls and the ring between them.
  for (let r = 0; r < 4; r++) for (let c = -1; c <= 1; c++) {
    m.use(F.polymerGrey);
    m.at([c * 0.0125, -0.004 - r * 0.0098, 0.0082], null, () => m.box(0.0104, 0.0074, 0.002, 0.0008, 0.002));
    m.use(F.white);
    m.at([c * 0.0125, -0.004 - r * 0.0098, 0.0093], null, () => m.box(0.0026, 0.0032, 0.0005, 0));
  }
  m.use(F.steel);
  m.at([0, 0.0165, 0.0078], null, () => m.pipe(0.0078, 0.005, 0.003, 22));
  m.glow('phoneCall', () => m.at([-0.0145, 0.0165, 0.0082], null, () => m.box(0.0085, 0.0062, 0.0018, 0)));
  m.use(F.red);
  m.at([0.0145, 0.0165, 0.0082], null, () => m.box(0.0085, 0.0062, 0.0018, 0.0006, 0.0018));
  // The hinge's barrel, and the socket the aerial comes out of.
  m.use(F.steelDark);
  m.at([0, PHONE.lid[1], PHONE.lid[2]], [0, Math.PI / 2, 0], () => m.cyl(0.0056, 0.03, 16, 0.0008));
  up(m, [PHONE.antenna[0], 0, PHONE.antenna[2]], () => m.cyl(0.0046, 0.088, 14, 0.0012));
  m.use(CASE);
  for (const y of [-0.03, 0.03]) m.at([0.0235, y, PHONE.antenna[2]], null, () => m.box(0.007, 0.013, 0.0085, 0.0014));

  m.part('phoneLid', PHONE.lid, () => {
    m.use(CASE);
    m.at([0, -0.0415, 0.0065], null, () => m.box(0.047, 0.079, 0.0098, 0.0026, 0.007));
    m.use(F.anodized);
    m.at([0, -0.035, 0.0118], null, () => m.box(0.025, 0.017, 0.0014, 0.0005, 0.002));
    // Inside, seen once it is up: the screen in its black surround and the slot it speaks through.
    m.use(F.black);
    m.at([0, -0.0395, 0.0013], null, () => m.box(0.038, 0.05, 0.0014, 0.0005, 0.003));
    m.glow('phoneScreen', () => m.at([0, -0.0385, 0.0004], null, () => m.box(0.0315, 0.037, 0.0008, 0)));
    // What is on the screen: four bars of signal and the one number it knows. (Upside down here: the lid turns over as it opens.)
    m.use(F.black);
    for (let i = 0; i < 4; i++) m.at([-0.0125 + i * 0.0027, -0.0535 + (i + 1) * 0.0006, -0.0002], null, () => m.box(0.0017, 0.0014 + i * 0.0012, 0.0006, 0));
    for (const [sx, sy, w] of strokes('CALL')) m.at([sx * 0.00104, -0.0375 - sy * 0.00125, -0.0002], null, () => m.box(w * 0.00104, 0.00128, 0.0006, 0));
    m.at([0, -0.0255, -0.0002], null, () => m.box(0.022, 0.0007, 0.0006, 0));
    m.at([0, -0.0725, 0.0013], null, () => m.box(0.013, 0.0024, 0.0014, 0.0004));
  });
  m.part('phoneAntenna', PHONE.antenna, () => {
    m.use(F.chrome);
    up(m, [0, -0.02, 0], () => m.cyl(0.0017, 0.056, 10, 0.0004));
    up(m, [0, -0.0665, 0], () => m.cyl(0.0026, 0.043, 10, 0.0006));
    m.use(F.polymer);
    up(m, [0, 0.0145, 0], () => m.lathe([[0, 0.0055], [0.0042, 0.0055, 0.0008], [0.0046, -0.003, 0.001], [0.003, -0.0062, 0.001], [0, -0.0062]], 14));
  });
}

export const CHARGE_BUILD: Readonly<Record<ChargeKind, (m: Mesher) => void>> = {
  demo: buildDemo, mine: buildMine, claymore: buildClaymore, shaped: buildShaped, tankmine: buildTankMine, ied: buildIed,
};

/**
 * A charge as it lies in the world: how much bigger than life (a thing the size of a hand has to be seen from across a yard, as
 * the satchel always was), how far its base is under the model's origin, and where its light is, in the model's metres.
 */
export const CHARGE_WORLD: Readonly<Record<ChargeKind | 'plain', { size: number; base: number; led: V3 }>> = {
  plain: { size: 2, base: 0.053, led: [0, 0.083, -0.014] },
  demo: { size: 2, base: 0.0465, led: [0, 0.092, 0.016] },
  mine: { size: 1.9, base: 0.026, led: [0, 0.042, 0] },
  claymore: { size: 1.7, base: 0.108, led: [0, 0.024, 0.042] },
  shaped: { size: 1.7, base: 0.048, led: [-0.052, 0.054, 0.036] },
  tankmine: { size: 1.9, base: 0.033, led: [0, 0.047, 0.0125] },
  ied: { size: 1.9, base: 0.0395, led: [0.024, 0.058, -0.03] },
};

/** The same model as one mesh with its colours on its vertices, for the instanced copies in the world. Life size, origin as built. */
export function chargeGeometry(kind: ChargeKind | 'plain'): THREE.BufferGeometry {
  const m = new Mesher();
  m.bevel = 0.0014;
  // Printed marks are the hand's alone: here they are left off.
  m.decals = { hazard: [0, 0, 1, 1] };
  if (kind === 'plain') buildSatchelPack(m);
  else CHARGE_BUILD[kind](m);
  bakeAo(m.tree);
  const from = layerGeometry(m.tree.layers.get('hard')!, false);
  const look = from.getAttribute('aAlb') as THREE.BufferAttribute;
  const color = new Float32Array(look.count * 3), c = new THREE.Color();
  for (let i = 0; i < look.count; i++) {
    c.setRGB(look.getX(i), look.getY(i), look.getZ(i), THREE.SRGBColorSpace).multiplyScalar(0.35 + 0.65 * look.getW(i));
    c.toArray(color, i * 3);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', from.getAttribute('position'));
  out.setAttribute('normal', from.getAttribute('normal'));
  out.setAttribute('color', new THREE.BufferAttribute(color, 3));
  out.setIndex(from.index);
  return out;
}
