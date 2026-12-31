/**
 * What the AUGER's model files share: its axes and stations, its finishes, and the 20 mm round it is built round. The gun is
 * models/auger.ts; its receiver, grip, butt, crank and bolt models/augerBody.ts, its recoil cradle, barrel, brake and bipod
 * models/augerFront.ts, its magazine models/augerMag.ts, its glass models/augerSights.ts. Metres, origin at the top of the grip, -Z forward.
 *
 * Rebuilt on 2026-12-31 (owner: "it feels like it's unloved ... the scopes are shitty ... pimp it out"). The first one copied the 20 mm
 * Solothurn part for part and came out a blue slab with its ammunition hidden. This one keeps what makes that rifle itself (the long
 * bare barrel, the flat magazine out of the left flank, the cocking crank, the hooked shoulder pad, the screw post under the butt) and
 * builds the rest as what it nearly was: a small field gun. The barrel runs in an open cradle on two hydraulic buffers and a spring,
 * the magazine is an open tray of brass, the sights stand on the middle of the gun.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import type { V2 } from '../kit/shapes';
import { rounded } from './shearParts';
import { BLACK, OXIDE, OXIDE_DEEP, STEEL_RAW } from './bodkinParts';

export const BORE = 0.0500;
/** The receiver: half width, underside, deck, its back and its front. */
export const HALF = 0.0290;
export const DECK = 0.1080;
export const BACK = 0.3600;
export const FRONT = -0.1600;
/** The cradle's nose, where the barrel leaves it, and the yoke on the barrel the two piston rods hang from. */
export const NOSE = -0.4100;
export const YOKE = -0.5140;
export const ROD_X = 0.0350;
export const ROD_Y = 0.0420;
/** The barrel's end and the brake's length ahead of it. */
export const TIP = -1.2000;
export const BRAKE_LEN = 0.1440;
export const MUZZLE = TIP - BRAKE_LEN;
/** How far the barrel and the bolt run on a shot. */
export const BARREL_KICK = 0.0850;
export const BOLT_RUN = 0.1200;
/** The crank's hub on the right flank, the arm to the knob (and the geared one's), and the ratchet wheel it turns. */
export const HUB_Y = 0.0300;
export const HUB_Z = 0.3000;
export const ARM = 0.1190;
export const ARM_GEARED = 0.1500;
export const GEAR_R = 0.0225;
/** Where the magazine's rounds start (the one next to the bolt), its middle along the bore. */
export const MAG_X = -0.0500;
export const MAG_Y = 0.0460;
export const MAG_Z = -0.0420;
/** The bipod's pivot under the nose, and a leg's length. */
export const BIPOD_Y = -0.0060;
export const BIPOD_Z = -0.3940;
/** The telescope's axis, and the reflector's aiming mark. */
export const SCOPE_Y = 0.1640;
export const MARK_Y = 0.1590;
export const MARK_Z = -0.0600;

/** Ordnance paint: worn olive over steel, rubbed through along its edges. */
export const COAT: Finish = { color: 0x50503f, rough: 0.62, metal: 0.16, wear: 0.85, kind: Kind.worn };
export const COAT_DARK: Finish = { ...COAT, color: 0x36372c };
/** The grip's old oxblood composition. */
export const BAKELITE: Finish = { color: 0x2b1712, rough: 0.36, metal: 0, wear: 0 };
export const BAKELITE_DARK: Finish = { ...BAKELITE, color: 0x180d0a, rough: 0.5 };
/** Saddle leather: the cheek rest, the straps, the wrap on the telescope. */
export const LEATHER: Finish = { color: 0x402818, rough: 0.58, metal: 0, wear: 0, kind: Kind.leather };
export const LEATHER_DARK: Finish = { ...LEATHER, color: 0x27180f };
export const THREAD: Finish = { color: 0xb09a70, rough: 0.8, metal: 0, wear: 0 };
export const BRASS: Finish = { color: 0x9a7a3a, rough: 0.30, metal: 0.95, wear: 0, kind: Kind.brushed };
export const BRASS_OLD: Finish = { color: 0x76602f, rough: 0.44, metal: 0.92, wear: 0, kind: Kind.brushed };
/** The barrel: near black, a sheen along it. It heats. */
export const GUNBARREL: Finish = { color: 0x2a2b2d, rough: 0.32, metal: 0.92, wear: 0, heat: 1, kind: Kind.brushed };
/** Ground steel that slides: the piston rods, the barrel's bearing. */
export const POLISHED: Finish = { color: 0xb4b8bc, rough: 0.16, metal: 1, wear: 0 };
export { BLACK, OXIDE, OXIDE_DEEP, STEEL_RAW, rounded };

export const AX_RIGHT = [0, Math.PI / 2, 0] as const;
export const AX_LEFT = [0, -Math.PI / 2, 0] as const;
export const AX_UP = [-Math.PI / 2, 0, 0] as const;
export const AX_DOWN = [Math.PI / 2, 0, 0] as const;

/** The receiver's cut, bottom to top on its right half. `grow` moves it outward. */
export function bodyCut(grow = 0): V2[] {
  return rounded([
    [0.0170 + grow, -grow, 0.004], [HALF + grow, 0.0110, 0.004], [HALF + grow, 0.0850, 0.005], [0.0165 + grow, DECK + grow, 0.004],
  ]);
}

/** A 20 mm round's case radius; its base and its point along Z when it lies in the magazine. */
export const CASE_R = 0.0125;
export const ROUND = { back: 0.0945, mouth: -0.0335, tip: -0.0945 } as const;

const BULLET: Finish = { color: 0x2c2d2e, rough: 0.40, metal: 0.7, wear: 0 };
const PALE: Finish = { color: 0xb9c0c8, rough: 0.20, metal: 1, wear: 0 };
const BLUE: Finish = { color: 0x24507f, rough: 0.42, metal: 0.1, wear: 0 };
const LEAD: Finish = { color: 0x74787c, rough: 0.60, metal: 0.5, wear: 0 };
const YELLOW: Finish = { color: 0xb8902a, rough: 0.5, metal: 0.05, wear: 0 };

/** One round lying along Z, point forward: the belted brass case with its primer, and a plain steel shot with a copper band. */
export function shell(m: Mesher): void {
  const R = CASE_R, b = ROUND.back;
  m.use(BRASS);
  m.lathe([
    [0.0048, b - 0.0006, 0], [0.0050, b, 0], [R - 0.0008, b], [R, b - 0.0012], [R, b - 0.0034], [R - 0.0016, b - 0.0046, 0], [R - 0.0016, b - 0.0062, 0],
    [R + 0.0007, b - 0.0078], [R + 0.0007, b - 0.0122], [R, b - 0.0130], [R - 0.0006, -0.0110], [0.0100, -0.0240], [0.0100, ROUND.mouth], [0.0092, ROUND.mouth - 0.0002, 0],
  ], 12, { chamfer: 0.0004 });
  m.use(F.copper);
  m.lathe([[0, b - 0.0006, 0], [0.0040, b - 0.0006], [0.0050, b - 0.0012, 0]], 12, { chamfer: 0.0003 });
  m.use(BULLET);
  m.lathe([[0.0095, ROUND.mouth, 0], [0.0095, -0.0600], [0.0080, -0.0750], [0.0050, -0.0880], [0.0016, -0.0940], [0, ROUND.tip, 0]], 12, { chamfer: 0.0004, smooth: 50 });
  m.use(F.copper);
  m.lathe([[0.0095, -0.0375, 0], [0.0102, -0.0379], [0.0102, -0.0425], [0.0095, -0.0429, 0]], 12, { chamfer: 0.0002 });
}

export const LOADS = ['Tungsten', 'Scab'] as const;
/** What a special load wears over the plain shot: the tungsten core's bright needle nose and blue band, the scab's blunt lead cap and yellow one. */
export function nose(m: Mesher, load: (typeof LOADS)[number]): void {
  const hard = load === 'Tungsten';
  m.use(hard ? BLUE : YELLOW);
  m.lathe([[0.0094, -0.0460, 0], [0.0101, -0.0463], [0.0101, -0.0545], [0.0094, -0.0549, 0]], 12, { chamfer: 0.0002 });
  m.use(hard ? PALE : LEAD);
  if (hard) m.lathe([[0.0094, -0.0590, 0], [0.0102, -0.0600], [0.0088, -0.0770], [0.0056, -0.0910], [0, -0.1010, 0]], 12, { chamfer: 0.0002, smooth: 50 });
  else m.lathe([[0.0094, -0.0590, 0], [0.0104, -0.0610], [0.0104, -0.0850], [0.0086, -0.0930], [0, -0.0955, 0]], 12, { chamfer: 0.0008, smooth: 50 });
}
