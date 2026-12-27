/**
 * What the Harrow's model files share: its key axes and stations, and its finishes. The gun is models/harrow.ts; its calibre
 * conversions and vented forend are models/harrowKits.ts. Metres, origin at the top of the pistol grip, -Z forward.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';

export const BORE = 0.046;
export const TUBE_Y = 0.0725;
export const REC_DECK_Y = 0.0755;
export const SIGHT_Y = 0.1245;
export const REAR_SIGHT_Z = 0.088;
export const EYE_TO_REAR = 0.105;

export const REC_FRONT = -0.145;
export const REC_REAR = 0.130;
export const PORT_FRONT = -0.098;
export const PORT_REAR = -0.018;

export const FRONT_SIGHT_STD = -0.436;
export const FRONT_SIGHT_SHORT = -0.398;
export const FRONT_SIGHT_LONG = -0.576;

export const TIP_AT = -0.562;
export const TIP_SHORT = -0.454;
export const TIP_LONG = -0.734;
export const SHORT_SHIFT = TIP_SHORT - TIP_AT;
export const LONG_SHIFT = TIP_LONG - TIP_AT;

export const MAG_Z = -0.086;

export const CHARGE_REST_Z = -0.290;
export const CHARGE_TRAVEL = 0.078;
export const BOLT_TRAVEL = 0.062;
export const SHORT_CHARGE_SHIFT = 0.030;
export const LONG_CHARGE_SHIFT = -0.075;

// Finishes: shiny brushed Ultramag-style nitride steel (`NITRIDE`), contrasting darker brushed steel (`COMP_NITRIDE` /
// `BARREL_STEEL`) for hardware, lower receiver and barrels, subtle TIG weld steel (`WELD`), walnut furniture, and Awl sage green
// polymer (zero edge wear so polymer never picks up bare-metal edge chips).
export const NITRIDE: Finish = { color: 0x737b85, rough: 0.32, metal: 0.9, wear: 0.18, kind: Kind.brushed };
export const COMP_NITRIDE: Finish = { ...NITRIDE, color: 0x5d646d, rough: 0.36, wear: 0.08 };
export const BARREL_STEEL: Finish = { ...NITRIDE, color: 0x565d66, rough: 0.34, metal: 0.92, wear: 0.08, heat: 1 };
// The forward cocking tube: the barrel's steel without the heat tag. On a roller-delayed gun no hot gas runs through it, so it
// never glows with the barrel under sustained fire.
export const TUBE_STEEL: Finish = { ...BARREL_STEEL, heat: 0 };
export const WELD: Finish = { color: 0x8c95a0, rough: 0.44, metal: 0.88, wear: 0.04, kind: Kind.brushed };
export const STEEL_BRIGHT: Finish = { color: 0xa4acb6, rough: 0.25, metal: 0.96, wear: 0.04, kind: Kind.brushed };
// Satin-bright, not mirror: at rough 0.11 it only reflected the dark surroundings and looked black in the port.
export const CHROME_BOLT: Finish = { color: 0xe2e6ec, rough: 0.2, metal: 1, wear: 0.04, kind: Kind.brushed };

// The shared walnut colours, with wear cut from 0.15 so the wood never shows bright white chips.
export const WALNUT: Finish = { ...F.walnut, wear: 0.04 };
export const WALNUT_DARK: Finish = { ...F.walnutDark, wear: 0.04 };

export const SAGE: Finish = { color: 0x5a604e, rough: 0.66, metal: 0.03, wear: 0 };
export const SAGE_GRIP: Finish = { color: 0x5a604e, rough: 0.82, metal: 0.02, wear: 0, kind: Kind.stipple };
export const SAGE_DARK: Finish = { color: 0x454a3c, rough: 0.72, metal: 0.04, wear: 0 };
// The SD barrel's black polymer shroud.
export const SD_POLY: Finish = { color: 0x1f2124, rough: 0.6, metal: 0.04, wear: 0 };
export const SD_GRIP: Finish = { ...SD_POLY, rough: 0.82, metal: 0.02, kind: Kind.stipple };
export const SD_DARK: Finish = { color: 0x0e0f11, rough: 0.74, metal: 0.04, wear: 0 };
/** Stitched TIG/MIG weld bead along a 3D path, giving the stamped receiver its industrial Spine v2 seams. */
export function weldBead(m: Mesher, pts: readonly V3[], r = 0.00145, pulses = 12): void {
  m.use(WELD);
  m.tube(pts, t => r * (0.80 + 0.25 * Math.sin(t * pulses * Math.PI * 2)), { seg: 5, samples: pulses * 2 });
}

/** The two metals (or, on the 5.56 receiver, the two polymers) the receiver's top is made in. */
export interface Shell { body: Finish; dark: Finish }
export const STEEL_SHELL: Shell = { body: NITRIDE, dark: COMP_NITRIDE };
export const POLY_BODY: Finish = { color: 0x1d1e21, rough: 0.56, metal: 0.04, wear: 0 };
export const POLY_DARK: Finish = { color: 0x121315, rough: 0.7, metal: 0.04, wear: 0 };
export const POLY_SHELL: Shell = { body: POLY_BODY, dark: POLY_DARK };
