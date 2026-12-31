/**
 * The AUGER's magazine: the flat one out of the left flank, built as an open steel tray, so all ten 20 mm rounds lie in the player's view
 * in two staggered rows. Each shot the whole load steps one place toward the bolt.
 */
import type { Mesher } from '../kit/mesher';
import { poly, rect, slot, type V2 } from '../kit/shapes';
import { AX_LEFT, BLACK, BRASS, CASE_R, COAT, COAT_DARK, LEATHER, LEATHER_DARK, LOADS, MAG_X, MAG_Y, MAG_Z, OXIDE, OXIDE_DEEP, STEEL_RAW, THREAD, nose, shell } from './augerParts';

export const ROUNDS = 10;
/** The step between two rounds across the gun, and how far the two rows stand off the middle: the cases touch. */
export const PITCH = 0.0148;
const ROW = 0.0099;
/** The first round's middle, left of the well's mouth. */
const FIRST = -0.0080;
const END = FIRST - (ROUNDS - 1) * PITCH - CASE_R - 0.0040;

export const roundName = (i: number): string => `r${i}`;
export const loadNames = (load: (typeof LOADS)[number]): string[] => Array.from({ length: ROUNDS }, (_, i) => `${roundName(i)}${load}`);

export function magazine(m: Mesher): void {
  m.part('mag', [MAG_X, MAG_Y, MAG_Z], () => {
    const low = -ROW - CASE_R - 0.0010, high = ROW + CASE_R;
    const width = 0.0140 - END, mid = (0.0140 + END) / 2;
    // The floor, pressed with ribs, and a wall at each end: cut down so the primers and the points are seen.
    m.use(OXIDE);
    m.at([mid, low - 0.0012, 0], null, () => m.box(width, 0.0026, 0.1980, 0.0008, 0.0030));
    m.use(OXIDE_DEEP);
    for (let i = 0; i < 7; i++) m.at([mid, low - 0.0030, -0.0780 + i * 0.0260], null, () => m.box(width - 0.0240, 0.0024, 0.0090, 0.0010, 0.0030));
    const wall = (top: number, cuts: V2[][]): void => m.front(poly([[0.0120, low - 0.0020], [0.0120, top - 0.0060, 0.003], [0.0020, top, 0.004], [END + 0.0100, top, 0.005], [END, top - 0.0100, 0.004], [END, low - 0.0020]], 0.002, 3), 0.0030, { bevel: 0.0009, holes: cuts });
    m.use(COAT);
    m.at([0, 0, 0.0978], null, () => wall(high - 0.0060, [slot(-0.0100, -0.0010, END + 0.0220, -0.0010, 0.0066, 8)]));
    m.at([0, 0, -0.0982], null, () => wall(0.0040, [slot(-0.0120, -0.0100, END + 0.0220, -0.0100, 0.0048, 8)]));
    // Two straps over the brass, bent down at the outer end.
    for (const z of [0.0640, -0.0100]) {
      m.use(OXIDE);
      m.at([mid, high + 0.0014, z], null, () => m.box(width - 0.0020, 0.0022, 0.0100, 0.0008));
      m.use(STEEL_RAW);
      m.at([END + 0.0100, high + 0.0030, z], [-Math.PI / 2, 0, 0], () => m.cyl(0.0026, 0.0018, 6, 0.0005));
      m.at([0.0060, high + 0.0030, z], [-Math.PI / 2, 0, 0], () => m.cyl(0.0026, 0.0018, 6, 0.0005));
    }
    // The outer end: a deep painted block with a stitched hide loop to haul it out by.
    m.use(COAT);
    m.at([END - 0.0030, (low + high) / 2 + 0.0004, 0], null, () => m.side(poly([[-0.0990, low - 0.0030, 0.003], [-0.0990, 0.0060, 0.006], [-0.0800, high + 0.0030, 0.006], [0.0990, high + 0.0030, 0.005], [0.0990, low - 0.0030, 0.003]], 0.003, 4), 0.0070, {
      bevel: 0.0018, holes: [rect(-0.0860, low + 0.0060, -0.0480, high - 0.0080, 0.0050, 4), rect(0.0640, low + 0.0060, 0.0880, high - 0.0060, 0.0050, 4)],
    }));
    m.use(COAT_DARK);
    m.at([END - 0.0070, 0, 0], null, () => m.side(rect(-0.0430, low + 0.0060, 0.0590, high - 0.0060, 0.0050, 4), 0.0020, { bevel: 0.0008 }));
    m.use(LEATHER);
    m.at([END - 0.0120, 0.0010, 0.0090], null, () => m.top(poly([[0.0040, -0.0480, 0.002], [0.0040, 0.0480, 0.002], [-0.0060, 0.0400, 0.008], [-0.0110, 0.0240, 0.012], [-0.0110, -0.0240, 0.012], [-0.0060, -0.0400, 0.008]], 0.003, 5), 0.0190, {
      bevel: 0.0024, smooth: 60, holes: [poly([[0.0020, -0.0330], [0.0020, 0.0330], [-0.0060, 0.0220, 0.010], [-0.0060, -0.0220, 0.010]], 0.003, 5)],
    }));
    m.use(THREAD);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) m.at([END - 0.0232, 0.0010 + s * 0.0066, -0.0090 + i * 0.0072], null, () => m.box(0.0010, 0.0010, 0.0042, 0));
    m.use(BRASS);
    for (const z of [-0.0340, 0.0520]) m.at([END - 0.0140, 0.0010, z], AX_LEFT, () => m.lathe([[0, 0.0030, 0], [0.0030, 0.0026, 0], [0.0046, 0, 0]], 12, { chamfer: 0 }));
    void LEATHER_DARK; void BLACK;

    m.part('follow', [0, 0, 0], () => {
      m.use(STEEL_RAW);
      m.at([FIRST - ROUNDS * PITCH + 0.0030, 0, 0.0100], null, () => m.box(0.0050, 0.0400, 0.1300, 0.0014, 0.0040));
    });
    for (let i = 0; i < ROUNDS; i++) {
      const name = roundName(i), y = i % 2 ? -ROW : ROW;
      m.part(name, [FIRST - i * PITCH, y, 0], () => {
        shell(m);
        for (const load of LOADS) m.part(`${name}${load}`, [0, 0, 0], () => nose(m, load));
      });
    }
  });
}

type Parts = Record<string, { visible: boolean; position: { x: number } }>;

/** Stands `n` rounds against the well. `behind` is what is left of the last shot's step, 1 to 0. */
export function stack(P: Parts, n: number, behind: number): void {
  const spent = ROUNDS - n;
  const along = (spent - behind) * PITCH;
  for (let i = 0; i < ROUNDS; i++) {
    const r = P[roundName(i)]!;
    r.visible = i >= spent;
    r.position.x += along;
  }
  P.follow!.position.x += (Math.min(spent, ROUNDS - 1) - behind) * PITCH;
}
