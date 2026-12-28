/**
 * The Bodkin's see-through magazines, 24 darts (`magStd`) and 36 (`magExt`). Every row of three is a part of its own, so the player
 * watches a burst leave; the amber follower and its spring climb after it.
 */
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { poly, rect } from '../kit/shapes';
import { AMBER, BLUE, BLUE_DEEP, GRAPHITE, GUNMETAL, MAG_MOUTH_Y, MAG_Z, STEEL_RAW, TUNGSTEN, WHITE } from './bodkinParts';

export const STD = { foot: -0.0985, tiers: 8 } as const;
export const EXT = { foot: -0.1395, tiers: 12 } as const;
const TIER_STEP = 0.0102;
const TIER_TOP = -0.0080;

/** Frosted plastic, the dart's case. */
const CASE = { color: 0xb9d2f2, rough: 0.36, metal: 0.04, wear: 0 } as const;

/** One row: three plastic-cased darts side by side in a shallow V, their steel points forward. */
function row(m: Mesher, y: number, i: number): void {
  for (const k of [-1, 0, 1]) {
    m.at([k * 0.0066, y + (i % 2 ? 0.0010 : -0.0010) * (k === 0 ? 1 : -1), 0], null, () => {
      m.use(CASE);
      m.lathe([[0, 0.0215, 0], [0.0033, 0.0215], [0.0033, -0.0080], [0.0026, -0.0104], [0.0013, -0.0104, 0]], 8, { chamfer: 0.0002 });
      m.use(BLUE);
      m.at([0, 0, 0.0165], null, () => m.cyl(0.0035, 0.0032, 8, 0));
      m.use(STEEL_RAW);
      m.lathe([[0.0013, -0.0100, 0], [0.0012, -0.0190], [0.0003, -0.0238], [0, -0.0240, 0]], 6, { chamfer: 0 });
    });
  }
}

function body(m: Mesher, foot: number, tiers: number, tag: 'Std' | 'Ext'): void {
  const top = 0.0340, h = top - foot, mid = (top + foot) / 2;
  // A frame at each end, open flanks between, thin ribs across.
  m.use(BLUE_DEEP);
  for (const s of [-1, 1]) m.at([0, mid, s * 0.0272], null, () => m.box(0.0240, h, 0.0046, 0.0012, 0.0020));
  m.at([0, 0.0160, 0], null, () => m.top(rect(-0.0122, -0.0290, 0.0122, 0.0290, 0.0018), 0.0300, { bevel: 0.0008, holes: [rect(-0.0100, -0.0245, 0.0100, 0.0245, 0.001)] }));
  m.use(BLUE);
  m.mirror(() => {
    for (let y = -0.0335; y > foot + 0.0160; y -= 0.0306) m.at([0.0121, y, 0], null, () => m.box(0.0016, 0.0024, 0.0520, 0.0005));
  });
  m.use(GUNMETAL);
  m.mirror(() => m.at([0.0100, top + 0.0020, 0], null, () => m.box(0.0028, 0.0070, 0.0480, 0.0007)));
  // The foot: a white boot with a graphite sole, canted forward at the toe.
  m.use(WHITE);
  m.side(poly([[-0.0310, foot + 0.0090, 0.001], [0.0310, foot + 0.0090, 0.001], [0.0316, foot - 0.0030, 0.003], [-0.0336, foot - 0.0030, 0.003]], 0.002, 4), 0.0276, { bevel: 0.0024, smooth: 45 });
  m.use(GRAPHITE);
  m.side(poly([[-0.0330, foot - 0.0022], [0.0310, foot - 0.0022], [0.0290, foot - 0.0074, 0.002], [-0.0310, foot - 0.0074, 0.002]], 0.001), 0.0256, { bevel: 0.0016 });

  for (let i = 0; i < tiers; i++) m.part(`dart${tag}${i}`, [0, 0, 0], () => row(m, TIER_TOP - i * TIER_STEP, i));
  m.part(`follower${tag}`, [0, TIER_TOP - tiers * TIER_STEP + 0.0008, 0], () => {
    m.use(AMBER);
    m.side(poly([[-0.0230, -0.0034, 0.001], [0.0230, -0.0034, 0.001], [0.0230, 0.0020, 0.002], [-0.0230, 0.0034, 0.002]], 0.001), 0.0200, { bevel: 0.0010 });
  });
  m.part(`spring${tag}`, [0, foot + 0.0080, 0], () => {
    m.use(STEEL_RAW);
    const n = tag === 'Ext' ? 8 : 6;
    const pts: V3[] = Array.from({ length: n + 1 }, (_, i): V3 => [0, (i / n) * 0.0080, (i % 2 ? 1 : -1) * 0.0160]);
    m.tube(pts, 0.0010, { seg: 5, straight: true, caps: true });
  });
  m.part(`tungstenMag${tag}`, [0, 0, 0], () => {
    m.use(TUNGSTEN);
    m.at([0, foot + 0.0135, 0], null, () => m.top(rect(-0.0136, -0.0312, 0.0136, 0.0312, 0.0020), 0.0080, { bevel: 0.0010, holes: [rect(-0.0112, -0.0262, 0.0112, 0.0262, 0.001)] }));
    m.use(F.copper);
    m.mirror(() => m.at([0.0137, foot + 0.0135, 0], null, () => m.box(0.0010, 0.0020, 0.0500, 0.0003)));
  });
  m.glass(() => m.mirror(() => m.at([0.0116, (top - 0.0120 + foot + 0.0080) / 2, 0], null, () => m.box(0.0012, h - 0.0200, 0.0500, 0.0004))));
}

export function magazines(m: Mesher): void {
  m.part('mag', [0, MAG_MOUTH_Y, MAG_Z], () => {
    m.part('magStd', [0, 0, 0], () => body(m, STD.foot, STD.tiers, 'Std'));
    m.part('magExt', [0, 0, 0], () => body(m, EXT.foot, EXT.tiers, 'Ext'));
  });
}

type Parts = Record<string, { visible: boolean; position: { y: number }; scale: { y: number } }>;

/** Shows the darts left (`f` of a full magazine) and brings the follower and the spring up after them. */
export function countDown(P: Parts, tag: 'Std' | 'Ext', f: number): void {
  const { foot, tiers } = tag === 'Std' ? STD : EXT;
  const shown = Math.ceil(f * tiers);
  for (let i = 0; i < tiers; i++) P[`dart${tag}${i}`]!.visible = i < shown;
  const rise = (tiers - shown) * TIER_STEP;
  P[`follower${tag}`]!.position.y += rise;
  P[`spring${tag}`]!.scale.y = Math.max(0.0050, TIER_TOP - tiers * TIER_STEP - 0.0030 - (foot + 0.0080) + rise) / 0.0080;
}
