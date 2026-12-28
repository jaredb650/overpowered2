/**
 * The Shear's magazines: the deep curved thirty and the wide-bellied sixty (`shearMag`), and the flared funnel (`shearMagwell`).
 * Both magazines are strips laid along one curve, so every wall, rib and band bends together.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import { poly, rect, type V2 } from '../kit/shapes';
import { hexX } from '../kit/details';
import { MAG_AT, MAG_CANT, PLUM, PLUM_DARK, STEEL_BLACK } from './shearParts';

/** Half the magazine's depth, front to back. */
const HALF = 0.0332;
/** How far it leans forward at the lips and at the foot, radians. */
const LEAN: readonly [number, number] = [0.05, 0.43];
const TOP = 0.0240;
const LENGTH = 0.2100;

/** The curve's middle line at `s` metres down from the lips: [z, y, lean]. */
function curveAt(s: number, length = LENGTH): [number, number, number] {
  let z = 0, y = TOP;
  const n = 24;
  const lean = (t: number): number => LEAN[0] + (LEAN[1] - LEAN[0]) * Math.min(1.15, t / length);
  for (let i = 0; i < n; i++) {
    const a = lean(s * (i + 0.5) / n);
    z -= Math.sin(a) * s / n;
    y -= Math.cos(a) * s / n;
  }
  return [z, y, lean(s)];
}

/** The point `u` across the magazine at `s` down it: u -1 is its front edge, 1 its back. */
function at(s: number, u: number): V2 {
  const [z, y, a] = curveAt(s);
  return [z + Math.cos(a) * u * HALF, y - Math.sin(a) * u * HALF];
}

/** A strip along the curve between two depths across it, as a side outline. */
function strip(s0: number, s1: number, u0: number, u1: number, r = 0.0012): V2[] {
  const n = 12;
  const front: V2[] = [], back: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const s = s0 + (s1 - s0) * i / n;
    front.push(at(s, u0));
    back.push(at(s, u1));
  }
  return poly([...front.map((p, i) => [p[0], p[1], i === 0 || i === n ? r : 0] as const), ...back.reverse().map((p, i) => [p[0], p[1], i === 0 || i === n ? r : 0] as const)], 0, 4);
}

/** Places `fn` on the curve at `s`, its -Y running on down the magazine. */
function on(m: Mesher, s: number, x: number, u: number, fn: () => void): void {
  const [z, y] = at(s, u);
  m.at([x, y, z], [curveAt(s)[2], 0, 0], fn);
}

function lips(m: Mesher, body: Finish): void {
  m.use(body);
  m.mirror(() => m.at([0.0086, TOP + 0.0030, 0.0080], null, () => m.box(0.0050, 0.0090, 0.0440, 0.0016)));
}

function foot(m: Mesher, s: number, width: number, body: Finish): void {
  on(m, s, 0, 0, () => {
    m.use(STEEL_BLACK);
    m.box(width + 0.0036, 0.0062, HALF * 2 + 0.0070, 0.0012, 0.0016);
    m.use(body);
    for (const z of [-0.0200, 0.0180]) m.at([0, -0.0036, z], null, () => m.box(width - 0.0040, 0.0030, 0.0130, 0.0010));
  });
}

export function magazines(m: Mesher): void {
  // A part keeps no rotation from round it, so each leans itself.
  m.part('mag', MAG_AT, () => {
    thirty(m);
    sixty(m);
    m.part('magRound', [0, 0, 0], () => m.at([0, 0, 0], [0, 0, MAG_CANT], () => round(m)));
  });
}

/** Thirty rounds: a smooth cheek each side, a notched band down the front, a spine down the back. */
function thirty(m: Mesher): void {
  m.part('magStd', [0, 0, 0], () => m.at([0, 0, 0], [0, 0, MAG_CANT], () => {
    const end = 0.1960;
    m.use(PLUM_DARK);
    m.side(strip(0, end, -1, 1), 0.0206, { bevel: 0.0022, smooth: 50 });
    m.use(PLUM);
    m.side(strip(0.0060, end, -0.52, 0.86), 0.0246, { bevel: 0.0018, smooth: 50 });
    // The band down the front: a rib every centimetre and a half.
    for (let i = 0; i < 11; i++) on(m, 0.0420 + i * 0.0136, 0, -0.75, () => m.box(0.0242, 0.0062, HALF * 0.36, 0.0011));
    // A pressed line along each cheek.
    m.use(PLUM_DARK);
    m.mirror(() => m.at([0.0122, 0, 0], null, () => m.side(strip(0.0520, end - 0.0160, 0.50, 0.58, 0.0008), 0.0008, { bevel: 0.0003, smooth: 50 })));
    lips(m, PLUM);
    foot(m, end + 0.0022, 0.0240, PLUM_DARK);
  }));
}

/** Sixty: the same neck, then a body nearly twice as wide, waffled. */
function sixty(m: Mesher): void {
  m.part('magExt', [0, 0, 0], () => m.at([0, 0, 0], [0, 0, MAG_CANT], () => {
    const end = 0.2120;
    m.use(PLUM_DARK);
    m.side(strip(0, 0.0800, -1, 1), 0.0236, { bevel: 0.0020, smooth: 50 });
    m.side(strip(0.0560, end, -1.02, 1), 0.0392, { bevel: 0.0060, smooth: 50 });
    m.use(PLUM);
    m.mirror(() => {
      m.at([0.0188, 0, 0], null, () => m.side(strip(0.0660, end - 0.0040, -0.84, -0.58, 0.002), 0.0052, { bevel: 0.0016, smooth: 50 }));
      m.at([0.0188, 0, 0], null, () => m.side(strip(0.0660, end - 0.0040, 0.62, 0.86, 0.002), 0.0052, { bevel: 0.0016, smooth: 50 }));
      for (let i = 0; i < 8; i++) on(m, 0.0730 + i * 0.0172, 0.0190, 0.02, () => m.box(0.0048, 0.0084, HALF * 1.18, 0.0014));
    });
    lips(m, PLUM);
    foot(m, end + 0.0022, 0.0390, PLUM_DARK);
  }));
}

/** The top round in the lips. */
function round(m: Mesher): void {
  m.use(F.brass);
  m.at([0, TOP + 0.0050, 0.0040], null, () => m.cyl(0.0048, 0.0400, 14));
  m.use(F.copper);
  m.at([0, TOP + 0.0050, -0.0160], null, () => m.lathe([[0.0030, 0.0020, 0], [0.0026, -0.0070], [0.0011, -0.0150], [0, -0.0165, 0]], 14, { chamfer: 0 }));
}

const FUNNEL: Finish = { color: 0x6b727c, rough: 0.34, metal: 0.86, wear: 0.06, kind: Kind.brushed };

/** The flared funnel, bolted round the magazine's mouth and leaning with it. */
export function magwell(m: Mesher): void {
  m.part('magwell', MAG_AT, () => m.at([0, 0, 0], [0, 0, MAG_CANT], () => {
    m.use(FUNNEL);
    m.at([0, -0.0030, 0], null, () => m.top(rect(-0.0196, -0.0432, 0.0196, 0.0432, 0.005), 0.0110, { bevel: 0.0014, holes: [rect(-0.0132, -0.0362, 0.0132, 0.0362, 0.002)] }));
    m.at([0, -0.0125, -0.0010], null, () => m.top(rect(-0.0238, -0.0476, 0.0238, 0.0462, 0.007), 0.0100, { bevel: 0.0026, holes: [rect(-0.0150, -0.0390, 0.0150, 0.0380, 0.003)] }));
    m.use(STEEL_BLACK);
    m.at([0, -0.0076, 0], null, () => m.top(rect(-0.0204, -0.0440, 0.0204, 0.0440, 0.005), 0.0016, { bevel: 0.0003, holes: [rect(-0.0132, -0.0362, 0.0132, 0.0362, 0.002)] }));
    m.mirror(() => {
      hexX(m, 0.0198, -0.0025, 0.0270, 1, 0.0019);
      hexX(m, 0.0198, -0.0025, -0.0270, 1, 0.0019);
    });
  }));
}
