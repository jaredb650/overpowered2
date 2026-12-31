/**
 * What the Sabot's model files share: its axes and stations, its finishes, and the dart it is built round. The gun is models/sabot.ts;
 * its receiver, stock and bolt models/sabotBody.ts, its barrel, muzzles, coils and bipod models/sabotFront.ts, its side clip
 * models/sabotClip.ts, its glass models/sabotScopes.ts. Metres, origin near the top of the pistol grip, -Z forward.
 *
 * Rebuilt from nothing on 2026-12-30 (owner: "a skinny, futuristic, Barrett-inspired rifle that has a side-loading clip ... redesign it
 * from the ground up"). From side photographs of the real 12.7 mm rifle it takes the flow, not the outline: one straight upper body
 * from the butt to the front of the shroud, a shroud cut open so the barrel is seen sliding in it, an arrowhead brake, a bare open
 * butt. Everything is a third narrower than the real one, and the darts hang on its left flank where the player sees them.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import type { V2 } from '../kit/shapes';
import { rounded } from './shearParts';
import { BLACK, OXIDE, OXIDE_DEEP, STEEL_RAW, TUNGSTEN } from './bodkinParts';

export const BORE = 0.0530;
/** The upper body: its half width at the waist, its foot and its deck, its back end and where the shroud starts. */
export const HALF = 0.0210;
export const FOOT = 0.0265;
export const DECK = 0.0815;
export const UPPER_BACK = 0.3240;
export const UPPER_FRONT = -0.2300;
/** The slotted shroud the barrel slides in. */
export const SHROUD_FRONT = -0.5700;
export const SHROUD_HALF = 0.0196;
/** The barrel's end, and how far each muzzle device reaches ahead of it. */
export const TIP = -1.0100;
export const BRAKE_LEN = 0.1160;
export const BIG_BRAKE_LEN = 0.1720;
export const CAN_LEN = 0.2900;
/** How far the whole barrel runs back into the shroud on a shot; with the accelerator's stages on it, only as far as they clear the nose. */
export const BARREL_RUN = 0.1850;
export const COIL_RUN = 0.1120;
/** The bolt's run in its window, and the window. */
export const BOLT_RUN = 0.0880;
export const BOLT = { y: 0.0555, z0: -0.0180, z1: 0.1420 } as const;
/** The scope's axis over the bore line. */
export const SCOPE_Y = 0.1265;
/** Top of the rail, where a sight clamps. */
export const RAIL_TOP = DECK + 0.0074;

/** The coat: worn dark earth over aluminium, rubbed along its edges. Black oxide steel for everything that takes the load. */
export const COAT: Finish = { color: 0x5c564b, rough: 0.60, metal: 0.22, wear: 0.80, kind: Kind.worn };
export const COAT_DARK: Finish = { ...COAT, color: 0x3d3a33 };
export const POLY: Finish = { color: 0x232426, rough: 0.68, metal: 0.03, wear: 0.3, kind: Kind.worn };
export const STIPPLE: Finish = { color: 0x232527, rough: 0.86, metal: 0.02, wear: 0, kind: Kind.stipple };
/** The barrel: heavy, fluted, near black. It heats. */
export const FLUTED: Finish = { color: 0x26282c, rough: 0.34, metal: 0.92, wear: 0, heat: 1, kind: Kind.brushed };
export const CASE_BRASS: Finish = { color: 0x8f7038, rough: 0.32, metal: 0.95, wear: 0, kind: Kind.brushed };
/** The discarding petals: amber moulded plastic. The gun's one warm colour, and only its ammunition wears it. */
export const AMBER: Finish = { color: 0x9c5418, rough: 0.30, metal: 0.02, wear: 0 };
export const AMBER_DARK: Finish = { ...AMBER, color: 0x5a2d0c };
export const COPPER: Finish = { ...F.copperCoil, color: 0xa65a34, wear: 0 };
export { BLACK, OXIDE, OXIDE_DEEP, STEEL_RAW, TUNGSTEN, rounded };

/** The upper body's cut, bottom to top on its right half. `grow` moves it outward. */
export function upperCut(grow = 0): V2[] {
  return rounded([
    [0.0140 + grow, FOOT - grow, 0.003], [HALF + grow, FOOT + 0.0075, 0.004], [HALF + grow, 0.0670, 0.005], [0.0130 + grow, DECK + grow, 0.004],
  ]);
}

/** The case's radius, and the length of the whole round. */
export const CASE_R = 0.0113;
export const DART = { back: 0.0720, mouth: -0.0160, petals: -0.0560, tip: -0.0880 } as const;

/**
 * One round lying along Z, point forward: a bottlenecked brass case, three amber petals gripping the dart with a scoop at their front
 * for the air to tear them off by, and the bare tungsten needle out of the middle of them. `fine` false: a cheap one for the deep end
 * of the clip.
 */
export function dart(m: Mesher, fine = true): void {
  const seg = fine ? 20 : 12;
  const R = CASE_R;
  m.use(CASE_BRASS);
  m.lathe([
    [0.0040, DART.back - 0.0006, 0], [0.0044, DART.back, 0], [R - 0.0006, DART.back], [R + 0.0004, DART.back - 0.0010], [R + 0.0004, DART.back - 0.0030],
    [R - 0.0016, DART.back - 0.0038, 0], [R - 0.0016, DART.back - 0.0052, 0], [R, DART.back - 0.0066], [R - 0.0005, 0.0080], [0.0088, -0.0040], [0.0088, DART.mouth], [0.0080, DART.mouth - 0.0004, 0],
  ], seg, { chamfer: 0.0003 });
  m.use(STEEL_RAW);
  m.lathe([[0, DART.back - 0.0004, 0], [0.0034, DART.back - 0.0004], [0.0042, DART.back - 0.0012, 0]], 12, { chamfer: 0.0003 });
  // The petals: one body of three, parted by dark seams, waisted, then flared to a scoop.
  m.use(AMBER);
  m.lathe([
    [0.0080, DART.mouth, 0], [0.0083, DART.mouth - 0.0040], [0.0083, -0.0300], [0.0066, -0.0340], [0.0060, -0.0440], [0.0088, DART.petals + 0.0012],
    [0.0086, DART.petals], [0.0044, DART.petals + 0.0060, 0],
  ], seg, { chamfer: 0.0003 });
  m.use(AMBER_DARK);
  const seams = fine ? 3 : 0;
  for (let i = 0; i < seams; i++) m.at([0, 0, 0], [0, 0, Math.PI / 2 + (i * Math.PI * 2) / 3], () => m.side([
    [DART.mouth - 0.0006, 0.0050], [DART.mouth - 0.0006, 0.0086], [-0.0298, 0.0086], [-0.0340, 0.0069], [-0.0440, 0.0063], [DART.petals - 0.0004, 0.0092], [DART.petals + 0.0010, 0.0030],
  ], 0.0011, { bevel: 0 }));
  // The dart itself: a hard black needle with a bright ground point.
  m.use(TUNGSTEN);
  m.lathe([[0.0034, DART.petals + 0.0070, 0], [0.0034, DART.petals - 0.0110], [0.0026, DART.tip + 0.0140, 0]], fine ? 12 : 8, { chamfer: 0 });
  m.use(STEEL_RAW);
  m.lathe([[0.0026, DART.tip + 0.0140, 0], [0, DART.tip, 0]], fine ? 12 : 8, { chamfer: 0 });
}

/** A row of screw heads or slots: `fn` at each z. */
export const each = (zs: readonly number[], fn: (z: number, i: number) => void): void => zs.forEach(fn);
export type { V3 };
