/**
 * The Bodkin's see-through magazines, 24 darts (`magStd`) and 36 (`magExt`), and how a stack of rounds is shown feeding.
 *
 * A magazine is full at the top and empty at the bottom: the rounds always stand against the lips, the follower under the last one,
 * and every shot moves the whole stack up by one (owner, 2026-12-30: "you should be able to see the rounds feeding in one by one").
 * The dart stack is made of blocks of 1, 2, 4, 8, 16 and 32 darts, so any count is at most six draws. The top third of it stands
 * inside the stock, behind the feed window on the player's side.
 */
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { poly, rect } from '../kit/shapes';
import { BLACK, CASE, GUNMETAL, MAG_MOUTH_Y, MAG_Z, OXIDE, POLYMER, RUST, STEEL_RAW, TUNGSTEN } from './bodkinParts';

export const STD = { foot: -0.0745, rounds: 24, blocks: [16, 8, 4, 2, 1] } as const;
export const EXT = { foot: -0.1415, rounds: 36, blocks: [32, 16, 8, 4, 2, 1] } as const;
/** The top dart's middle over the magazine's mouth, and how far one shot moves the stack. */
const TOP = 0.0800;
export const PITCH = 0.0056;
const R = 0.0051;

/** One dart of the double stack, its steel point forward. Every other one lies to the other side. */
function dart(m: Mesher, y: number, left: boolean): void {
  m.at([left ? -0.0048 : 0.0048, y, 0], null, () => {
    m.use(CASE);
    m.lathe([[0, 0.0232, 0], [R, 0.0232, 0], [R, -0.0120, 0], [0.0036, -0.0152, 0], [0.0015, -0.0152, 0]], 9, { chamfer: 0 });
    m.use(BLACK);
    m.lathe([[R + 0.0001, 0.0188, 0], [R + 0.0001, 0.0168, 0]], 9, { chamfer: 0 });
    m.use(STEEL_RAW);
    m.lathe([[0.0015, -0.0150, 0], [0.0014, -0.0205, 0], [0, -0.0246, 0]], 5, { chamfer: 0 });
  });
}

function body(m: Mesher, tag: 'Std' | 'Ext'): void {
  const { foot, rounds, blocks } = tag === 'Std' ? STD : EXT;
  const top = TOP + 0.0065, h = top - foot, mid = (top + foot) / 2;
  // A spine at each end, open flanks, thin ribs across the part that hangs below the gun.
  m.use(POLYMER);
  for (const s of [-1, 1]) m.at([0, mid, s * 0.0275], null, () => m.box(0.0244, h, 0.0040, 0.0010, 0.0016));
  m.use(OXIDE);
  m.mirror(() => {
    m.at([0.0116, -0.0070, 0], null, () => m.box(0.0020, 0.0060, 0.0540, 0.0006));
    // The lips, bent over the top dart.
    m.at([0.0098, top - 0.0008, 0.0020], [0, 0, 0.5], () => m.box(0.0014, 0.0060, 0.0440, 0.0005));
  });
  m.use(POLYMER);
  m.mirror(() => {
    for (let y = -0.0300; y > foot + 0.0200; y -= 0.0240) m.at([0.0122, y, 0], null, () => m.box(0.0014, 0.0018, 0.0520, 0.0004));
  });
  // The foot: a plain dark boot, its sole canted forward at the toe.
  m.side(poly([[-0.0312, foot + 0.0080, 0.001], [0.0312, foot + 0.0080, 0.001], [0.0320, foot - 0.0030, 0.002], [-0.0344, foot - 0.0030, 0.002]], 0.002, 4), 0.0280, { bevel: 0.0020, smooth: 45 });
  m.use(F.rubber);
  m.side(poly([[-0.0336, foot - 0.0022], [0.0314, foot - 0.0022], [0.0294, foot - 0.0070, 0.002], [-0.0316, foot - 0.0070, 0.002]], 0.001), 0.0258, { bevel: 0.0014 });

  for (const n of blocks) m.part(`dart${tag}${n}`, [0, TOP, 0], () => { for (let i = 0; i < n; i++) dart(m, i * PITCH, i % 2 === 1); });
  m.part(`follower${tag}`, [0, TOP - rounds * PITCH, 0], () => {
    m.use(RUST);
    m.at([0, -0.0004, 0], null, () => m.side(poly([[-0.0240, -0.0060, 0.001], [0.0240, -0.0060, 0.001], [0.0240, 0.0010, 0.002], [-0.0240, 0.0010, 0.002]], 0.001), 0.0204, { bevel: 0.0010 }));
  });
  m.part(`spring${tag}`, [0, foot + 0.0060, 0], () => {
    m.use(STEEL_RAW);
    const n = tag === 'Ext' ? 10 : 8;
    const pts: V3[] = Array.from({ length: n + 1 }, (_, i): V3 => [0, (i / n) * 0.0080, (i % 2 ? 1 : -1) * 0.0180]);
    m.tube(pts, 0.0010, { seg: 5, straight: true, caps: true });
  });
  m.part(`tungstenMag${tag}`, [0, 0, 0], () => {
    m.use(TUNGSTEN);
    m.at([0, foot + 0.0135, 0], null, () => m.top(rect(-0.0136, -0.0312, 0.0136, 0.0312, 0.0020), 0.0080, { bevel: 0.0010, holes: [rect(-0.0112, -0.0262, 0.0112, 0.0262, 0.001)] }));
    m.use(F.copper);
    m.mirror(() => m.at([0.0137, foot + 0.0135, 0], null, () => m.box(0.0010, 0.0020, 0.0500, 0.0003)));
  });
  m.smokeGlass(() => m.mirror(() => m.at([0.0118, (foot + 0.0080 - 0.0040) / 2, 0], null, () => m.box(0.0010, -0.0040 - foot - 0.0080, 0.0512, 0.0003))));
}

export function magazines(m: Mesher): void {
  m.part('mag', [0, MAG_MOUTH_Y, MAG_Z], () => {
    m.use(GUNMETAL);
    m.part('magStd', [0, 0, 0], () => body(m, 'Std'));
    m.part('magExt', [0, 0, 0], () => body(m, 'Ext'));
  });
}

type Parts = Record<string, { visible: boolean; position: { y: number }; scale: { y: number } }>;

/**
 * Stands `f` of a full magazine's darts against the lips, with the follower and spring under them. `behind` is how much of the last
 * shot's step the stack still has to climb, 1 to 0.
 */
export function feed(P: Parts, tag: 'Std' | 'Ext', f: number, behind = 0): number {
  const { foot, rounds, blocks } = tag === 'Std' ? STD : EXT;
  const n = Math.ceil(f * rounds - 1e-6);
  let placed = 0;
  for (const size of blocks) {
    const part = P[`dart${tag}${size}`]!;
    part.visible = n - placed >= size;
    if (!part.visible) continue;
    part.position.y -= (n - 1 - placed + behind) * PITCH;
    placed += size;
  }
  const under = TOP - (n + behind) * PITCH;
  P[`follower${tag}`]!.position.y += (rounds - n - behind) * PITCH;
  P[`spring${tag}`]!.scale.y = Math.max(0.0030, under - 0.0066 - (foot + 0.0060)) / 0.0080;
  return n;
}
