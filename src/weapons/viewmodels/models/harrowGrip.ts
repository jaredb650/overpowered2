/**
 * The Harrow's pistol grip (`gripPanelWalnut`, `Green`, `Black`): one rounded moulding, lofted, shaped from reference pictures of the
 * roller-locked rifles (owner, 2026-12-27: the flat ribbed slab it had "looks a little silly"). A tang tucked up under the receiver, a
 * hollow behind it for the web of the hand, a narrow neck, a body that leans back and swells a little, a lip round a foot cut square
 * to the lean. One screw through each side.
 */
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import type { V2 } from '../kit/shapes';
import { STEEL_BRIGHT } from './harrowParts';

/** The cuts down the grip: its front and back edges, each `[z, y]`, and half its width. */
type Cut = readonly [front: V2, back: V2, half: number];
const CUTS: readonly Cut[] = [
  [[0.0250, 0.0030], [0.1130, 0.0030], 0.0160],
  [[0.0252, -0.0050], [0.1090, -0.0045], 0.0162],
  [[0.0262, -0.0130], [0.0975, -0.0110], 0.0160],
  [[0.0285, -0.0215], [0.0875, -0.0175], 0.0154],
  [[0.0330, -0.0330], [0.0820, -0.0255], 0.0148],
  [[0.0395, -0.0490], [0.0835, -0.0365], 0.0152],
  [[0.0480, -0.0690], [0.0915, -0.0520], 0.0160],
  [[0.0568, -0.0890], [0.1005, -0.0700], 0.0161],
  [[0.0632, -0.1035], [0.1075, -0.0840], 0.0160],
];
/** The lip and the foot, below the last cut. */
const LIP: readonly Cut[] = [
  [[0.0632, -0.1035], [0.1075, -0.0840], 0.0160],
  [[0.0634, -0.1068], [0.1100, -0.0868], 0.0170],
  [[0.0644, -0.1098], [0.1114, -0.0896], 0.0174],
  [[0.0664, -0.1116], [0.1112, -0.0922], 0.0164],
];
const N = 32;

const mix = (a: number, b: number, c: number, d: number, t: number): number =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
/** The cut at `t` along the list, 0 to 1, on a smooth curve through them all. */
function cutAt(cuts: readonly Cut[], t: number): Cut {
  const f = Math.min(cuts.length - 1.000001, Math.max(0, t * (cuts.length - 1)));
  const i = Math.floor(f);
  const at = (k: number): Cut => cuts[Math.min(cuts.length - 1, Math.max(0, k))]!;
  const get = (pick: (c: Cut) => number): number => mix(pick(at(i - 1)), pick(at(i)), pick(at(i + 1)), pick(at(i + 2)), f - i);
  return [[get(c => c[0][0]), get(c => c[0][1])], [get(c => c[1][0]), get(c => c[1][1])], get(c => c[2])];
}
/** A cut's outline: flat-sided, round at the back, a little narrower round the front where the fingers close. `grow` puffs it out. */
function ring([front, back, half]: Cut, grow = 0): V3[] {
  const mid: V2 = [(front[0] + back[0]) / 2, (front[1] + back[1]) / 2];
  const len = Math.hypot(back[0] - front[0], back[1] - front[1]);
  const k = 1 + 2 * grow / len;
  return Array.from({ length: N }, (_, i): V3 => {
    const a = -i / N * Math.PI * 2; // so the loft faces out
    const c = Math.cos(a);
    const s = Math.sin(a);
    const along = Math.sign(c) * Math.abs(c) ** 0.78 * k;
    const x = Math.sign(s) * Math.abs(s) ** 0.70 * (half + grow) * (1 + 0.07 * along);
    return [x, mid[1] + (back[1] - front[1]) / 2 * along, mid[0] + (back[0] - front[0]) / 2 * along];
  });
}

/**
 * `body` is the material, `skin` the textured one the hand holds, `foot` the lip's. All three may be one colour (the polymers) or
 * not (walnut on a steel foot).
 */
export function pistolGrip(m: Mesher, body: Finish, skin: Finish, foot: Finish): void {
  const SKIN = 0.50; // where the texture starts, below the neck
  const part = (a: number, b: number, n: number): V3[][] => Array.from({ length: n + 1 }, (_, i) => ring(cutAt(CUTS, a + (b - a) * i / n)));
  m.use(body);
  m.loft(part(0, SKIN, 22), { capStart: true });
  m.use(skin);
  m.loft(part(SKIN, 1, 20), { capEnd: true });
  m.use(foot);
  m.loft(Array.from({ length: 13 }, (_, i) => ring(cutAt(LIP, i / 12))), { capStart: true, capEnd: true });
  // The hollow in the foot.
  m.use(F.black);
  const last = LIP[LIP.length - 1]!;
  const down: V2 = [0.0003, -0.0006];
  const sole: Cut = [[last[0][0] + down[0], last[0][1] + down[1]], [last[1][0] + down[0], last[1][1] + down[1]], last[2]];
  m.loft([ring(last, -0.0035), ring(sole, -0.0035)], { capStart: true, capEnd: true });
  // The screw, in a dished seat.
  const at = cutAt(CUTS, 0.60);
  m.mirror(() => m.at([at[2] - 0.0002, (at[0][1] + at[1][1]) / 2, (at[0][0] + at[1][0]) / 2], [0, Math.PI / 2, 0], () => {
    m.use(F.black);
    m.cyl(0.0046, 0.0010, 24, 0);
    m.use(STEEL_BRIGHT);
    m.at([0, 0, 0.0003], null, () => m.cyl(0.0034, 0.0010, 20, 0.0004));
    m.use(F.black);
    m.at([0, 0, 0.0008], [0, 0, 0.5], () => m.box(0.0046, 0.0008, 0.0006, 0));
  }));
}
