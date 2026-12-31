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

const OLIVE: Finish = { color: 0x4b5030, rough: 0.55, metal: 0.05, wear: 0 };
const RED: Finish = { color: 0x9c2a1c, rough: 0.45, metal: 0.05, wear: 0 };
const CREAM: Finish = { color: 0xb8ad92, rough: 0.5, metal: 0.02, wear: 0 };
const ALLOY: Finish = { color: 0xa9adae, rough: 0.34, metal: 0.8, wear: 0 };

export const LOADS = ['Tungsten', 'Scab', 'Heavy', 'Near', 'Fire', 'Late'] as const;
export type Load = (typeof LOADS)[number];
/**
 * What a special load wears over the plain shot, told apart at arm's length: the tungsten core's bright needle and blue band; the scab's
 * blunt lead cap, yellow; the heavy charge's fat olive body and red tip; the proximity fuze's slotted brass cone on a cream collar; the
 * thermite's bare alloy with two red bands; the overdue shell's clockwork cap with its ticks and a red button.
 */
export function nose(m: Mesher, load: Load): void {
  const band = (f: Finish, z = -0.0460, w = 0.0088): void => { m.use(f); m.lathe([[0.0094, z, 0], [0.0102, z - 0.0003], [0.0102, z - w], [0.0094, z - w - 0.0003, 0]], 12, { chamfer: 0 }); };
  switch (load) {
    case 'Tungsten':
      band(BLUE);
      m.use(PALE);
      m.lathe([[0.0094, -0.0590, 0], [0.0102, -0.0600], [0.0088, -0.0770], [0.0056, -0.0910], [0, -0.1010, 0]], 12, { chamfer: 0.0002, smooth: 50 });
      return;
    case 'Scab':
      band(YELLOW);
      m.use(LEAD);
      m.lathe([[0.0094, -0.0590, 0], [0.0104, -0.0610], [0.0104, -0.0850], [0.0086, -0.0930], [0, -0.0955, 0]], 12, { chamfer: 0.0008, smooth: 50 });
      return;
    case 'Heavy':
      m.use(OLIVE);
      m.lathe([[0.0098, -0.0440, 0], [0.0118, -0.0470], [0.0118, -0.0760], [0.0096, -0.0860], [0.0052, -0.0930, 0]], 12, { chamfer: 0.0006, smooth: 50 });
      m.use(RED);
      m.lathe([[0.0054, -0.0920, 0], [0.0054, -0.0960], [0.0030, -0.1000], [0, -0.1005, 0]], 10, { chamfer: 0.0004 });
      return;
    case 'Near':
      band(CREAM, -0.0460, 0.0130);
      m.use(BRASS);
      m.lathe([[0.0094, -0.0620, 0], [0.0106, -0.0632], [0.0106, -0.0690], [0.0092, -0.0700], [0.0092, -0.0760], [0.0060, -0.0900], [0.0030, -0.0985], [0, -0.0990, 0]], 12, { chamfer: 0.0005 });
      m.use(BLACK);
      m.lathe([[0.0090, -0.0702, 0], [0.0096, -0.0706, 0], [0.0096, -0.0722, 0], [0.0090, -0.0726, 0]], 12, { chamfer: 0 });
      return;
    case 'Fire':
      m.use(ALLOY);
      m.lathe([[0.0096, -0.0440, 0], [0.0104, -0.0450], [0.0104, -0.0640], [0.0088, -0.0780], [0.0052, -0.0910], [0, -0.0975, 0]], 12, { chamfer: 0.0003, smooth: 50 });
      m.use(RED);
      for (const z of [-0.0500, -0.0580]) m.lathe([[0.0103, z, 0], [0.0108, z - 0.0002], [0.0108, z - 0.0044], [0.0103, z - 0.0046, 0]], 12, { chamfer: 0 });
      return;
    case 'Late':
      m.use(BRASS_OLD);
      m.lathe([[0.0094, -0.0560, 0], [0.0114, -0.0575], [0.0114, -0.0700], [0.0100, -0.0715], [0.0100, -0.0800], [0.0070, -0.0850], [0, -0.0855, 0]], 14, { chamfer: 0.0006 });
      m.use(BLACK);
      for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; m.at([Math.cos(a) * 0.0114, Math.sin(a) * 0.0114, -0.0640], [0, 0, a], () => m.box(0.0006, 0.0010, i % 2 ? 0.0050 : 0.0090, 0)); }
      m.use(RED);
      m.at([0, 0, -0.0870], null, () => m.cyl(0.0040, 0.0050, 10, 0.0008));
  }
}
