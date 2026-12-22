/**
 * The AUGER: a 20 mm anti-tank rifle of 1939, copied part for part from photographs of the real gun (docs/proposals/auger.md
 * section 6; no markings, stamps or maker's name on it, and no glow lines: the real one has none).
 *
 * Muzzle to butt, 2.05 m: a plain cylinder of a brake with five holes drilled through it from side to side behind a flared
 * collar; a long bare barrel that tapers; three turned steps and a knurled collar where it runs into its sleeve; the bipod's
 * clamp on the sleeve; an octagonal front housing; a tall slab-sided rear box with a riveted strip along its belly, the
 * ejection window and the cocking crank (a flat arm on a round hub with a black mushroom knob) on its right flank; the box
 * magazine out of the left flank with the optical sight's faceted body over it, the open sights on top of that; a brown
 * grooved pistol grip behind a deep wedge of a trigger plate; a screw-post monopod; a black beak of a shoulder pad.
 *
 * Origin at the top of the grip (the receiver's underside), -Z forward, +Y up, left is -X.
 */
import type * as THREE from 'three';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, slot, type V2 } from '../kit/shapes';
import { coil, knurl, screwX, screwY } from '../kit/details';
import { bump, hold, inCubic, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import type { ModId } from '../../../core/gameplay';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { eyepieceShade } from './optics';

// --- Sizes, metres (0.93 of the real gun) ---------------------------------------------------------

/**
 * Everything but the grip, the guard and the trigger is measured from the photographs' datum, which lies `Z0` behind the
 * model's origin (the grip's front is 22 mm behind the origin, as on the other key 4 guns, so the right hand sits the same).
 * `build` draws all of it under that shift; a point given to the rig (a socket, a sight) adds it.
 */
const Z0 = 0.016;
/** The bore's axis above the receiver's underside, the rear box's top and half width. */
const BORE = 0.045;
const TOP = 0.127;
const HALF = 0.034;
/** The rear box: its back face, and its front face where the lower octagonal front housing starts. */
const Z_REAR = 0.378;
const Z_HINGE = -0.15;
/** The front housing's face, where the round sleeve starts; its top and underside. */
const Z_FRONT = -0.389;
const FH_TOP = 0.08;
const FH_BOT = -0.002;
/** Where the bare barrel leaves the stepped collar; its bare run; the flared collar; the brake. */
const Z_ROOT = -0.682;
const BARREL_RUN = 0.725;
const CONE = 0.063;
const BRAKE = 0.115;
const Z_MUZZLE = Z_ROOT - BARREL_RUN - CONE - BRAKE;
/** The barrel's radius at the collar and at the brake's collar, and the brake's own. */
const R_ROOT = 0.021;
const R_TIP = 0.0145;
const R_BRAKE = 0.0165;
/** The butt pad's hooked tip: the rearmost point of the gun. */
const Z_BUTT = 0.4643;
/** The optical sight on the left flank: its axis, its faceted body's ends, the objective tube's mouth, the eyepiece cone's tip. */
const SX = -0.0775;
const SCOPE_Y = 0.109;
const SCOPE_Z0 = -0.15;
const SCOPE_Z1 = 0.098;
const TUBE_Z = -0.2;
const CONE_Z = 0.155;
/** The open sights on top of it: the line they share, the flip-up ring in front, the ring leaf behind. */
const SIGHT_Y = 0.152;
const FRONT_Z = -0.198;
const LEAF_Z = 0.09;
/** The magazine: where its box leaves the well block, its middle along the bore, its length, thickness and reach to the left. */
const MAG_X = -0.056;
const MAG_Y = 0.0215;
const MAG_Z = -0.0365;
const MAG_LEN = 0.235;
const MAG_THICK = 0.066;
/** The crank: its hub on the right flank and the arm's length to the knob. */
const HUB_Y = 0.03;
const HUB_Z = 0.308;
const ARM = 0.119;
const ARM_GEARED = 0.15;
/** The bipod's fore-and-aft pivot under its clamp, the yoke's half width, its drop to the leg pivots, and a leg's length. */
const BIPOD_Y = -0.013;
const BIPOD_Z = -0.464;
const YOKE = 0.05;
const YOKE_DROP = 0.045;
const LEG = 0.145;
const SPLAY = 0.5;
/** The bolt's run in the right-hand window, and the barrel's on a shot. */
const BOLT_RUN = 0.12;
const BARREL_KICK = 0.06;
/** How far up the aim the eyepiece cone stops being drawn: where the rig hides a magnified sight's tube (`INNER_AT` in rig.ts). */
const EYEPIECE_AT = 0.85;
/** How far up and back a stroke swings the crank, radians. */
const STROKE = 1.4;

export const AUGER_SIZE = {
  muzzle: Z_MUZZLE + Z0, butt: Z_BUTT + Z0, length: Z_BUTT - Z_MUZZLE, bare: BARREL_RUN, brake: BRAKE, bipod: BIPOD_Z + Z0, barrelKick: BARREL_KICK, boltRun: BOLT_RUN,
} as const;

// --- Finishes: blued steel, a brighter worn steel, and the composition and rubber ---------------------

/** The body: old blued steel, near black and neutral, so the game's cold light lands it at dark steel and not at violet. Little edge wear. */
const BLUE: Finish = { color: 0x4b4b4f, rough: 0.5, metal: 0.34, wear: 0.1, kind: Kind.satin };
/** The polished flats on it, where the bluing has gone to a brown-plum patina; and the worn grey steel along the top edges. */
const BLUE_BRIGHT: Finish = { color: 0x57504f, rough: 0.32, metal: 0.45, wear: 0.12, kind: Kind.satin };
const EDGE_STEEL: Finish = { color: 0x66686c, rough: 0.52, metal: 0.5, wear: 0.3, kind: Kind.satin };
/** Brighter worn steel: the barrel's run, the collars, the cocking piece, the crank. */
/** The barrel is the glossiest thing on the gun, a step brighter than the body; a bright ring behind the brake. */
const BARREL: Finish = { color: 0x5c6068, rough: 0.2, metal: 0.62, wear: 0.2, heat: 1, kind: Kind.satin };
const RING: Finish = { color: 0xa9adb4, rough: 0.28, metal: 0.85, wear: 0.1, kind: Kind.brushed };
const WORN: Finish = { color: 0x74777c, rough: 0.36, metal: 0.85, wear: 0.25, kind: Kind.brushed };
const WORN_DARK: Finish = { color: 0x58595d, rough: 0.44, metal: 0.55, wear: 0.25 };
const KNURL: Finish = { color: 0x717378, rough: 0.78, metal: 0.3, wear: 0.2 };
/** The magazine's dull grey phosphate. */
const PARK: Finish = { color: 0x55575a, rough: 0.66, metal: 0.4, wear: 0.3 };
const PARK_DARK: Finish = { color: 0x3d3f42, rough: 0.68, metal: 0.4, wear: 0.3 };
/** The grip's walnut-brown composition, the black knobs, the pad's rubber, the feet, the sight's aged brass. */
const GRIP: Finish = { color: 0x40291a, rough: 0.56, metal: 0, wear: 0.05 };
const GRIP_DARK: Finish = { color: 0x24160d, rough: 0.64, metal: 0, wear: 0.03 };
const AGED_BRASS: Finish = { color: 0x6b5730, rough: 0.52, metal: 0.85, wear: 0.05 };
const KNOB: Finish = { color: 0x17181b, rough: 0.42, metal: 0.05, wear: 0.2 };
const PAINT: Finish = { color: 0x1a1b1e, rough: 0.5, metal: 0.25, wear: 0.95 };
const FOOT: Finish = { color: 0x5c5e61, rough: 0.58, metal: 0.7, wear: 0.3 };
const LENS: Finish = { color: 0x0b1322, rough: 0.07, metal: 0.9, wear: 0 };
const BULLET: Finish = { color: 0x25272b, rough: 0.46, metal: 0.6, wear: 0.2 };
const TUNGSTEN: Finish = { color: 0xb9c0c8, rough: 0.22, metal: 1, wear: 0.05 };
const BAND_BLUE: Finish = { color: 0x1d4f93, rough: 0.42, metal: 0.1, wear: 0.9 };
const SCAB_GREY: Finish = { color: 0x6a6e73, rough: 0.6, metal: 0.5, wear: 0.3 };
const BAND_YELLOW: Finish = { color: 0xc2951f, rough: 0.5, metal: 0.05, wear: 0.9 };

/** A lathe's axis along +X, -X, up and down, for `Mesher.at`. */
const AX_RIGHT = [0, Math.PI / 2, 0] as const;
const AX_LEFT = [0, -Math.PI / 2, 0] as const;
const AX_UP = [-Math.PI / 2, 0, 0] as const;
const AX_DOWN = [Math.PI / 2, 0, 0] as const;

/**
 * A turned profile for a lathe hung on `AX_DOWN`: points are [radius, depth below the origin], listed from the top down. The
 * lathe wants its profile walked from +Z, which under `AX_DOWN` is the bottom, so the list is turned round.
 */
const hang = (pts: readonly (readonly [number, number, number?])[]) => [...pts].reverse();

/** A dome rivet on a flank facing +X or -X. */
function rivetX(m: Mesher, x: number, y: number, z: number, sign: 1 | -1, r = 0.0031, finish: Finish = WORN_DARK): void {
  m.at([x, y, z], [0, (sign * Math.PI) / 2, 0], () => {
    m.use(finish);
    m.lathe([[0, r * 0.6, 0], [r * 0.7, r * 0.45, 0], [r, 0, 0]], 6, { chamfer: 0 });
  });
}

// --- The receiver ---------------------------------------------------------------------------------

function receiver(m: Mesher): void {
  // The rear box: slab sides, a wide chamfer along each top edge, and a long shallow recess down the right flank for the
  // crank and the window.
  const R = HALF;
  const r3 = HALF - 0.003;
  m.use(BLUE);
  const box = poly([
    [-R + 0.004, 0], [R - 0.004, 0], [R, 0.004], [R, 0.0125, 0], [r3, 0.0145, 0], [r3, 0.0805, 0], [R, 0.0825, 0], [R, TOP - 0.014], [R - 0.014, TOP],
    [-R + 0.014, TOP], [-R, TOP - 0.014], [-R, 0.004],
  ], 0.0012, 1);
  m.at([0, 0, (Z_REAR + Z_HINGE) / 2], null, () => m.front(box, Z_REAR - Z_HINGE, { bevel: 0.001 }));
  // The recess is closed at both ends.
  m.at([HALF - 0.0016, 0.0475, Z_REAR - 0.0215], null, () => m.box(0.0034, 0.0705, 0.043, 0.0006));
  m.at([HALF - 0.0016, 0.0475, Z_HINGE + 0.0055], null, () => m.box(0.0034, 0.0705, 0.011, 0.0006));
  // Along each top chamfer the bluing is worn through to grey steel.
  m.use(EDGE_STEEL);
  for (const s of [-1, 1] as const) {
    m.at([s * (HALF - 0.007), TOP - 0.007, 0.115], [0, 0, -s * Math.PI / 4], () => m.box(0.0165, 0.0012, 0.5, 0.0004));
  }

  // The front housing: an octagon round the barrel's sleeve, lower than the box, with a raked step between their tops.
  m.use(BLUE);
  const oct = poly([[-0.018, FH_BOT], [0.018, FH_BOT], [HALF, 0.014], [HALF, FH_TOP - 0.018], [0.016, FH_TOP], [-0.016, FH_TOP], [-HALF, FH_TOP - 0.018], [-HALF, 0.014]], 0.0015, 1);
  const fhFront = Z_FRONT + 0.014;
  m.at([0, 0, (Z_HINGE + fhFront) / 2], null, () => m.front(oct, Z_HINGE - fhFront, { bevel: 0.0015 }));
  m.side(poly([[Z_HINGE + 0.004, FH_TOP - 0.008], [Z_HINGE + 0.004, TOP - 0.004, 0.003], [Z_HINGE - 0.01, TOP - 0.004, 0.004], [Z_HINGE - 0.056, FH_TOP + 0.004, 0.004], [Z_HINGE - 0.056, FH_TOP - 0.008]], 0.002, 2), 0.04, { bevel: 0.002 });
  // Its rounded cap, where the sleeve goes in.
  m.use(BLUE);
  m.at([0, BORE, 0], null, () => m.lathe([[0.03, fhFront + 0.003, 0], [0.041, fhFront + 0.003], [0.041, Z_FRONT + 0.005], [0.036, Z_FRONT - 0.003], [0.03, Z_FRONT - 0.003, 0]], 32, { chamfer: 0.0014 }));

  // The hinge the two halves swing on: a cross pin through the top front of the box, a knurled cup on its right end.
  m.use(BLUE);
  m.at([0, 0.106, -0.131], null, () => m.box(HALF * 2 - 0.02, 0.046, 0.036, 0.003, 0.006));
  m.use(WORN_DARK);
  m.at([0, 0.109, -0.131], AX_RIGHT, () => m.cyl(0.0085, HALF * 2 + 0.008, 16));
  m.at([HALF, 0.109, -0.131], AX_RIGHT, () => {
    m.lathe([[0, 0.016, 0], [0.0085, 0.016], [0.0108, 0.027], [0.0138, 0.027], [0.0165, 0.025], [0.0165, 0, 0]], 24, { chamfer: 0.0008 });
    m.at([0, 0, 0.012], null, () => knurl(m, 0.0168, 0.012, WORN_DARK, 22, 0.0007));
  });
  m.at([-HALF, 0.109, -0.131], AX_LEFT, () => m.lathe([[0, 0.006, 0], [0.008, 0.006], [0.01, 0.004], [0.01, 0, 0]], 16));

  // The top: a pointed latch plate near the back and two cover seams.
  m.use(BLUE_BRIGHT);
  m.at([0, TOP + 0.0012, 0.336], null, () => m.top(poly([[-0.009, 0.018], [-0.009, -0.006], [0, -0.022], [0.009, -0.006], [0.009, 0.018]], 0.002, 1), 0.0024, { bevel: 0.0008 }));
  screwY(m, 0, TOP + 0.0022, 0.342, 0.0028, WORN_DARK);
  m.use(F.black);
  for (const z of [0.262, -0.092]) m.at([0, TOP + 0.0002, z], null, () => m.box(0.039, 0.0006, 0.0012, 0));

  // The riveted strip along the belly: thirty on the right, the back half on the left where the magazine well leaves room.
  for (let i = 0; i < 30; i++) rivetX(m, HALF, 0.0066, -0.136 + i * 0.01725, 1);
  for (let i = 0; i < 13; i++) rivetX(m, -HALF, 0.0066, 0.157 + i * 0.01725, -1);
  rightFlank(m);
  wellBlock(m);
  lowerFrame(m);
  butt(m);
  jacket(m);
  frontLatch(m);
}

/** What sits in the right flank's recess: the cover plate over the crank's ratchet, the ejection window and its open dust cover. */
function rightFlank(m: Mesher): void {
  const floor = HALF - 0.003;
  // The plate over the ratchet, with the catch block above the knob and a raked stop at the back.
  m.use(BLUE_BRIGHT);
  m.at([floor + 0.0008, 0, 0], null, () => m.side(poly([[0.102, 0.047], [0.276, 0.047], [0.276, 0.072, 0.006], [0.268, 0.079], [0.102, 0.079]], 0.003, 2), 0.0016, { bevel: 0.0007 }));
  m.use(BLUE);
  m.at([floor + 0.003, 0.068, 0.197], null, () => m.box(0.006, 0.02, 0.022, 0.0012, 0.002));
  m.at([floor + 0.002, 0, 0], null, () => m.side(poly([[0.292, 0.058], [0.318, 0.058], [0.33, 0.07], [0.33, 0.079], [0.292, 0.079]], 0.0015, 1), 0.004, { bevel: 0.001 }));
  m.use(WORN_DARK);
  m.at([floor + 0.004, 0.062, 0.326], null, () => m.box(0.008, 0.012, 0.01, 0.0012));
  // The window: a dark mouth in a rounded frame.
  m.use(F.black);
  m.at([floor + 0.0003, 0.047, -0.022], null, () => m.box(0.0006, 0.044, 0.232, 0));
  m.use(BLUE);
  m.at([floor + 0.001, 0, 0], null, () => m.side(rect(-0.1425, 0.0205, 0.0985, 0.0735, 0.006), 0.002, { bevel: 0.0008, holes: [rect(-0.138, 0.025, 0.094, 0.069, 0.0045)] }));
  // Its dust cover stands open, flat out from the window's top edge.
  m.use(BLUE);
  m.at([HALF + 0.0115, 0.0715, -0.022], null, () => m.top(rect(-0.0135, -0.112, 0.0135, 0.112, 0.006, 2), 0.0018, { bevel: 0.0007 }));
  m.use(WORN_DARK);
  for (const z of [-0.11, -0.022, 0.066]) m.at([HALF - 0.0005, 0.0715, z], null, () => m.cyl(0.0024, 0.03, 8));
  rivetX(m, HALF + 0.0115, 0.0725, -0.022, 1, 0.002, WORN_DARK);
}

/**
 * The left flank at the magazine: the block the well is cut in, standing out from the box and hanging below its belly, the
 * magazine catch behind it, and on it the optical sight's body with the open sights along its top.
 */
function wellBlock(m: Mesher): void {
  m.use(BLUE);
  m.at([(MAG_X - HALF) / 2, 0, 0], null, () => m.side(poly([[-0.176, -0.012], [-0.162, -0.028, 0.004], [0.094, -0.028, 0.004], [0.108, -0.012], [0.108, 0.084], [-0.176, 0.084]], 0.003, 2), -MAG_X - HALF + 0.002, { bevel: 0.0016 }));
  // The mouth the magazine goes in by.
  m.use(F.black);
  m.at([MAG_X - 0.0003, MAG_Y, MAG_Z], null, () => m.box(0.0006, MAG_THICK + 0.006, MAG_LEN + 0.012, 0));
  m.use(BLUE);
  m.at([MAG_X - 0.001, 0, 0], null, () => m.side(rect(MAG_Z - MAG_LEN / 2 - 0.012, MAG_Y - MAG_THICK / 2 - 0.008, MAG_Z + MAG_LEN / 2 + 0.012, MAG_Y + MAG_THICK / 2 + 0.008, 0.005), 0.003, {
    bevel: 0.001, holes: [rect(MAG_Z - MAG_LEN / 2 - 0.004, MAG_Y - MAG_THICK / 2 - 0.002, MAG_Z + MAG_LEN / 2 + 0.004, MAG_Y + MAG_THICK / 2 + 0.002, 0.003)],
  }));
  // The shelf under the magazine and the catch behind it: a lever on a pin, its spring up to the block.
  m.use(PARK_DARK);
  m.at([MAG_X - 0.03, MAG_Y - MAG_THICK / 2 - 0.0045, MAG_Z], null, () => m.box(0.06, 0.004, MAG_LEN - 0.02, 0.001, 0.003));
  m.use(WORN_DARK);
  m.at([-HALF - 0.004, 0, 0], null, () => m.side(poly([[0.118, 0.03], [0.132, 0.03, 0.004], [0.146, 0.004, 0.004], [0.162, 0.002, 0.003], [0.162, -0.006, 0.003], [0.14, -0.006, 0.004]], 0.002, 2), 0.006, { bevel: 0.0012 }));
  m.at([-HALF - 0.008, 0.026, 0.125], AX_LEFT, () => m.cyl(0.004, 0.006, 10));
  m.at([-HALF - 0.005, 0.045, 0.128], [-Math.PI / 2 + 0.28, 0, 0], () => coil(m, 0.0032, 0.0007, 0.04, 9, WORN));
  // A plunger and its pin under the box behind the grip.
  m.at([-HALF - 0.003, -0.012, 0.21], AX_UP, () => m.cyl(0.0024, 0.03, 8));
  m.at([-HALF - 0.003, -0.027, 0.21], AX_UP, () => m.cyl(0.0042, 0.003, 10));

  sightBody(m);
}

/** The optical sight: a faceted body flush with the box's top, the objective tube out of its front, the eyepiece cone behind. */
function sightBody(m: Mesher): void {
  const hw = 0.0215;
  const cy = 0.097;
  const hh = TOP - cy;
  m.use(BLUE);
  const body = poly([[SX - hw + 0.008, cy - hh], [SX + hw - 0.008, cy - hh], [SX + hw, cy - hh + 0.008], [SX + hw, cy + hh - 0.008], [SX + hw - 0.008, cy + hh], [SX - hw + 0.008, cy + hh], [SX - hw, cy + hh - 0.008], [SX - hw, cy - hh + 0.008]], 0.0015, 1);
  m.at([0, 0, (SCOPE_Z0 + SCOPE_Z1) / 2], null, () => m.front(body, SCOPE_Z1 - SCOPE_Z0, { bevel: 0.0015 }));
  // The long slot low on its outboard face, and the bracket to the box.
  m.use(F.black);
  m.at([SX - hw - 0.0002, 0.079, (SCOPE_Z0 + SCOPE_Z1) / 2], null, () => m.side(slot(-0.09, 0, 0.09, 0, 0.0035, 4), 0.0008, { bevel: 0 }));
  m.use(BLUE);
  m.at([(MAG_X + SX + hw) / 2, 0.076, (SCOPE_Z0 + SCOPE_Z1) / 2], null, () => m.box(0.012, 0.018, 0.2, 0.002, 0.003));

  // The objective tube, two straps round it, a dark lens set back in its mouth.
  m.at([SX, SCOPE_Y, 0], null, () => {
    m.use(BLUE);
    m.lathe([[0.01, SCOPE_Z0 + 0.004, 0], [0.0185, SCOPE_Z0 + 0.004], [0.0185, TUBE_Z], [0.0162, TUBE_Z], [0.0162, TUBE_Z + 0.009], [0.006, TUBE_Z + 0.009, 0]], 28, { chamfer: 0.0008 });
    m.use(WORN_DARK);
    for (const z of [SCOPE_Z0 - 0.012, TUBE_Z + 0.012]) m.lathe([[0.0183, z + 0.004, 0], [0.0203, z + 0.004], [0.0203, z - 0.004], [0.0183, z - 0.004, 0]], 28, { chamfer: 0.0006 });
    m.use(LENS);
    m.at([0, 0, TUBE_Z + 0.0088], null, () => m.cyl(0.016, 0.0006, 24, 0));
    // The eyepiece: a black-painted cone that narrows to the eye, a ring at its root. A part of its own: aimed through the
    // open sights it is 4 cm under the eye line and a hand's width from the eye, where an eye on the target sees a blur and
    // the game would draw a black dome over the bottom of the screen, so the clip hides it once the gun is up (`animate`).
    m.part('eyepiece', [0, 0, 0], () => {
      m.use(PAINT);
      m.lathe([[0, CONE_Z - 0.006, 0], [0.006, CONE_Z - 0.006], [0.0072, CONE_Z], [0.0096, CONE_Z], [0.0186, SCOPE_Z1 + 0.017], [0.0196, SCOPE_Z1 + 0.014], [0.0196, SCOPE_Z1 - 0.002], [0.012, SCOPE_Z1 - 0.002, 0]], 28, { chamfer: 0.0008 });
      m.use(LENS);
      m.at([0, 0, CONE_Z - 0.0058], null, () => m.cyl(0.0058, 0.0005, 16, 0));
    });
  });
  // The hinge bar the flip-up ring stands on, on the tube's top.
  m.use(WORN_DARK);
  m.at([SX, SCOPE_Y + 0.0205, (SCOPE_Z0 - 0.012 + TUBE_Z + 0.012) / 2], null, () => m.box(0.008, 0.004, 0.05, 0.001));

  // Along the top: the latch bar with its ribbed thumb piece, the range drum, the elevation knob across the body with its
  // brass cap, the slide with its scale, and the rack back to the ring leaf's lug.
  m.use(BLUE_BRIGHT);
  m.at([SX, TOP + 0.0015, -0.085], null, () => m.box(0.014, 0.003, 0.11, 0.0008));
  m.use(WORN);
  m.at([SX, TOP + 0.0036, -0.124], null, () => m.box(0.0145, 0.0022, 0.028, 0.0005));
  m.use(F.black);
  for (let i = 0; i < 8; i++) m.at([SX, TOP + 0.0048, -0.135 + i * 0.0032], null, () => m.box(0.0138, 0.0006, 0.0011, 0));
  m.at([SX, TOP, -0.038], AX_UP, () => {
    m.use(WORN_DARK);
    m.lathe([[0, 0.0155, 0], [0.008, 0.0155], [0.0085, 0.0138], [0.0215, 0.0138], [0.0228, 0.0125], [0.0228, 0.002], [0.0185, 0.002], [0.0185, 0, 0]], 28, { chamfer: 0.0006 });
    m.at([0, 0, 0.0073], null, () => knurl(m, 0.0231, 0.0095, KNURL, 34, 0.0007));
    m.use(F.black);
    m.at([0, 0, 0.0157], null, () => m.box(0.009, 0.0012, 0.0005, 0));
  });
  m.at([SX + 0.004, TOP + 0.011, 0.01], AX_RIGHT, () => {
    m.use(PAINT);
    m.cyl(0.0078, 0.03, 16);
    m.at([0, 0, 0.0175], null, () => knurl(m, 0.0064, 0.005, AGED_BRASS, 16, 0.0005));
    m.use(AGED_BRASS);
    m.at([0, 0, 0.0206], null, () => m.cyl(0.0054, 0.0012, 14));
  });
  m.use(WORN_DARK);
  m.at([SX, TOP + 0.005, 0.01], null, () => m.box(0.012, 0.01, 0.012, 0.0012));
  m.use(BLUE);
  m.at([SX, TOP + 0.007, 0.03], null, () => m.box(0.03, 0.014, 0.012, 0.0014, 0.002));
  m.use(WORN);
  m.at([SX, TOP + 0.0022, 0.056], null, () => m.box(0.022, 0.0044, 0.044, 0.0008));
  m.use(F.black);
  for (let i = 0; i < 11; i++) m.at([SX, TOP + 0.0046, 0.0385 + i * 0.0036], null, () => m.box(0.0214, 0.0005, 0.0012, 0));
  m.use(WORN_DARK);
  m.at([SX + 0.0125, TOP + 0.0085, 0.06], null, () => m.box(0.003, 0.004, 0.048, 0.0006));
  for (let i = 0; i < 14; i++) m.at([SX + 0.0125, TOP + 0.011, 0.0395 + i * 0.0033], null, () => m.box(0.003, 0.0014, 0.0016, 0.0003));
  m.at([SX, TOP + 0.005, LEAF_Z], null, () => m.box(0.016, 0.01, 0.008, 0.0012));

  // A brass oiler cap on its chain, on the shelf between the sight and the box.
  m.at([MAG_X + 0.011, 0.084, -0.075], AX_UP, () => {
    knurl(m, 0.0062, 0.005, AGED_BRASS, 16, 0.0005);
    m.use(AGED_BRASS);
    m.at([0, 0, 0.0033], null, () => m.cyl(0.0056, 0.0016, 14));
  });
}

/** The frame under the receiver: a long strip raked down from a pin under the front housing into the deep trigger plate, and the guard. */
function lowerFrame(m: Mesher): void {
  m.use(BLUE);
  m.side(poly([[-0.356, 0.002], [-0.354, -0.02, 0.006], [-0.2, -0.066, 0.006], [-0.17, -0.066], [-0.12, 0.002]], 0.003, 2), 0.036, { bevel: 0.002 });
  // The trigger plate: a wedge, its front edge raked back under the strip, a step along its foot.
  m.side(poly([[-0.14, 0.002], [-0.194, -0.052, 0.006], [-0.194, -0.074, 0.005], [-0.186, -0.085, 0.005], [-0.052, -0.077, 0.008], [-0.046, -0.058, 0.006], [-0.046, 0.002]], 0.003, 2), 0.043, { bevel: 0.0022 });
  m.use(BLUE_BRIGHT);
  m.mirror(() => m.at([0.0218, 0, 0], null, () => m.side(poly([[-0.15, -0.024], [-0.178, -0.052, 0.005], [-0.178, -0.07, 0.004], [-0.066, -0.064, 0.005], [-0.066, -0.024, 0.004]], 0.003, 2), 0.0014, { bevel: 0.0006 })));
  // The pin the frame hangs from, the big pivot bush, and the plate's screws.
  m.mirror(() => {
    m.use(WORN_DARK);
    m.at([0.018, -0.012, -0.34], AX_RIGHT, () => m.lathe([[0.0035, 0.004, 0], [0.008, 0.004], [0.009, 0.0025], [0.009, 0, 0]], 16));
    m.at([0.0215, -0.008, -0.125], AX_RIGHT, () => m.lathe([[0.0035, 0.0036, 0], [0.0075, 0.0036], [0.0088, 0.002], [0.0088, 0, 0]], 16));
    screwX(m, 0.0181, -0.024, -0.213, 1, 0.0034, WORN_DARK);
    screwX(m, 0.0224, -0.05, -0.148, 1, 0.0032, WORN_DARK);
    screwX(m, 0.0224, -0.064, -0.176, 1, 0.003, WORN_DARK);
    screwX(m, 0.0224, -0.07, -0.06, 1, 0.0028, WORN_DARK);
  });
  m.use(F.black);
  m.mirror(() => {
    m.at([0.0184, -0.012, -0.34], AX_RIGHT, () => m.cyl(0.0034, 0.0086, 10, 0));
    m.at([0.0219, -0.008, -0.125], AX_RIGHT, () => m.cyl(0.0034, 0.0078, 10, 0));
  });

}

/** The guard, a thin stamped loop from the trigger plate back to the grip, and the trigger. Drawn at the model's origin, as the grip is. */
function guard(m: Mesher): void {
  m.use(BLUE);
  m.side(poly([[-0.034, -0.002], [-0.036, -0.034, 0.006], [-0.028, -0.055, 0.009], [-0.008, -0.063, 0.009], [0.015, -0.06, 0.008], [0.034, -0.042, 0.004], [0.03, -0.002]], 0.002, 2), 0.015, {
    bevel: 0.0012,
    holes: [poly([[-0.029, -0.004], [-0.031, -0.033, 0.005], [-0.025, -0.051, 0.007], [-0.008, -0.0595, 0.007], [0.0135, -0.057, 0.007], [0.0305, -0.041, 0.003], [0.0265, -0.004]], 0.002, 2)],
  });
  m.part('trigger', [0, -0.005, -0.004], () => {
    m.use(WORN_DARK);
    m.side(poly([[-0.0035, 0.004], [0.0035, 0.004], [0.0028, -0.012, 0.003], [0.006, -0.03, 0.002], [0.002, -0.0325, 0.0012], [-0.0045, -0.015, 0.004]], 0.001, 2), 0.007, { bevel: 0.0008 });
  });
}

/**
 * The grip's foot, below the receiver's underside: on the levelled right-side photograph the grip is 0.8 of the rear box's
 * height (about 10 cm).
 */
const GRIP_FOOT = -0.104;
/**
 * Where the grip's front and back edges are at height `y` (0 at the receiver's underside): raked back 15 degrees in front and a
 * little less behind, so it narrows downward, with a slight flare at the heel.
 */
const gripFront = (y: number) => 0.022 - y * 0.268;
const gripBack = (y: number) => 0.086 - y * 0.185 + 0.006 * inOut(seg(-y, -GRIP_FOOT * 0.78, -GRIP_FOOT));

/** The pistol grip: walnut-brown composition, grooved all round, sixteen grooves down its length. */
function grip(m: Mesher): void {
  const top = 0.0015;
  const foot = GRIP_FOOT;
  const n = 32;
  const h = (top - foot) / n;
  for (let i = 0; i < n; i++) {
    const y = top - (i + 0.5) * h;
    const groove = i % 2 === 1 && i < n - 1;
    const hw = groove ? 0.0149 : 0.016;
    const inset = groove ? 0.0011 : 0;
    m.use(groove ? GRIP_DARK : GRIP);
    const outline = rect(-hw, gripFront(y) + inset, hw, gripBack(y) - inset, 0.0068, 1);
    m.at([0, y, 0], null, () => m.top(outline, h + 0.0002, groove ? { bevel: 0, capFront: false, capBack: false } : { bevel: 0.0007 }));
  }
  m.use(GRIP);
  m.at([0, foot - 0.0012, 0], null, () => m.top(rect(-0.0152, gripFront(foot) + 0.001, 0.0152, gripBack(foot) - 0.001, 0.0066, 2), 0.003, { bevel: 0.0012 }));
  m.use(WORN_DARK);
  m.mirror(() => screwX(m, 0.0162, -0.054, 0.067, 1, 0.003, WORN_DARK));
}

/** The pad's outline in (z, y): a beak hooked back and up over the shoulder, hollow down its back. */
function padOutline(): V2[] {
  const back = curve([[Z_BUTT, 0.128], [Z_BUTT - 0.003, 0.117], [0.4545, 0.104], [0.4385, 0.0845], [0.4195, 0.0535], [0.4137, 0.0183], [0.4175, -0.015], [0.4245, -0.0482], [0.431, -0.078]], 4);
  const front: V2[] = [[0.427, -0.0865], [0.4075, -0.0875], [0.3985, -0.06], [0.3935, -0.041], [0.3862, -0.008], [0.3838, 0.0292], [0.3838, 0.09], [0.389, 0.127], [0.4, 0.134], [0.422, 0.1405], [0.4425, 0.1465], [0.4535, 0.147], [Z_BUTT - 0.004, 0.1435], [Z_BUTT, 0.1365]];
  return [...back, ...front];
}

/** The butt: a steel plate on the box's back, the heel block under it with its lightening cuts, and the rubber pad. */
function butt(m: Mesher): void {
  m.use(BLUE);
  m.side(poly([[Z_REAR - 0.002, TOP - 0.0015], [0.3845, TOP - 0.0015, 0.002], [0.3845, 0.03], [0.387, -0.008], [0.3945, -0.041], [0.4085, -0.086, 0.002], [0.392, -0.086], [Z_REAR - 0.002, -0.004]], 0.0012, 1), 0.06, { bevel: 0.0012 });
  // The heel: a dark core between two plates, each cut with two long slots.
  const heel: V2[] = poly([[0.318, 0.0015], [0.39, 0.0015], [0.3965, -0.045, 0.004], [0.4, -0.07, 0.004], [0.392, -0.086, 0.006], [0.338, -0.088, 0.008], [0.318, -0.07, 0.006]], 0.003, 2);
  m.use(PARK_DARK);
  m.side(heel, 0.05, { bevel: 0.0012 });
  m.use(BLUE);
  const cuts = [slot(0.3385, -0.03, 0.34, -0.07, 0.0088, 5), slot(0.365, -0.026, 0.372, -0.066, 0.0088, 5)];
  m.mirror(() => m.at([0.0268, 0, 0], null, () => m.side(heel, 0.0046, { bevel: 0.0012, holes: cuts })));
  for (const s of [-1, 1] as const) {
    for (const z of [0.328, 0.342, 0.356]) for (const y of [-0.006, -0.018]) rivetX(m, s * 0.0291, y, z, s);
  }
  // The steel lip over the pad's top.
  m.side(poly([[Z_REAR - 0.004, TOP], [0.392, TOP, 0.003], [0.424, 0.1395], [0.444, 0.1445], [0.444, 0.147], [0.423, 0.1425], [0.389, 0.1305, 0.003], [Z_REAR - 0.004, 0.13]], 0.0008, 1), 0.05, { bevel: 0.0008 });
  m.use(F.rubber);
  m.side(padOutline(), 0.06, { bevel: 0.0055, smooth: 60 });
}

/**
 * The barrel's sleeve out of the front housing and the turned steps at its mouth, all fixed: the plain sleeve with the bipod's
 * clamp, a plain ring, a flange, the knurled collar, a ring, a groove, and the stepped mouth the barrel slides in.
 */
function jacket(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(BLUE);
    m.lathe([[0.028, Z_FRONT - 0.002, 0], [0.0325, Z_FRONT - 0.002], [0.0325, -0.516], [0.028, -0.516, 0]], 24, { chamfer: 0.0008 });
    m.lathe([[0.028, -0.516, 0], [0.037, -0.516], [0.037, -0.54], [0.028, -0.54, 0]], 24, { chamfer: 0.0012 });
    m.use(BLUE_BRIGHT);
    m.lathe([[0.028, -0.54, 0], [0.043, -0.54], [0.043, -0.556], [0.028, -0.556, 0]], 28, { chamfer: 0.0016 });
    m.use(F.black);
    m.lathe([[0.028, -0.556, 0], [0.0362, -0.556, 0], [0.0362, -0.56, 0], [0.028, -0.56, 0]], 24, { chamfer: 0 });
    m.use(KNURL);
    m.lathe([[0.028, -0.56, 0], [0.0385, -0.56], [0.0385, -0.607], [0.028, -0.607, 0]], 24, { chamfer: 0.001 });
    m.at([0, 0, -0.5835], null, () => knurl(m, 0.0392, 0.044, KNURL, 40, 0.0009));
    m.use(BLUE);
    m.lathe([[0.026, -0.607, 0], [0.0365, -0.607], [0.0365, -0.632], [0.026, -0.632, 0]], 24, { chamfer: 0.0012 });
    m.use(WORN_DARK);
    m.lathe([[0.026, -0.632, 0], [0.029, -0.632, 0], [0.029, -0.64, 0], [0.026, -0.64, 0]], 24, { chamfer: 0 });
    m.use(BLUE);
    m.lathe([[0.026, -0.64, 0], [0.032, -0.64], [0.032, -0.671], [0.0258, Z_ROOT], [R_ROOT + 0.0008, Z_ROOT], [R_ROOT + 0.0008, Z_ROOT + 0.02, 0]], 24, { chamfer: 0.0012 });
    // The little latch on top of the mouth.
    m.use(WORN_DARK);
    m.at([0, 0.033, -0.656], null, () => m.box(0.006, 0.004, 0.022, 0.001));
    m.at([0, 0.0335, -0.642], null, () => m.box(0.009, 0.005, 0.005, 0.001));

    // The bipod's clamp: a band round the sleeve, its lug below, the cross bolt the bipod swings on.
    m.use(WORN_DARK);
    m.lathe([[0.0325, -0.443, 0], [0.041, -0.443], [0.041, -0.486], [0.0325, -0.486, 0]], 24, { chamfer: 0.0016 });
    m.use(F.black);
    m.at([0, 0, BIPOD_Z], null, () => m.lathe([[0.0412, 0.001, 0], [0.0412, -0.001, 0]], 24, { chamfer: 0 }));
  });
  m.use(WORN_DARK);
  m.at([0, 0, BIPOD_Z], null, () => m.side(poly([[-0.016, 0.012], [0.016, 0.012], [0.012, BIPOD_Y - 0.008, 0.005], [-0.012, BIPOD_Y - 0.008, 0.005]], 0.002, 2), 0.02, { bevel: 0.0014 }));
}

/** The latch lever on the front housing's top left: a bracket and a hooked lever lying back from it. */
function frontLatch(m: Mesher): void {
  m.use(WORN_DARK);
  m.at([-0.013, 0, 0], null, () => {
    m.side(poly([[-0.335, FH_TOP - 0.002], [-0.3, FH_TOP - 0.002], [-0.3, FH_TOP + 0.01, 0.003], [-0.318, FH_TOP + 0.016, 0.004], [-0.335, FH_TOP + 0.012, 0.003]], 0.0015, 2), 0.016, { bevel: 0.0012 });
    m.use(BLUE_BRIGHT);
    m.side(poly([[-0.322, FH_TOP + 0.012], [-0.312, FH_TOP + 0.019, 0.003], [-0.262, FH_TOP + 0.007, 0.004], [-0.243, FH_TOP - 0.006, 0.003], [-0.236, FH_TOP - 0.004, 0.002], [-0.24, FH_TOP + 0.006, 0.003], [-0.262, FH_TOP + 0.0125, 0.004], [-0.314, FH_TOP + 0.024, 0.003], [-0.326, FH_TOP + 0.018, 0.003]], 0.0012, 2), 0.009, { bevel: 0.001 });
  });
  m.use(WORN_DARK);
  m.at([-0.013, FH_TOP + 0.011, -0.318], AX_RIGHT, () => m.cyl(0.0028, 0.02, 8));
  // The matching seat on the right, without a lever.
  m.at([0.013, 0, 0], null, () => m.side(poly([[-0.33, FH_TOP - 0.002], [-0.292, FH_TOP - 0.002], [-0.292, FH_TOP + 0.007, 0.003], [-0.33, FH_TOP + 0.007, 0.003]], 0.0015, 2), 0.012, { bevel: 0.001 }));
}

// --- The barrel -----------------------------------------------------------------------------------

/** A corner-true angle round a hole's cell: `u` 0..1 lands on the cell's four corners at the eighths, so the patch has square corners. */
function cellAngle(u: number, corner: number): number {
  const k = ((u % 1) + 1) % 1 * 8;
  const i = Math.floor(k);
  const f = k - i;
  // Eight spans: corner to mid-edge to corner, round the cell from its +Z, +Y corner's side.
  const marks = [0, corner, Math.PI / 2, Math.PI - corner, Math.PI, Math.PI + corner, Math.PI * 1.5, Math.PI * 2 - corner, Math.PI * 2];
  return marks[i]! + (marks[i + 1]! - marks[i]!) * f;
}

/**
 * The brake, built along -Z from the origin (its back face) on the bore's axis: one plain cylinder with five round holes
 * drilled clean through it from flank to flank, a flat front face round the bore. The flanks are patches fitted round each
 * hole, the top and bottom are turned arcs, and each hole has its own wall, so the holes are true and one sees through them.
 */
function brake(m: Mesher): void {
  const R = R_BRAKE;
  const rh = 0.0078;
  const bore = 0.0108;
  const pitch = 0.0215;
  const band = 0.0096;
  const phi = Math.asin(band / R);
  const first = -BRAKE + 0.013;
  const cells0 = first - pitch / 2;
  const cells1 = first + 4 * pitch + pitch / 2;
  m.use(BLUE);
  // The solid ring behind the holes and the lip in front of them, with the flat face and the bore's wall.
  m.lathe([[bore, 0, 0], [R, 0], [R, cells1, 0]], 28, { chamfer: 0.0008 });
  m.lathe([[R, cells0, 0], [R, -BRAKE], [bore, -BRAKE], [bore, 0, 0]], 28, { chamfer: 0.0009 });
  // Top and bottom over the holes.
  m.lathe([[R, cells1, 0], [R, cells0, 0]], 10, { chamfer: 0, a0: phi, a1: Math.PI - phi });
  m.lathe([[R, cells1, 0], [R, cells0, 0]], 10, { chamfer: 0, a0: Math.PI + phi, a1: Math.PI * 2 - phi });
  const corner = Math.atan2(band, pitch / 2);
  for (let i = 0; i < 5; i++) {
    const zc = first + i * pitch;
    for (const s of [1, -1] as const) {
      m.use(BLUE);
      m.surface(24, 2, (u, v, out) => {
        const a = cellAngle(u, corner);
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const edge = Math.min(pitch / 2 / Math.max(Math.abs(c), 1e-6), band / Math.max(Math.abs(sn), 1e-6));
        const r = rh + (edge - rh) * v;
        const y = r * sn;
        out.set(s * Math.sqrt(R * R - y * y), y, zc + r * c);
      }, { wrapU: true, flip: s < 0, edge: (_u, v) => (v < 0.01 ? 1 : 0) });
    }
    // The hole's wall, from flank to flank.
    m.use(F.barrelBlack);
    m.surface(20, 1, (u, v, out) => {
      const a = u * Math.PI * 2;
      const y = rh * Math.sin(a);
      const x = Math.sqrt(R * R - y * y);
      out.set(-x + 2 * x * v, y, zc + rh * Math.cos(a));
    }, { wrapU: true, flip: true });
  }
}

function barrel(m: Mesher): void {
  m.part('barrel', [0, BORE, Z_ROOT], () => {
    // The run: a plain tube that tapers, with 9 cm of it inside the collar so the mouth never shows a gap.
    m.use(BARREL);
    m.lathe([[R_ROOT, 0.09, 0], [R_ROOT, 0], [R_ROOT - 0.003, -0.2], [R_TIP + 0.0012, -0.48], [R_TIP, -BARREL_RUN, 0]], 22, { chamfer: 0, smooth: 60 });
    // The collar behind the brake: a ring with a locking flat, then a cone flared forward to a rim wider than the brake.
    m.at([0, 0, -BARREL_RUN], null, () => {
      m.use(BLUE);
      m.lathe([[R_TIP, 0.002, 0], [0.0178, 0], [0.0178, -0.026], [0.0158, -0.029], [0.0228, -0.052], [0.0228, -0.057], [R_BRAKE, -CONE], [0.012, -CONE, 0]], 22, { chamfer: 0.0008 });
      m.use(RING);
      m.lathe([[0.0176, -0.003, 0], [0.0186, -0.004], [0.0186, -0.022], [0.0176, -0.023, 0]], 22, { chamfer: 0.0005 });
      m.at([0, 0, -CONE], null, () => brake(m));
    });
  });
}

// --- The magazine, the crank, the bolt ------------------------------------------------------------------

/**
 * A 20 mm round lying along Z, its head at +Z and the middle of its length at the origin: a long belted brass case with a
 * short shoulder. The bullet is the caller's (`bulletStd`, `bulletTungsten`, `bulletScab`).
 */
function roundCase(m: Mesher): void {
  m.use(F.brass);
  m.lathe([[0, 0.0945, 0], [0.0118, 0.0945], [0.0125, 0.0935], [0.0125, 0.091], [0.0112, 0.0895], [0.0132, 0.0875], [0.0132, 0.083], [0.0125, 0.082], [0.0119, -0.012], [0.0098, -0.026], [0.0097, -0.0335, 0]], 14, { chamfer: 0.0005 });
}
function bulletStd(m: Mesher): void {
  m.use(BULLET);
  m.lathe([[0.0097, -0.0335, 0], [0.0093, -0.035], [0.0093, -0.062], [0.0078, -0.076], [0.0048, -0.088], [0.0016, -0.094], [0, -0.0945, 0]], 14, { chamfer: 0.0004, smooth: 50 });
  m.use(F.copper);
  m.lathe([[0.0094, -0.038, 0], [0.0098, -0.0385], [0.0098, -0.0425], [0.0094, -0.043, 0]], 14, { chamfer: 0 });
}
function bulletTungsten(m: Mesher): void {
  m.use(BULLET);
  m.lathe([[0.0097, -0.0335, 0], [0.0093, -0.035], [0.0093, -0.062], [0.0078, -0.074, 0]], 14, { chamfer: 0.0004 });
  m.use(BAND_BLUE);
  m.lathe([[0.0094, -0.044, 0], [0.0098, -0.0445], [0.0098, -0.0545], [0.0094, -0.055, 0]], 14, { chamfer: 0 });
  m.use(TUNGSTEN);
  m.lathe([[0.0078, -0.074, 0], [0.006, -0.082], [0.0032, -0.091], [0.0008, -0.0965], [0, -0.097, 0]], 14, { chamfer: 0, smooth: 50 });
}
function bulletScab(m: Mesher): void {
  m.use(SCAB_GREY);
  m.lathe([[0.0097, -0.0335, 0], [0.0093, -0.035], [0.0093, -0.066], [0.0086, -0.074], [0.0062, -0.0795], [0, -0.081, 0]], 14, { chamfer: 0.0005, smooth: 50 });
  m.use(BAND_YELLOW);
  m.lathe([[0.0094, -0.044, 0], [0.0098, -0.0445], [0.0098, -0.0545], [0.0094, -0.055, 0]], 14, { chamfer: 0 });
}

/** Where the two rounds at the magazine's lips lie, in the magazine's frame: the top one proud of the lips, the next behind and below it. */
const ROUND0 = [0.0185, 0.008, 0] as const;
const ROUND1 = [0.0005, -0.01, 0] as const;

/**
 * The magazine: a flat steel box out of the left flank, ten pressed ribs across its top and its underside, its outer end
 * raked and its back edge slanted. It is drawn about the point where it leaves the well block; +X is into the gun. Its
 * inner end, inside the gun until the magazine is out, is open between two lips with the top round standing proud.
 */
function magazine(m: Mesher): void {
  const hl = MAG_LEN / 2;
  const hy = MAG_THICK / 2;
  m.part('mag', [MAG_X, MAG_Y, MAG_Z], () => {
    m.use(PARK);
    const plan = poly([[0, -hl], [0, hl], [-0.15, hl - 0.019, 0.008], [-0.128, -hl, 0.008]], 0.004, 2);
    m.top(plan, MAG_THICK, { bevel: 0.0028 });
    // The lips: top and bottom plates and the two end walls round the top rounds.
    for (const s of [-1, 1]) m.at([0.0005, s * (hy - 0.0012), 0], null, () => m.top(rect(-0.003, -hl, 0.014, hl, 0.003, 1), 0.0024, { bevel: 0.0008 }));
    for (const s of [-1, 1]) m.at([0, 0, s * (hl - 0.0012)], null, () => m.front(poly([[-0.003, -hy], [0.014, -hy], [0.027, -hy + 0.014, 0.006], [0.027, hy - 0.014, 0.006], [0.014, hy], [-0.003, hy]], 0.002, 2), 0.0024, { bevel: 0.0008 }));
    m.use(F.black);
    m.at([0.0003, 0, 0], null, () => m.box(0.0006, MAG_THICK - 0.005, MAG_LEN - 0.005, 0));
    // The stepped band round the inner end, with its keyhole.
    m.use(PARK_DARK);
    for (const s of [-1, 1]) m.at([-0.016, s * (hy + 0.0006), 0], null, () => m.top(rect(-0.015, -hl + 0.002, 0.015, hl - 0.002, 0.003, 1), 0.0016, { bevel: 0.0006 }));
    m.use(F.black);
    m.at([-0.018, hy + 0.0015, 0.012], null, () => m.top([...circle(0, 0, 0.0034, 12)], 0.0004, { bevel: 0 }));
    m.at([-0.024, hy + 0.0015, 0.012], null, () => m.box(0.008, 0.0004, 0.0032, 0));
    // The ribs, pressed proud of both big faces: each runs out to the raked end.
    m.use(PARK);
    for (let i = 0; i < 10; i++) {
      const z = -hl + 0.021 + i * 0.0208;
      const end = -0.128 - ((z + hl) / (2 * hl - 0.019)) * 0.022 + 0.013;
      for (const s of [-1, 1]) m.at([0, s * (hy + 0.0004), 0], null, () => m.top(slot(-0.04, z, end, z, 0.0041, 3), 0.0024, { bevel: 0.0011 }));
    }
    // The floor plate along the outer end and its catch.
    m.use(PARK_DARK);
    m.at([-0.139, 0, -0.0095], [0, -0.1015, 0], () => m.box(0.004, MAG_THICK + 0.004, MAG_LEN - 0.03, 0.001, 0.002));

    // Each round carries its own bullet: the plain one, and the two special loads' in its place (mods `augerTungsten`, `augerScab`).
    m.part('r0', ROUND0, () => {
      roundCase(m);
      m.part('tipStd', [0, 0, 0], () => bulletStd(m));
      m.part('tipTungsten', [0, 0, 0], () => bulletTungsten(m));
      m.part('tipScab', [0, 0, 0], () => bulletScab(m));
    });
    m.part('r1', ROUND1, () => {
      roundCase(m);
      m.part('tipStd1', [0, 0, 0], () => bulletStd(m));
      m.part('tipTungsten1', [0, 0, 0], () => bulletTungsten(m));
      m.part('tipScab1', [0, 0, 0], () => bulletScab(m));
    });
    // The rounds are inside the gun while the magazine is, so a special load also shows as a thin band of its colour along
    // the top lip of the magazine's outer end (an ammunition cue, as a loader would paint one; not a marking): over the edge,
    // so it reads from above in the hands and from the flank in the shop.
    for (const [name, finish] of [['bandTungsten', BAND_BLUE], ['bandScab', BAND_YELLOW]] as const) {
      m.part(name, [-0.139, hy, -0.0095], () => {
        m.use(finish);
        m.at([0, 0, 0], [0, -0.1015, 0], () => {
          m.at([0.006, 0.0006, 0], null, () => m.box(0.007, 0.001, MAG_LEN - 0.05, 0.0002));
          m.at([-0.0024, -0.004, 0], null, () => m.box(0.001, 0.007, MAG_LEN - 0.05, 0.0002));
        });
      });
    }
  });
}

/** A crank's hub on the origin, its axis out to +X (the lathe's +Z): a thick boss with a hole through its middle. */
function hub(m: Mesher, r: number, out: number): void {
  m.use(WORN_DARK);
  m.lathe([[0.0062, out - 0.004, 0], [0.0062, out], [r - 0.003, out], [r, out - 0.003], [r, 0, 0]], 28, { chamfer: 0.0009 });
  m.use(F.black);
  m.at([0, 0, out - 0.0042], null, () => m.cyl(0.0062, 0.0006, 14, 0));
}

/**
 * The cocking crank on the right flank: a flat arm on a round hub, a black mushroom knob at its end, lying forward along
 * the recess. It turns on the hub (rotation.x: up and back). `crankGrip` is the knob's own frame: it is turned back by the
 * same angle, so a hand on the knob keeps its wrist while the arm swings.
 */
function crank(m: Mesher): void {
  const flank = HALF - 0.003;
  m.part('crank', [flank, HUB_Y, HUB_Z], () => {
    m.part('crankStd', [0, 0, 0], () => {
      m.at([0, 0, 0], AX_RIGHT, () => hub(m, 0.0205, 0.019));
      m.use(BLUE_BRIGHT);
      m.at([0.0105, 0, 0], null, () => m.side(poly([[0.004, -0.0145], [0.004, 0.0145], [-ARM, 0.014, 0.009], [-ARM - 0.012, 0.003, 0.009], [-ARM, -0.008, 0.009]], 0.003, 2), 0.006, { bevel: 0.0014 }));
      m.at([0, 0.003, -ARM], AX_RIGHT, () => {
        m.use(WORN_DARK);
        m.lathe([[0, 0.03, 0], [0.0058, 0.03], [0.0058, 0.0135, 0]], 14, { chamfer: 0.0006 });
        m.use(F.brass);
        m.lathe([[0.0058, 0.03, 0], [0.0082, 0.0296], [0.0082, 0.0262], [0.0058, 0.0258, 0]], 16, { chamfer: 0.0003 });
        m.use(KNOB);
        m.lathe([[0, 0.0525, 0], [0.0075, 0.0525], [0.0165, 0.05], [0.0222, 0.0445], [0.0235, 0.039], [0.021, 0.0345], [0.012, 0.031], [0.0082, 0.0296, 0]], 26, { chamfer: 0.0008, smooth: 50 });
        m.use(WORN);
        m.lathe([[0, 0.0532, 0], [0.0034, 0.0532], [0.0034, 0.0523, 0]], 10, { chamfer: 0.0002 });
      });
    });
    // The geared crank (mod `augerCrank`): a gear case over the hub, a longer cranked arm, a ball for a knob.
    m.part('crankGeared', [0, 0, 0], () => {
      m.at([0, 0, 0], AX_RIGHT, () => {
        m.use(BLUE);
        m.lathe([[0, 0.02, 0], [0.027, 0.02], [0.03, 0.017], [0.03, 0, 0]], 30, { chamfer: 0.0012 });
        m.use(WORN_DARK);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.26;
          m.at([Math.cos(a) * 0.0245, Math.sin(a) * 0.0245, 0.02], null, () => m.cyl(0.0024, 0.0022, 8));
        }
        m.at([0, 0, 0.02], null, () => hub(m, 0.012, 0.011));
      });
      m.use(WORN);
      m.at([0.0265, 0, 0], null, () => m.side(poly([[0.006, -0.011], [0.006, 0.011], [-0.05, 0.0105, 0.008], [-ARM_GEARED, 0.0125, 0.008], [-ARM_GEARED - 0.011, 0.003, 0.008], [-ARM_GEARED, -0.0065, 0.008], [-0.05, -0.0085, 0.008]], 0.003, 2), 0.0058, { bevel: 0.0014 }));
      m.at([0, 0.003, -ARM_GEARED], AX_RIGHT, () => {
        m.use(WORN_DARK);
        m.lathe([[0, 0.046, 0], [0.0052, 0.046], [0.0052, 0.029, 0]], 14, { chamfer: 0.0006 });
        m.use(KNOB);
        m.lathe([[0, 0.084, 0], [0.008, 0.0825], [0.015, 0.0775], [0.0188, 0.07], [0.0195, 0.065], [0.0188, 0.06], [0.015, 0.0525], [0.008, 0.0475], [0.0052, 0.046, 0]], 24, { chamfer: 0, smooth: 60 });
      });
    });
    m.part('crankGrip', [0.046, 0.003, -ARM], () => { /* the knob's frame: a hand socket only */ });
  });
}

/** The cocking piece seen in the right-hand window: the bolt carrier's flank, a lug on it. It runs back along the window. */
function bolt(m: Mesher): void {
  m.part('bolt', [HALF - 0.016, BORE + 0.002, -0.078], () => {
    m.use(WORN);
    m.lathe([[0, 0.052, 0], [0.0148, 0.052], [0.0165, 0.05], [0.0165, -0.05], [0.0148, -0.052], [0, -0.052, 0]], 24, { chamfer: 0.0008, a0: -1.1, a1: 1.1 });
    m.use(WORN_DARK);
    m.at([0.0162, 0.004, 0.03], null, () => m.box(0.0032, 0.01, 0.022, 0.0008));
    m.use(F.black);
    for (const z of [-0.02, -0.006]) m.at([0.0166, 0, z], null, () => m.box(0.0006, 0.018, 0.0016, 0));
  });
}

// --- Bipod, monopod ---------------------------------------------------------------------------------

/** One bipod leg hanging from the origin (its pivot on the yoke): a slim tube, a ball at its foot, a dish the size of a saucer. */
function leg(m: Mesher, side: 1 | -1, spade: string): void {
  m.at([0, 0, 0], AX_DOWN, () => {
    m.use(WORN_DARK);
    m.lathe(hang([[0, -0.004, 0], [0.011, -0.004], [0.011, 0.012], [0.0078, 0.016], [0.0078, LEG - 0.02], [0.0098, LEG - 0.018], [0.0098, LEG - 0.01], [0.006, LEG - 0.006], [0.0085, LEG + 0.002], [0.006, LEG + 0.01], [0, LEG + 0.011, 0]]), 12, { chamfer: 0.0008 });
    m.use(WORN);
    m.lathe(hang([[0.0078, 0.05, 0], [0.0092, 0.051], [0.0092, 0.058], [0.0078, 0.059, 0]]), 12, { chamfer: 0.0004 });
  });
  // The dish, on its ball joint: tipped part way back to level, so it sits near flat when the legs are spread.
  m.at([0, -LEG - 0.006, 0], [0, 0, -side * 0.28], () => {
    m.at([0, 0, 0], AX_DOWN, () => {
      m.use(FOOT);
      m.lathe(hang([[0.004, -0.004, 0], [0.0105, -0.004, 0], [0.036, 0.002], [0.0375, 0.0035], [0.0375, 0.0055], [0.03, 0.0105], [0.012, 0.0135], [0, 0.014, 0]]), 22, { chamfer: 0.0006, smooth: 50 });
    });
    // The spade under it (mod `augerBipod`): a pointed blade that digs in.
    m.part(spade, [0, -0.012, 0], () => {
      m.use(WORN_DARK);
      m.at([0, 0, 0], AX_DOWN, () => m.lathe(hang([[0.006, -0.002, 0], [0.018, -0.002], [0.018, 0.004], [0.006, 0.006, 0]]), 14, { chamfer: 0.0006 }));
      m.use(WORN);
      m.front(poly([[-0.017, 0], [0.017, 0], [0.013, -0.03, 0.004], [0, -0.052, 0.002], [-0.013, -0.03, 0.004]], 0.0015, 2), 0.004, { bevel: 0.0014 });
      m.side(poly([[-0.01, 0], [0.01, 0], [0.001, -0.036, 0.002], [-0.001, -0.036, 0.002]], 0.001, 1), 0.003, { bevel: 0.001 });
    });
  });
}

/**
 * The bipod, drawn hanging down from its fore-and-aft pivot under the clamp: a neck, a yoke across, and a leg off each end.
 * At rest it is folded forward under the collars (rotation.x a quarter turn) with the legs together; braced, it hangs and
 * the legs spread (`legL`, `legR`, rotation.z).
 */
function bipod(m: Mesher): void {
  m.part('bipod', [0, BIPOD_Y, BIPOD_Z], () => {
    m.use(WORN_DARK);
    m.at([0, 0, 0], AX_RIGHT, () => m.cyl(0.0052, 0.03, 12));
    m.mirror(() => m.at([0.015, 0, 0], AX_RIGHT, () => m.lathe([[0, 0.0032, 0], [0.006, 0.0032], [0.0072, 0.0018], [0.0072, 0, 0]], 12)));
    m.at([0, 0, 0], AX_DOWN, () => {
      m.lathe(hang([[0.0095, -0.006, 0], [0.0095, 0.024], [0.014, 0.026], [0.014, 0.033], [0.0105, 0.035], [0.0105, YOKE_DROP - 0.008, 0]]), 18, { chamfer: 0.0008 });
    });
    m.at([0, -YOKE_DROP, 0], AX_RIGHT, () => m.cyl(0.0105, YOKE * 2 - 0.012, 16));
    m.mirror(() => m.at([YOKE, -YOKE_DROP, 0], null, () => {
      m.use(WORN_DARK);
      m.cyl(0.0125, 0.02, 16);
      m.use(WORN);
      m.at([0, 0, 0.0102], null, () => m.cyl(0.0048, 0.0018, 10));
    }));
    m.part('legL', [-YOKE, -YOKE_DROP, 0], () => leg(m, -1, 'spades'));
    m.part('legR', [YOKE, -YOKE_DROP, 0], () => leg(m, 1, 'spadesR'));
  });
}

/** The monopod under the butt: a clevis on the belly, a screw post with a knurled sleeve, a dish foot. */
function monopod(m: Mesher): void {
  m.part('monopod', [0, 0, 0.308], () => {
    m.use(BLUE);
    m.side(poly([[-0.024, 0.0015], [0.024, 0.0015], [0.024, -0.02, 0.006], [0.012, -0.036, 0.008], [-0.012, -0.036, 0.008], [-0.024, -0.02, 0.006]], 0.003, 2), 0.036, { bevel: 0.0018 });
    m.mirror(() => {
      m.use(WORN_DARK);
      m.at([0.018, -0.022, 0], AX_RIGHT, () => m.lathe([[0.003, 0.0034, 0], [0.007, 0.0034], [0.0082, 0.002], [0.0082, 0, 0]], 14));
    });
    m.at([0, 0, 0], AX_DOWN, () => {
      m.use(WORN_DARK);
      m.lathe(hang([[0.009, 0.03, 0], [0.011, 0.034], [0.011, 0.046], [0.0185, 0.048], [0.02, 0.0505], [0.02, 0.055], [0.0185, 0.0575], [0.0105, 0.06], [0.0105, 0.084, 0]]), 16, { chamfer: 0.0007 });
      m.use(KNURL);
      m.lathe(hang([[0.0105, 0.082, 0], [0.0205, 0.084], [0.0213, 0.086], [0.0213, 0.152], [0.0205, 0.154], [0.0105, 0.156, 0]]), 18, { chamfer: 0.0008 });
      m.at([0, 0, 0.119], null, () => knurl(m, 0.0216, 0.058, KNURL, 26, 0.0008));
      m.use(WORN_DARK);
      m.lathe(hang([[0.0105, 0.156, 0], [0.0105, 0.164], [0.0125, 0.166], [0.0125, 0.17, 0]]), 14, { chamfer: 0.0006 });
      m.use(FOOT);
      m.lathe(hang([[0.0125, 0.168, 0], [0.041, 0.1745], [0.043, 0.176], [0.043, 0.178], [0.035, 0.183], [0.014, 0.186], [0, 0.1865, 0]]), 22, { chamfer: 0.0006, smooth: 50 });
    });
  });
}

// --- Sights: the open ones, and the telescope's fittings (mod `augerScope`) -----------------------------

function sights(m: Mesher): void {
  // The flip-up ring on the objective tube: a ring on a stalk, a post up to its middle. The post's tip is the aiming point.
  const hingeY = SCOPE_Y + 0.0225;
  m.part('frontPost', [SX, hingeY, FRONT_Z], () => {
    const up = SIGHT_Y - hingeY;
    m.use(WORN_DARK);
    m.at([0, 0, 0.002], AX_RIGHT, () => m.cyl(0.0026, 0.012, 10));
    m.at([0, 0.004, 0], null, () => m.box(0.007, 0.008, 0.0028, 0.0008));
    m.use(BLUE);
    m.at([0, up, 0], null, () => m.pipe(0.0168, 0.0142, 0.0028, 28));
    m.use(WORN_DARK);
    m.at([0, up - 0.0071, 0], null, () => m.box(0.0014, 0.0142, 0.002, 0.0003));
    m.use(WORN);
    m.at([0, up - 0.0006, 0], null, () => m.box(0.0022, 0.0012, 0.0022, 0.0003));
  });
  // The ring leaf at the back of the rack: a thin ring the front one sits inside. It folds forward when the telescope is used.
  const leafY = TOP + 0.0105;
  m.part('rearLeaf', [SX, leafY, LEAF_Z], () => {
    const up = SIGHT_Y - leafY;
    m.use(WORN_DARK);
    m.at([0, 0, 0], AX_RIGHT, () => m.cyl(0.0024, 0.017, 10));
    m.at([0, (up - 0.0062) / 2, 0], null, () => m.box(0.0036, up - 0.0062, 0.002, 0.0005));
    m.use(BLUE);
    m.at([0, up, 0], null, () => m.pipe(0.0064, 0.005, 0.002, 20));
  });

  // The telescope's fittings: a rubber eyecup over the cone with the eye lens and the reticle in it, and (`scopeInner`,
  // hidden once the eye is at the cup) a hood on the objective.
  m.part('scope', [SX, SCOPE_Y, CONE_Z], () => {
    m.use(F.rubber);
    m.lathe([[EYE_R + 0.0005, EYE_BACK, 0], [0.0228, EYE_BACK], [0.0238, EYE_BACK - 0.003], [0.0222, EYE_BACK - 0.02], [0.0152, -0.02], [0.0118, -0.03], [0.0102, -0.03, 0], [0.012, -0.018], [EYE_R + 0.0005, EYE_GLASS - 0.002], [EYE_R + 0.0005, EYE_BACK, 0]], 32, { chamfer: 0.0006, smooth: 50 });
    m.use(WORN_DARK);
    m.lathe([[0.0153, -0.019, 0], [0.0164, -0.0195], [0.0164, -0.0245], [0.0136, -0.025, 0]], 28, { chamfer: 0.0004 });
    m.sightGlass(() => m.at([0, 0, EYE_GLASS], null, () => m.cyl(EYE_R, 0.0005, 32, 0)));
    // The reticle: three posts and a fine cross, unlit black, drawn through the eyepiece's mask.
    m.glow('reticle', () => m.at([0, 0, EYE_GLASS - 0.001], null, () => {
      m.prism(rect(-0.0145, -0.0006, -0.0034, 0.0006, 0), 0.0002, { bevel: 0 });
      m.prism(rect(0.0034, -0.0006, 0.0145, 0.0006, 0), 0.0002, { bevel: 0 });
      m.prism(rect(-0.0006, -0.0145, 0.0006, -0.0034, 0), 0.0002, { bevel: 0 });
      m.prism(rect(-0.0034, -0.00012, 0.0034, 0.00012, 0), 0.0002, { bevel: 0 });
      m.prism(rect(-0.00012, -0.0034, 0.00012, 0.0034, 0), 0.0002, { bevel: 0 });
    }));
    m.part('scopeInner', [0, 0, TUBE_Z - CONE_Z], () => {
      m.use(WORN_DARK);
      m.lathe([[0.0186, 0.008, 0], [0.021, 0.008], [0.021, 0, 0], [0.0186, 0, 0]], 28, { chamfer: 0.0006 });
      m.use(BLUE);
      m.lathe([[0.019, 0.0005, 0], [0.0215, 0.0005], [0.0222, -0.052], [0.0202, -0.052], [0.0196, -0.004], [0.006, -0.004, 0]], 28, { chamfer: 0.0006 });
      m.use(LENS);
      m.at([0, 0, -0.0042], null, () => m.cyl(0.0194, 0.0005, 24, 0));
    });
  });
}

/** The eyecup's back face and the eye lens, in the `scope` part's frame (its origin is the cone's tip), and the lens's clear radius. */
const EYE_BACK = 0.03;
const EYE_GLASS = 0.012;
const EYE_R = 0.0165;
/** From the eye to the eyecup's back face when aimed through the telescope. */
const EYE_RELIEF = 0.055;

// --- Model ----------------------------------------------------------------------------------------

function build(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0014;
  m.at([0, 0, Z0], null, () => {
    receiver(m);
    barrel(m);
    magazine(m);
    crank(m);
    bolt(m);
    bipod(m);
    monopod(m);
    sights(m);
  });
  guard(m);
  grip(m);
  const model = new Model(m, kit.mats, { glows: { reticle: [0x000000, 1] } });
  model.socket('muzzle', [0, 0, -BARREL_RUN - CONE - BRAKE], [0, 0, 0], 'barrel');
  model.socket('eject', [HALF + 0.004, BORE + 0.002, -0.03 + Z0]);
  eyepieceShade(model, 'scope', [0, 0, EYE_GLASS], EYE_R);
  // Right hand on the grip, as on the other key 4 guns; left under the front housing, palm up.
  model.hand('gripR', [0.0172, -0.043, 0.066], [0, -0.966, 0.259], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.001, FH_BOT + 0.004, -0.402 + Z0]);
  // Under the magazine's outer half from the left: palm up, fingers in toward the gun.
  model.hand('magHold', [-0.092, -MAG_THICK / 2 - 0.002, 0.012], [-0.1, 0.1, -0.98], [0.9, 0.1, -0.2], 'mag');
  // Over the crank's knob from above and outboard, as a hand takes a door knob: palm down and in on its rim, fingers forward
  // round it, so the wrist is over the knob and the fist on it shows above the receiver.
  model.hand('crankHold', [0.002, 0.014, 0.004], [0.8, -0.6, 0], [-0.1, -0.1, -0.99], 'crankGrip');
  return model;
}

// --- Motion ---------------------------------------------------------------------------------------

/**
 * Where the barrel is in its short recoil, 0 home to 1 right back (6 cm), `t` seconds after the shot: back inside 0.02 s,
 * held to 0.08, run home by 0.26 and a small overshoot forward that is gone by 0.32.
 */
export function augerBarrel(t: number): number {
  if (t < 0) return 0;
  if (t < 0.02) return outQuad(t / 0.02);
  if (t < 0.08) return 1;
  if (t < 0.26) return 1 - inCubic(seg(t, 0.08, 0.26));
  if (t < 0.32) {
    const u = seg(t, 0.26, 0.32);
    return -0.07 * Math.sin(u * Math.PI) * (1 - u);
  }
  return 0;
}

/** The bolt's run on a shot, 0 home to 1 back: it leaves at 0.04 s, is back by 0.11, and is home by 0.26. */
export function augerBolt(t: number): number {
  if (t < 0.04 || t >= 0.26) return 0;
  if (t < 0.11) return outCubic(seg(t, 0.04, 0.11));
  if (t < 0.15) return 1;
  return 1 - inQuad(seg(t, 0.15, 0.26));
}

/** The shot's blow through the whole gun on top of the rig's spring: full inside 0.012 s, gone by 0.45 s. */
export function augerHit(t: number): number {
  if (t < 0 || t >= 0.45) return 0;
  return (t < 0.012 ? outQuad(t / 0.012) : Math.exp(-(t - 0.012) * 14)) * (1 - seg(t, 0.36, 0.45));
}

/** When the reload's pieces happen, as fractions of it: three ways the gun is reloaded. */
export interface AugerReload {
  /** The magazine starts out of the well and is clear; the new one is seated. */
  out: number; clear: number; seated: number;
  /** The left hand is back under the gun by here. */
  leftHome: number;
  /** Each stroke of the crank, start and end. None: the bolt was never open. */
  strokes: readonly (readonly [number, number])[];
  /** The bolt is let go and is home. */
  release: readonly [number, number];
  /** The gun starts back down to the hip. */
  settle: number;
}
export const AUGER_RELOAD = {
  /** From empty, 2.6 s: magazine out at 0.14 and in at 0.52, three strokes on the clicks at 0.66, 0.74 and 0.82, the bolt at 0.9. */
  empty: { out: 0.12, clear: 0.3, seated: 0.54, leftHome: 0.62, strokes: [[0.64, 0.7], [0.72, 0.78], [0.8, 0.86]], release: [0.88, 0.93], settle: 0.92 },
  /** With a round still chambered, 1.87 s: magazine only, out at 0.19 and in at 0.72. */
  mag: { out: 0.17, clear: 0.42, seated: 0.74, leftHome: 0.94, strokes: [], release: [2, 2], settle: 0.8 },
  /** The geared crank from empty, 2.0 s: magazine out at 0.18 and in at 0.66, one stroke on the click at 0.8, the bolt at 0.9. */
  geared: { out: 0.16, clear: 0.38, seated: 0.68, leftHome: 0.76, strokes: [[0.74, 0.84]], release: [0.88, 0.93], settle: 0.92 },
} as const satisfies Record<string, AugerReload>;

/** The crank's swing through one stroke, 0 down to 1 at the top: up over the first 0.58 of it, back down over the rest. */
function strokeAt(p: number, a: number, b: number): number {
  const mid = a + (b - a) * 0.58;
  return inOut(seg(p, a, mid)) * (1 - inOut(seg(p, mid, b)));
}

function animate(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.08);
  const t = a.sinceFire;
  const k = a.strength;
  const geared = a.mods?.has('augerCrank') === true;

  // The shot: the barrel back into its collar and home, the bolt back and forward in the window, a shove into the shoulder.
  let barrelZ = augerBarrel(t) * BARREL_KICK;
  let boltZ = augerBolt(t) * BOLT_RUN;
  const hit = augerHit(t) * k;
  a.gunP.z += hit * 0.012;
  a.gunP.y += hit * 0.003;
  a.gunR.x += hit * 0.012;
  // The barrel's two stops: back on the buffer, and forward into battery.
  a.gunP.z += (bump(t, 0.02, 0.08) * 0.004 - bump(t, 0.26, 0.32) * 0.005) * k;
  a.gunR.x -= bump(t, 0.26, 0.32) * 0.005 * k;

  // The bipod: folded forward under the collars, swung down and its legs spread as the brace comes on.
  const brace = inOut(a.charge);
  P.bipod!.rotation.x += (1 - brace) * (Math.PI / 2);
  const spread = inOut(seg(a.charge, 0.25, 1)) * SPLAY;
  P.legL!.rotation.z -= spread;
  P.legR!.rotation.z += spread;

  // Up at the eye on the open sights the eyepiece cone is not drawn (see `sightBody`); with the telescope fitted the eyecup is on it.
  P.eyepiece!.visible = a.aim < EYEPIECE_AT || a.mods?.has('augerScope') === true;

  // The geared crank's knob is further out along its longer arm.
  if (geared) { P.crankGrip!.position.z -= ARM_GEARED - ARM; P.crankGrip!.position.x += 0.016; }

  if (a.draw < 1) {
    // Up from low right, the muzzle last.
    const d = 1 - outCubic(a.draw);
    a.gunP.y -= d * 0.07;
    a.gunP.x += d * 0.05;
    a.gunR.x -= d * 0.13;
  }

  const p = a.reload;
  // How many rounds the magazine in view has: the gun's count, or the fresh magazine's once that is the one in view (a full
  // one, or what the reserve can fill).
  let rounds = a.mag;
  if (p >= 0) {
    const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
    const R: AugerReload = !fromEmpty ? AUGER_RELOAD.mag : geared ? AUGER_RELOAD.geared : AUGER_RELOAD.empty;
    const span = R.seated - R.clear;
    // The magazine: straight out to the left, then down out of view; a full one up the same way and in.
    const slideOut = inOut(seg(p, R.out, R.out + (R.clear - R.out) * 0.6));
    const drop = inQuad(seg(p, R.out + (R.clear - R.out) * 0.45, R.clear));
    const rise = 1 - outCubic(seg(p, R.clear, R.clear + span * 0.55));
    const slideIn = 1 - inOut(seg(p, R.clear + span * 0.45, R.seated));
    const fresh = p >= R.clear;
    const seat = p >= R.seated ? thud(seg(p, R.seated, R.seated + 0.07)) : 0;
    P.mag!.position.x -= (fresh ? slideIn : slideOut) * 0.2 - seat * 0.004;
    P.mag!.position.y -= (fresh ? rise : drop) * 0.34;
    if (fresh) rounds = Math.min(a.magSize, a.mag + a.reserve);

    // The crank: each stroke swings the knob up and back over the hub and down again, and draws the bolt a share of its run.
    let turn = 0;
    let drawn = 0;
    for (let i = 0; i < R.strokes.length; i++) {
      const s0 = R.strokes[i]![0];
      const s1 = R.strokes[i]![1];
      turn += strokeAt(p, s0, s1);
      drawn += inOut(seg(p, s0, s0 + (s1 - s0) * 0.58));
    }
    const n = Math.max(1, R.strokes.length);
    const let_ = inQuad(seg(p, R.release[0], R.release[0] + (R.release[1] - R.release[0]) * 0.6));
    const home = bump(p, R.release[0] + (R.release[1] - R.release[0]) * 0.5, R.release[1] + 0.02);
    P.crank!.rotation.x += turn * STROKE;
    P.crankGrip!.rotation.x -= turn * STROKE;
    boltZ += (drawn / n) * (1 - let_) * BOLT_RUN;
    barrelZ -= home * 0.006;

    // The gun: the muzzle tips up and the gun comes a little right for the magazine; for the crank it is drawn back across
    // the body and up, so the knob and the hand on it come into view over the receiver. Shoves and tips only.
    const present = hold(p, 0, R.out, R.settle, 1);
    const cranking = R.strokes.length > 0 ? hold(p, R.seated + 0.01, R.strokes[0]![0], R.release[1], 1) : 0;
    a.gunR.x += present * 0.12 - seat * 0.012 - home * 0.01;
    a.gunP.x += present * 0.026 - cranking * 0.15;
    a.gunP.y += present * 0.012 + cranking * 0.05 - seat * 0.004;
    a.gunP.z += present * 0.02 - cranking * 0.16 + home * 0.006;
    a.gunP.y -= turn * 0.006;

    // Hands: the left takes the magazine out and brings the new one in, then goes back under the gun; the right leaves
    // the grip for the knob, works it, and comes back.
    const l = a.left;
    l.fingerRate = 34;
    l.to('magHold', inOut(seg(p, 0.02, R.out - 0.01)));
    l.to('gripL', inOut(seg(p, R.seated + 0.015, R.leftHome)));
    l.shape(HANDS.cup, hold(p, 0.03, R.out - 0.01, R.seated, R.seated + 0.04));
    if (R.strokes.length > 0) {
      const r = a.right;
      r.fingerRate = 34;
      const first = R.strokes[0]![0];
      r.to('crankHold', inOut(seg(p, R.seated + 0.02, first - 0.01)));
      r.to('gripR', inOut(seg(p, R.release[0] + 0.03, 1)));
      r.shape(HANDS.crank, hold(p, R.seated + 0.03, first - 0.015, R.release[0] + 0.02, R.release[0] + 0.06));
    }
  }
  P.barrel!.position.z += barrelZ;
  P.bolt!.position.z += boltZ;
  // The rounds at the magazine's lips: the top one while there is one, the next while there are two.
  P.r0!.visible = rounds >= 1;
  P.r1!.visible = rounds >= 2;
}

/** With the telescope fitted the ring leaf lies forward on the rack, out of the way. In the hands and on a resting copy. */
function dress(root: THREE.Object3D, mods: ReadonlySet<ModId> | null | undefined): void {
  const leaf = root.getObjectByName('rearLeaf');
  if (leaf) leaf.rotation.x = mods?.has('augerScope') ? -1.45 : 0;
}

export function augerDef(kit: Kit): ViewDef {
  return {
    id: 'auger',
    model: build(kit),
    pos: [0.215, -0.262, -0.4],
    rot: [0.012, 0.05, 0],
    // The open sights: the post in the flip-up ring, seen through the ring leaf, both on a level line left of the bore.
    sight: [SX, SIGHT_Y, FRONT_Z + Z0],
    rear: [SX, SIGHT_Y, LEAF_Z + Z0],
    relief: 0.4,
    // Straight back into the shoulder and a climb; no roll, no twist.
    recoil: { back: 0.2, lift: 0.02, pitch: 0.09, yaw: 0, roll: 0, omega: 24, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    // A shot barely warms it: the real barrel does not glow, and nothing on this gun is lit.
    heatPerShot: 0.04,
    animate,
    dress,
    mods: {
      augerScope: {
        part: 'scope', inner: 'scopeInner', rear: null, eye: { socket: 'scopeEye', radius: EYE_R },
        sight: [SX, SCOPE_Y, CONE_Z + Z0 + EYE_GLASS - 0.001],
        relief: EYE_RELIEF + EYE_BACK - (EYE_GLASS - 0.001),
      },
      augerBipod: { part: 'spades', also: 'spadesR' },
      augerTungsten: { part: 'tipTungsten', also: ['tipTungsten1', 'bandTungsten'], hides: ['tipStd', 'tipStd1'] },
      augerScab: { part: 'tipScab', also: ['tipScab1', 'bandScab'], hides: ['tipStd', 'tipStd1'] },
      augerCrank: { part: 'crankGeared', hides: 'crankStd' },
    },
  };
}
