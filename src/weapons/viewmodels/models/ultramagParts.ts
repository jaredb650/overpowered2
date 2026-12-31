/**
 * What the Ultramag's model files share: its stations, its finishes and the outline helpers. The gun is models/ultramag.ts; its frame
 * and grip models/ultramagFrame.ts, its slide and barrel models/ultramagSlide.ts, its magazine models/ultramagMag.ts, what screws on to
 * it models/ultramagMuzzle.ts, and the Hyper Mag Rebarrel models/ultramagHyper.ts.
 *
 * Rebuilt 2026-12-30 from side photographs of the Czech long-range pistol it is based on. The stations are the ones it always had (every
 * mod, the sight line and two executions hang off them); the shapes between them are new.
 * Authored a tenth larger than it is built: the whole mesh is scaled by `S` before it becomes a model, so every number below is in the
 * authored size and `k()` scales the rest.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import { along, rounded, steps } from './shearParts';

/** Built size against authored: the owner found it too big for the hands at full size. */
export const S = 0.9;
/** An authored point at the built size. */
export const k = (v: V3): V3 => [v[0] * S, v[1] * S, v[2] * S];
export const BORE = 0.0475;
export const MUZZLE = -0.335;
/**
 * Hyper Mag Rebarrel, the Twin Tail. Three stacked slabs in front: a jaw `JAW_W` half wide over the whole frame that runs on
 * past the muzzle to `HYPER_NOSE`, a middle slab `HW` half wide whose front face is the muzzle (`HYPER_MUZZLE`), and a twin
 * rib on top. Behind the seam (`HYPER_SEAM`) the slide: upright flanks to the shoulder (`SHOULDER`), then a roof that slopes
 * in to two crests (`CREST` high, `CREST_X` out) with a V trench between them down to `TRENCH`. At the back the crests rise
 * into fins (`FIN`), the trench squares off into a channel between them, and the rear sight sits in it.
 */
export const HYPER_MUZZLE = -0.374;
export const HYPER_NOSE = -0.402;
export const HYPER_SEAM = -0.084;
export const HW = 0.03;
export const JAW_W = 0.033;
export const JAW_TOP = 0.019;
export const JAW_BOT = -0.042;
export const MID_TOP = 0.058;
export const SHOULDER = 0.034;
export const CREST = 0.078;
export const CREST_X = 0.01;
export const TRENCH = 0.069;
export const FIN = 0.09;
/** The Twin Tail's sight line (the three bars sit on it), the rear sight's back face and the front blade's bar. */
export const HYPER_SIGHT_Y = 0.0835;
export const HYPER_REAR_Z = 0.085;
export const HYPER_POST_Z = -0.3127;
/** Where the reflex sight sits on the Twin Tail: on a cradle across both crests, ahead of the fins. */
export const HYPER_RMR_Y = 0.0728;
export const HYPER_RMR_Z = 0.021;
/** How far behind the jaw's nose the suppressor's mount point sits: its collar's back face then stands a millimetre off the nose. */
export const HYPER_CAN_GAP = 0.0045;
/** The heat shutters in the block's flanks (parts `flapR`, `flapL`): the hinge's height, and the opening front to back. */
export const FLAP_Y = 0.0404;
export const FLAP_Z: readonly [number, number] = [-0.1600, -0.1190];
/** Slide underside and top, and its half width. */
export const SY0 = 0.024;
export const SY1 = 0.066;
export const SW = 0.0195;
/** Where the breech face rests (the back of the chamber), and the front of the ejection port. */
export const BREECH = 0.012;
export const PORT = -0.064;
export const SLIDE_REAR = 0.106;
/** Length of the low step behind the breech face. */
export const SCOOP = 0.026;
/** The sight line: the three dots sit on it. The rear blade's middle and the front post along the slide. */
export const SIGHT_Y = 0.0725;
export const REAR_Z = 0.089;
export const POST_Z = MUZZLE + 0.018;
/** Exaggerated travel: long enough that a whole round fits between the breech face and the chamber. */
export const TRAVEL = 0.074;
/** Half width of the frame, the underside of its dust cover, and the flute down each flank of that: its middle, half height and depth. */
export const FW = 0.0206;
export const YB = -0.034;
export const FLUTE_Y = 0.0048;
export const FLUTE_H = 0.0078;
export const FLUTE_D = 0.0060;
/** Where the flute's round end is centred, behind. */
export const FLUTE_END = -0.108;
export const ROUND_R = 0.0072;
export const CASE = 0.031;
export const BULLET = 0.016;
/** The top round in the magazine: head just ahead of the breech face at full travel. */
export const FEED_Y = 0.017;
export const FEED_Z = BREECH + TRAVEL - 0.002;
export const MAG_Y = 0.014;
export const MAG_Z = 0.056;
/** The oversized offset-monolith suppressor: from the muzzle face forward, half width, height above bore (under SIGHT_Y) and deep belly below bore. */
export const CAN_LEN = 0.35;
export const CAN_W = 0.0265;
export const CAN_TOP = 0.0186;
export const CAN_BOT = 0.062;
/** The compensator's length from the muzzle face forward. Its section is the slide's over the frame's. */
export const COMP_LEN = 0.08;
/** The low-profile open reflex sight on the slide optic cut, just ahead of the rear sight. */
export const RMR_Z = 0.0585;

/** The slide: dark gunmetal, brushed along the barrel, its flanks polished a shade brighter than its back. */
export const GUNMETAL: Finish = { color: 0x686f78, rough: 0.27, metal: 0.95, wear: 0, kind: Kind.satin };
export const GUNMETAL_TOP: Finish = { color: 0x3b3f46, rough: 0.44, metal: 0.86, wear: 0, kind: Kind.satin };
/** The frame: blued steel, near black, rubbed bright along the edges a holster and a hand touch. */
export const FRAME: Finish = { color: 0x373b43, rough: 0.31, metal: 0.92, wear: 0, kind: Kind.satin };
/** Bare worked steel: the barrel's hood and crown, the levers, the hammer and the trigger, the rods in the flutes. */
export const STEEL: Finish = { color: 0xa9afb6, rough: 0.24, metal: 1, wear: 0, kind: Kind.satin };
export const STEEL_DARK: Finish = { color: 0x43474d, rough: 0.36, metal: 0.95, wear: 0, kind: Kind.brushed };
/** Levers and buttons. */
export const LEVER: Finish = { color: 0x70767e, rough: 0.31, metal: 0.95, wear: 0, kind: Kind.satin };
export const BARREL: Finish = { ...STEEL_DARK, color: 0x5d6269, heat: 1 };
export const SIGHT: Finish = { color: 0x17191c, rough: 0.62, metal: 0.5, wear: 0 };
/** The grips: oxblood laminate, dark in the cuts of the chequering, brighter on the lozenges. */
export const OXBLOOD: Finish = { color: 0x5e1d16, rough: 0.44, metal: 0.04, wear: 0, kind: Kind.satin };
export const OXBLOOD_DARK: Finish = { color: 0x2a0f0d, rough: 0.7, metal: 0.03, wear: 0 };
/** The compensator's coat: the slide's, a shade darker, so it reads as a part of its own. */
export const COMP_NITRIDE: Finish = { ...GUNMETAL, color: 0x6b717a };
/** Suppressor outer shroud (matte dark carbon weave) and machined dark-titanium collar, clamps and muzzle hardware. */
export const CAN_SHROUD: Finish = { color: 0x23262c, rough: 0.42, metal: 0.38, wear: 0, kind: Kind.carbon };
export const CAN_TITANIUM: Finish = { color: 0x4c535e, rough: 0.29, metal: 0.92, wear: 0, kind: Kind.brushed };
/** The lightened slide: a darker coat, over a barrel in a straw-gold nitride. */
export const RACE_SLIDE: Finish = { color: 0x5d636c, rough: 0.27, metal: 0.94, wear: 0, kind: Kind.satin };
export const RACE_GOLD: Finish = { color: 0xb08a3c, rough: 0.22, metal: 0.97, wear: 0, kind: Kind.brushed };
/**
 * Hyper Mag Rebarrel: brushed dark steel for the slabs (`satin`: on faces this big the kit's other metals read as cracked plaster), and a
 * near-black gunmetal for what stands on it or shows through it (sights, the barrel), a shade paler for the plates inlaid in it.
 */
export const HYPER_STEEL: Finish = { color: 0x5b6169, rough: 0.30, metal: 0.97, wear: 0, kind: Kind.satin };
/** Every chamfer of it, a shade brighter than the faces: brighter still and it reads as a drawn outline. */
export const HYPER_EDGE: Finish = { color: 0x868c94, rough: 0.24, metal: 1, wear: 0, kind: Kind.satin };
/** The black core the plates are bolted to. */
export const HYPER_CORE: Finish = { color: 0x1b1e23, rough: 0.5, metal: 0.7, wear: 0, kind: Kind.satin };
export const HYPER_DARK: Finish = { color: 0x22262c, rough: 0.42, metal: 0.82, wear: 0 };
/** The inlaid plates: the same gunmetal a shade paler, so a plate reads as a plate and not as a hole. */
export const HYPER_PLATE: Finish = { color: 0x39404a, rough: 0.36, metal: 0.88, wear: 0, kind: Kind.satin };
export const BLACK = F.black;

/** 0 below `a`, 1 above `b`, soft between. */
export const soft = (v: number, a: number, b: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How deep the flute is cut into the frame's flank at (z, y): a round-bottomed channel, open at the muzzle, its end a quarter ball. */
export function flute(z: number, y: number, end = FLUTE_END): number {
  const t = Math.hypot((y - FLUTE_Y) / FLUTE_H, Math.max(0, z - end) / (FLUTE_H * 1.15));
  // The lips are rolled over, not sharp: a narrow shoulder either side of the round bottom.
  return t >= 1.16 ? 0 : t > 0.86 ? FLUTE_D * 0.17 * ((1.16 - t) / 0.3) ** 2 : FLUTE_D * (0.17 * ((1.16 - 0.86) / 0.3) ** 2 + 0.83 * Math.sqrt(1 - (t / 0.86) ** 2));
}

/**
 * The frame's cut at one z, right half bottom to top then mirrored: `yb` its underside, `rb` how round its belly is, and `x(y)` its half
 * width at each height. Always the same number of points, so any two loft into each other.
 */
export function frameRing(z: number, yb: number, rb: number, x: (y: number) => number, top = SY0, grow = 0): V3[] {
  const half: [number, number][] = [];
  const w = FW;
  const B = 7, N = 26;
  for (let i = 0; i <= B; i++) {
    const a = (i / B) * Math.PI / 2;
    half.push([w - rb + rb * Math.sin(a), yb + rb - rb * Math.cos(a)]);
  }
  const y0 = yb + rb, y1 = top - 0.0016;
  for (let i = 1; i <= N; i++) half.push([w, y0 + (y1 - y0) * (i / N)]);
  half.push([w - 0.0005, top - 0.0005], [w - 0.0017, top]);
  const right = half.map(([px, py]): V3 => [Math.max(0.001, px - (w - x(py))) + grow, py + (py < yb + rb ? -grow : py > y1 ? grow : 0), z]);
  return [...right, ...[...right].reverse().map(([a, b, c]): V3 => [-a, b, c])];
}

/** A panel, rib or lever in side view standing on the plane `x`, `t` thick, on the right flank. Inside `m.mirror` it is on both. */
export const plateX = (m: Mesher, x: number, t: number, fn: (t: number) => void): void => m.at([x + t / 2, 0, 0], null, () => fn(t));

export { along, rounded, steps };
