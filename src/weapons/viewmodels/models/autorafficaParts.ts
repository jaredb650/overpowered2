/**
 * What the Autoraffica's model files share: its scale, its stations, its finishes and two small mesh helpers. The gun is
 * models/autoraffica.ts; its frame, grip, slide and magazine models/autorafficaBody.ts, its barrel housing models/autorafficaFront.ts.
 *
 * The owner's order (2026-12-30): "robocop vibes as much as possible". A burst pistol of the seventies inside the huge barrel housing
 * a 1987 film gave it. Its proportions are read off a square-on side photograph of 670 pixels from muzzle to beavertail (353 mm),
 * built 1.18 times life size as the Rivet and the SPRIG are, so outlines here are in that photograph's own pixels: `px(x, y)`, x to the
 * rear, y down. No maker's marks and nobody's logo. Metres, origin at the top of the grip, -Z forward.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import { poly, type P2, type V2 } from '../kit/shapes';
import { along, rounded, steps } from './shearParts';

/** Metres to a pixel of the photograph. */
export const S = 0.000622;
export const BORE = 0.036;
export const Z = (x: number): number => 0.074 + (x - 635) * S;
export const Y = (y: number): number => BORE - (y - 56.5) * S;
/** A corner of an outline, with its radius in pixels too. */
export const px = (x: number, y: number, r?: number): P2 => [Z(x), Y(y), r === undefined ? undefined : r * S];
export const outline = (pts: readonly (readonly [number, number, number?])[], r = 0, seg = 3): V2[] => poly(pts.map(p => px(...p)), r * S, seg);

/** The barrel's end, the housing's face, and where the housing stops and the slide's nose begins. */
export const MUZZLE = Z(8);
export const FACE = Z(27);
export const JOINT = Z(269);
/** The deck: the slide runs on it, and the finned block's top is level with it. */
export const DECK = Y(84);

/** Half widths. */
export const SLIDE = 0.0150;
export const FRAME = 0.0146;
export const HOUSING = 0.0174;
export const FIN = 0.0198;
export const CORE = 0.0150;
export const PALM = 0.0184;
export const SKIRT = 0.0212;

/** The tops of both sights. */
export const SIGHT_Y = 0.0652;
export const FRONT_Z = Z(40);
export const REAR_Z = Z(627);

/** The magazine leans as the grip does. */
export const RAKE = 0.264;
export const MAG_AT: V3 = [0, -0.010, 0.0333];

/** Black, five ways: each part a coat of its own, so the shape reads in the dark. Rubbed edges, no paint chips. */
export const HOUSING_COAT: Finish = { color: 0x2b2d30, rough: 0.50, metal: 0.5, wear: 0.9, kind: Kind.worn };
export const FIN_COAT: Finish = { color: 0x303236, rough: 0.44, metal: 0.6, wear: 1, kind: Kind.worn };
export const CORE_COAT: Finish = { color: 0x0f1011, rough: 0.72, metal: 0.3, wear: 0 };
export const SLIDE_COAT: Finish = { color: 0x3a3d43, rough: 0.34, metal: 0.86, wear: 0.8, kind: Kind.worn };
export const FRAME_COAT: Finish = { color: 0x292b2e, rough: 0.48, metal: 0.55, wear: 0.8, kind: Kind.worn };
export const SIGHT_COAT: Finish = { color: 0x1d1f21, rough: 0.62, metal: 0.4, wear: 0.6, kind: Kind.worn };
export const RUBBER: Finish = { color: 0x232427, rough: 0.88, metal: 0, wear: 0, kind: Kind.stipple };
export const RUBBER_SMOOTH: Finish = { color: 0x26282b, rough: 0.74, metal: 0, wear: 0 };
export const CONTROL: Finish = { color: 0x4b4e54, rough: 0.38, metal: 0.9, wear: 0, kind: Kind.brushed };
export const STEEL: Finish = { color: 0x92979e, rough: 0.32, metal: 0.95, wear: 0, kind: Kind.brushed };
export const BARREL: Finish = { color: 0x4a4d53, rough: 0.30, metal: 0.95, wear: 0, heat: 1, kind: Kind.brushed };
export const MAG_COAT: Finish = { color: 0x33363b, rough: 0.40, metal: 0.8, wear: 0, kind: Kind.brushed };
export const PAINT_WHITE: Finish = { color: 0xb9bcc0, rough: 0.6, metal: 0, wear: 0 };
/** The one colour on it: the front sight, the selector's dot, the sensor. */
export const RED: Finish = { color: 0xa81c14, rough: 0.42, metal: 0.05, wear: 0 };
export const BLACK = F.black;

/** A thin bar laid on a surface from `a` to `b`: `n` points out of the surface, `w` wide, standing `proud` of it. */
export function bar(m: Mesher, a: V3, b: V3, n: V3, w: number, proud: number): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(...d) || 1;
  const s: V3 = [(d[1] * n[2] - d[2] * n[1]) / l, (d[2] * n[0] - d[0] * n[2]) / l, (d[0] * n[1] - d[1] * n[0]) / l];
  const h = w / 2, c = Math.min(h, proud) * 0.45;
  const cut: readonly V2[] = [[-h, -0.0008], [h, -0.0008], [h, proud - c], [h - c, proud], [-h + c, proud], [-h, proud - c]];
  const ring = (p: V3): V3[] => cut.map(([u, v]): V3 => [p[0] + s[0] * u + n[0] * v, p[1] + s[1] * u + n[1] * v, p[2] + s[2] * u + n[2] * v]);
  m.loft([ring(a), ring(b)], { capStart: true, capEnd: true, flip: true, edge: i => (i >= 2 ? 1 : 0) });
}

/** A slotted grip screw on the right flank at `x`, turned by `turn`. */
export function slotScrew(m: Mesher, x: number, y: number, z: number, r: number, turn: number): void {
  m.at([x, y, z], [0, Math.PI / 2, 0], () => {
    m.use(BLACK);
    m.lathe([[r * 1.22, 0.0003, 0], [0, 0.0003, 0]], 20, { chamfer: 0 });
    m.use(STEEL);
    m.lathe([[0, 0.0011, 0], [r * 0.7, 0.0010, 0], [r, 0.0004], [r, -0.0010, 0]], 20);
    m.use(BLACK);
    m.at([0, 0, 0.0010], [0, 0, turn], () => m.box(r * 1.9, r * 0.24, 0.0006, 0));
  });
}

export { along, rounded, steps };
