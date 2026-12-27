/**
 * The Harrow 2.0 ("Spine v2"): a heavy battle rifle built around a welded, stamped brushed-steel receiver (Ultramag-style
 * nitride steel with contrasting darker steel hardware and subtle TIG weld seams), a slimmed one-window riveted sheet-steel
 * carry handle with an open optic channel on top and a sculpted rear aperture sight with elevation & windage drums at its tail,
 * a G3-style forward cocking tube with a framed left slot and curved folding charging handle, a stout hooded circular front
 * sight, a Galil-style slab-sided walnut handguard, a steel-framed walnut stock, a ribbed walnut pistol grip, a straight
 * 24-round steel box magazine, stepped barrels, and a Vietnam-era open three-prong flash hider.
 *
 * The grip, stock panels and handguards share a selectable walnut or polymer finish. The SD shroud stays black. Reloading
 * from empty runs the full MP5/G3 lock-back + mag swap + HK slap sequence on the left-side charging handle.
 * Both reloads tip to the right around the firing palm.
 *
 * Origin at the top of the pistol grip, -Z forward.
 */
import * as THREE from 'three';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import { circle, curve, ngon, poly, rect, slot, type V2 } from '../kit/shapes';
import { Solid } from '../kit/solid';
import { hexX, knurl, rail, rivet, screwX, serrations } from '../kit/details';
import { hold, inOut, inQuad, outCubic, outQuart, seg } from '../curves';
import type { ModId } from '../../../core/gameplay';
import type { Anim, ViewDef } from '../def';
import { impact, rifleSwap } from './rifleSwap';
import { HANDS } from '../poses';
import { fill, pullTrigger } from './common';
import { acog, acogShade, eyepieceShade, holoSight, OPTIC_GLOWS, redDot } from './optics';
import { holdoverReticle } from './reticle';
import { TORCH, weaponLight } from './light';
import { LASER_GLOW, RIFLE_LAM_RANGE, lamSocket, weaponLam } from './laser';
import { bakeModAo } from './modAo';
import { conversionMagazines, magRounds9, magRounds556, magwell9, receiver556, receiver9, showClearRounds, ventedForend } from './harrowKits';
import {
  BORE, TUBE_Y, REC_DECK_Y, SIGHT_Y, REAR_SIGHT_Z, EYE_TO_REAR, REC_FRONT, REC_REAR, PORT_FRONT, PORT_REAR, FRONT_SIGHT_STD, FRONT_SIGHT_SHORT, FRONT_SIGHT_LONG, TIP_AT, TIP_SHORT, TIP_LONG, SHORT_SHIFT, LONG_SHIFT, MAG_Z, CHARGE_REST_Z, CHARGE_TRAVEL, BOLT_TRAVEL, SHORT_CHARGE_SHIFT, LONG_CHARGE_SHIFT, NITRIDE, COMP_NITRIDE, BARREL_STEEL, TUBE_STEEL, WELD, STEEL_BRIGHT, CHROME_BOLT, WALNUT, WALNUT_DARK, SAGE, SAGE_GRIP, SAGE_DARK, SD_POLY, SD_GRIP, SD_DARK, weldBead,
  DARK_SHELL, GUNMETAL, GUNMETAL_DARK, POLY_SHELL, STEEL_SHELL, cockingTube, type Shell,
} from './harrowParts';
import { slimBarrel, slimBrake, slimCan, slimCollar, slimGuard, slimProngs, slimSd, triLug } from './harrowSlim';
import { polymerStock, skeletonStock } from './harrowStocks';

// Key axes and attachment datums.
const GRIP_CONTACT: V3 = [0.017, -0.054, 0.068];
const grip = new THREE.Vector3(...GRIP_CONTACT);
const rotatedGrip = new THREE.Vector3();
const reloadRotation = new THREE.Euler();
const RELOAD_ROLL = THREE.MathUtils.degToRad(16);
const RELIEF_STD = REAR_SIGHT_Z - FRONT_SIGHT_STD + EYE_TO_REAR;
const RELIEF_SHORT = REAR_SIGHT_Z - FRONT_SIGHT_SHORT + EYE_TO_REAR;
const RELIEF_LONG = REAR_SIGHT_Z - FRONT_SIGHT_LONG + EYE_TO_REAR;

const PRONG_LEN = 0.062;
const BRAKE_LEN = 0.076;
const CAN_LEN = 0.190;
/** The SD barrel's integral can: from inside its shroud to its mouth, 0.205 m (the first MP5SD can ran to -0.644, 0.286 m). */
const SD_START = -0.358;
const SD_END = -0.563;
const MUZZLE = TIP_AT - PRONG_LEN;
const MUZZLE_SHORT = TIP_SHORT - PRONG_LEN;
const MUZZLE_LONG = TIP_LONG - PRONG_LEN;

const OPTIC_AT: V3 = [0, 0.1155, -0.022];
// The Flat Top (`harrowFlatTop`): the carry handle off, a low rail along the deck in its place. `FLAT_RAIL_Y` is the rail's foot and
// `FLAT_OPTIC_Y` where an optic's clamp sits, a little down over the rail's teeth, so every optic drops `FLAT_OPTIC_DY` from the
// handle. Its own flip-up irons share one low sight line, `FLAT_SIGHT_Y`, 17.5 mm under the handle's.
const FLAT_RAIL_Y = 0.0772;
const FLAT_RAIL_TOP = FLAT_RAIL_Y + 0.0074;
const FLAT_OPTIC_Y = FLAT_RAIL_TOP - 0.0024;
const FLAT_OPTIC_DY = FLAT_OPTIC_Y - OPTIC_AT[1];
const FLAT_FRONT = -0.1405;
const FLAT_REAR = 0.1175;
const FLAT_SIGHT_Y = 0.107;
/** The Flat Top's flip-up irons, inside the parts the mod shows (`flatRear`, `frontFlat*`): any optic takes them off the gun. */
const FLAT_IRONS = ['flatRearSight', 'flatFrontStd', 'flatFrontShort', 'flatFrontSd', 'flatFrontLong'] as const;
// The integrated sight (`harrowIsight`): a compact 3x scope in a housing at the handle's back, looking forward through a round hole
// in the handle's front post. Its axis (`IS_Y`) runs at the height of the handle's window, so the line of sight crosses the open
// window and the post's hole. The eyepiece's rubber rear face, glass and clear radius, the reticle's plane just ahead of the glass,
// and the eye relief behind the rubber. The clear circle subtends the ACOG's angle (radius over the eye's distance to the glass =
// 0.25), so it frames the same share of the screen.
const IS_Y = 0.096;
const IS_EYE_END = 0.1245;
const IS_EYE_BACK = 0.1170;
const IS_EYE_R = 0.0135;
const IS_RETICLE_Z = 0.1125;
/** The housing's front face, and the radius of the objective and of the hole in the handle's front post. */
const IS_FRONT = 0.034;
const IS_HOLE_R = 0.0062;
const IS_RELIEF = IS_EYE_R / 0.25 - (IS_EYE_END - IS_EYE_BACK);
/** The reticle disc's radius: the clear circle carried back to the reticle's plane, so its edge meets the eyepiece's. */
const IS_RETICLE_R = (IS_EYE_R * (IS_RELIEF + IS_EYE_END - IS_RETICLE_Z)) / (IS_RELIEF + IS_EYE_END - IS_EYE_BACK);
// The carry handle's arch (side view, z/y) and the lean of its front post (z gained per y up), shared by the plain handle and the
// integrated sight's handle with the hole in its post.
const ARCH_FRONT_LO: V2 = [-0.130, REC_DECK_Y + 0.002];
const ARCH_FRONT_HI: V2 = [-0.112, 0.1145];
const WIN_FRONT_LO: V2 = [-0.105, 0.0835];
const WIN_FRONT_HI: V2 = [-0.095, 0.1045];
/** The post's outer and window faces at height `y`. */
const postOuterZ = (y: number): number => ARCH_FRONT_LO[0] + ((y - ARCH_FRONT_LO[1]) * (ARCH_FRONT_HI[0] - ARCH_FRONT_LO[0])) / (ARCH_FRONT_HI[1] - ARCH_FRONT_LO[1]);
const postInnerZ = (y: number): number => WIN_FRONT_LO[0] + ((y - WIN_FRONT_LO[1]) * (WIN_FRONT_HI[0] - WIN_FRONT_LO[0])) / (WIN_FRONT_HI[1] - WIN_FRONT_LO[1]);
const FINISHES = {
  Walnut: { base: WALNUT, dark: WALNUT_DARK, grip: WALNUT },
  Green: { base: SAGE, dark: SAGE_DARK, grip: SAGE_GRIP },
  Black: { base: SD_POLY, dark: SD_DARK, grip: SD_GRIP },
};
type FurnitureFinish = typeof FINISHES.Walnut;
const PANELS = ['gripPanel', 'stockPanel', 'stdGuard', 'shortGuard', 'longGuard', 'stdGuard9', 'shortGuard9', 'longGuard9'] as const;

// Keep each panel under its original parent so barrel and stock swaps hide every finish together.
function finishVariants(m: Mesher, panel: typeof PANELS[number], draw: (finish: FurnitureFinish) => void): void {
  for (const [name, finish] of Object.entries(FINISHES)) {
    m.part(panel + name, [0, 0, 0], () => draw(finish));
  }
}

/**
 * A part of the receiver's top in each receiver's own finish, inside `name`: `<name>Steel`, and `<name>Dark` for the 9 mm and
 * `<name>Poly` for the 5.56. `dressHarrow` picks.
 */
function shells(m: Mesher, name: string, draw: (f: Shell) => void): void {
  m.part(name, [0, 0, 0], () => {
    m.part(`${name}Steel`, [0, 0, 0], () => draw(STEEL_SHELL));
    m.part(`${name}Dark`, [0, 0, 0], () => draw(DARK_SHELL));
    m.part(`${name}Poly`, [0, 0, 0], () => draw(POLY_SHELL));
  });
}
/** A sight in the gun's bright steel, and in the conversions' dark: `<name>Bright` and `<name>Dark`. */
function bright(m: Mesher, name: string, draw: (f: Shell) => void): void {
  m.part(`${name}Bright`, [0, 0, 0], () => draw(STEEL_SHELL));
  m.part(`${name}Dark`, [0, 0, 0], () => draw(DARK_SHELL));
}
const SHELLED = ['handleFeet', 'handleArch', 'handleRail', 'rearSight', 'flatTop', 'isight'] as const;

function furnitureLook(finish: 'Green' | 'Black') {
  return {
    part: 'gripPanel' + finish,
    also: PANELS.slice(1).map(panel => panel + finish),
    hides: PANELS.map(panel => panel + 'Walnut'),
  };
}

// The integrated sight (`harrowIsight`): housing in the receiver's NITRIDE steel, cradle, side panels and scope tube in the darker
// COMP_NITRIDE (owner's call, 2026-12-03: steel like the rest of the gun, not black), a blue-tinted objective, a dark red window.
const IS_LENS_BLUE: Finish = { color: 0x1f4a78, rough: 0.1, metal: 0.55, wear: 0 };
const IS_LENS_RED: Finish = { color: 0x40100a, rough: 0.12, metal: 0.35, wear: 0 };

/**
 * Hooded circular ring front sight on a stout, tapered front sight block, centered on (0, SIGHT_Y, z). The pedestal, hood, post
 * and tritium dot are their own part (`sightPart`, one per barrel) so the integrated sight (`harrowIsight`) can hide them: they
 * stand in its line of sight. The clamp block, web and tube sleeve stay, as the barrel's gas-block-looking collar.
 * `barrel` names the parts: `frontSight<barrel>`, and the Flat Top's low flip-up in its place, `flatFront<barrel>` inside
 * `frontFlat<barrel>` (the mod shows the outer one, an optic hides the inner one).
 */
function frontSightAssembly(m: Mesher, z: number, barrel: 'Std' | 'Short' | 'Sd' | 'Long', withBarrelCollar = true): void {
  m.at([0, 0, z], null, () => {
    // The vented forend swallows the collar whole; the conversions' slim barrels bring a slim one.
    m.part(`collar${barrel}`, [0, 0, 0], () => {
      m.part(`collar${barrel}Big`, [0, 0, 0], () => {
        // Heavy steel gas/clamp block uniting the barrel and the forward cocking tube.
        m.use(COMP_NITRIDE);
        if (withBarrelCollar) {
          m.at([0, BORE, 0], null, () => m.cyl(0.0148, 0.024, 20));
          // Lower bayonet/sling boss beneath the barrel collar with cross-pin lug.
          m.at([0, BORE - 0.0155, -0.001], null, () => m.side(poly([
            [0.010, 0.005], [0.009, -0.005], [-0.009, -0.005], [-0.010, 0.005],
          ], 0.0012), 0.012, { bevel: 0.001 }));
        }
        // Chamfered web between barrel collar and cocking tube sleeve.
        m.at([0, (BORE + TUBE_Y) * 0.5, 0], null, () => m.front(poly([
          [-0.0085, -(TUBE_Y - BORE) * 0.5 - 0.002], [0.0085, -(TUBE_Y - BORE) * 0.5 - 0.002],
          [0.0075, (TUBE_Y - BORE) * 0.5 + 0.002], [-0.0075, (TUBE_Y - BORE) * 0.5 + 0.002],
        ], 0.0012), 0.022, { bevel: 0.001 }));
        // Cocking tube front sleeve + forward stepped end-cap plug (`spine-v2-hero.png`).
        m.use(NITRIDE);
        m.at([0, TUBE_Y, 0], null, () => m.cyl(0.0136, 0.024, 20));
        m.use(COMP_NITRIDE);
        m.at([0, TUBE_Y, -0.0145], null, () => m.lathe([
          [0, -0.0055, 0], [0.0096, -0.0055], [0.0108, -0.0038], [0.0108, 0.0045], [0, 0.0045, 0],
        ], 18));
        m.mirror(() => {
          hexX(m, 0.0086, (BORE + TUBE_Y) * 0.5 - 0.003, 0.0045, 1, 0.0022, STEEL_BRIGHT);
          hexX(m, 0.0086, (BORE + TUBE_Y) * 0.5 - 0.003, -0.0055, 1, 0.0022, STEEL_BRIGHT);
        });
      });
      m.part(`collar${barrel}Slim`, [0, 0, 0], () => slimCollar(m, withBarrelCollar));
    });

    m.part(`frontSight${barrel}`, [0, 0, 0], () => bright(m, `frontSight${barrel}`, f => frontSightPost(m, f)));
    m.part(`frontFlat${barrel}`, [0, 0, 0], () => m.part(`flatFront${barrel}`, [0, 0, 0], () => bright(m, `flatFront${barrel}`, f => flatFrontSight(m, f))));
  });
}

/** The front sight's pedestal, hood, post and tritium dot (local to the sight's z). */
function frontSightPost(m: Mesher, f: Shell): void {
  // Stout sculpted front sight pedestal: tapered in BOTH side-view and front-view via `Solid`, rising tightly from the tube.
  const pedBotY = TUBE_Y + 0.0095;
  const pedTopY = SIGHT_Y - 0.0098;
  const ringBot: V3[] = [
    [-0.0082, pedBotY, -0.0115], [0.0082, pedBotY, -0.0115],
    [0.0082, pedBotY, 0.0115], [-0.0082, pedBotY, 0.0115],
  ];
  const ringTop: V3[] = [
    [-0.0056, pedTopY, -0.0076], [0.0056, pedTopY, -0.0076],
    [0.0056, pedTopY, 0.0076], [-0.0056, pedTopY, 0.0076],
  ];
  // Build pedestal as faceted tapered tower (CCW seen from +Y for vertical band).
  const s = new Solid();
  s.face([ringBot[0]!, ringBot[1]!, ringTop[1]!, ringTop[0]!], [0, 0, -1]);
  s.face([ringBot[1]!, ringBot[2]!, ringTop[2]!, ringTop[1]!], [1, 0, 0]);
  s.face([ringBot[2]!, ringBot[3]!, ringTop[3]!, ringTop[2]!], [0, 0, 1]);
  s.face([ringBot[3]!, ringBot[0]!, ringTop[0]!, ringTop[3]!], [-1, 0, 0]);
  s.face([ringBot[0]!, ringBot[3]!, ringBot[2]!, ringBot[1]!], [0, -1, 0]);
  s.face([ringTop[0]!, ringTop[1]!, ringTop[2]!, ringTop[3]!], [0, 1, 0]);
  s.build(m, f.body, 0.0010);

  // Subtle side lightening relief step on the sight tower flanks.
  m.use(f.dark);
  m.mirror(() => {
    m.at([0.0068, (pedBotY + pedTopY) * 0.5, 0], null, () => m.side(poly([
      [0.0052, -0.008], [0.0038, 0.008], [-0.0038, 0.008], [-0.0052, -0.008],
    ], 0.0008), 0.0012, { bevel: 0.0004 }));
  });

  // Circular hooded sight ring centered on SIGHT_Y.
  m.at([0, SIGHT_Y, 0], null, () => {
    m.use(f.body);
    m.pipe(0.0114, 0.0092, 0.0145, 28);
    // Slight flanged collar at rear & front rims of the hood to catch light cleanly.
    m.use(f.dark);
    m.at([0, 0, 0.0066], null, () => m.pipe(0.0119, 0.0092, 0.0022, 28));
    // Tapered vertical front sight post, tip right on SIGHT_Y (y = 0 local).
    m.use(f.dark);
    m.front(poly([[-0.0016, -0.0098], [0.0016, -0.0098], [0.0009, -0.0003], [-0.0009, -0.0003]], 0.0003), 0.0034, { bevel: 0.0003 });
    // Tritium dot on the post's face (turns off under any carry-handle optic in `clip`).
    m.glow('sight', () => m.at([0, -0.0012, 0.0018], null, () => m.cyl(0.00088, 0.0005, 10, 0)));
  });
}

/**
 * The Flat Top's flip-up front sight (local to the sight's z): a saddle on the cocking tube's sleeve, a cross pin, and a low leaf
 * of two protective wings with the post between them, its tip on `FLAT_SIGHT_Y`.
 */
function flatFrontSight(m: Mesher, f: Shell): void {
  const lo = -0.0168;
  m.use(f.dark);
  m.at([0, 0, 0], null, () => m.front(poly([
    [-0.0112, 0.0790, 0.0015], [0.0112, 0.0790, 0.0015], [0.0100, 0.0872, 0.0015], [0.0074, 0.0906, 0.0015], [-0.0074, 0.0906, 0.0015], [-0.0100, 0.0872, 0.0015],
  ], 0.0012), 0.0215, { bevel: 0.0010 }));
  // The hinge: two knuckles on the saddle, the leaf's between them, a bright pin through all three.
  m.mirror(() => m.at([0.0076, 0.0906, 0.0052], [0, Math.PI / 2, 0], () => m.cyl(0.0040, 0.0036, 18, 0.0006)));
  m.use(STEEL_BRIGHT);
  m.at([0, 0.0906, 0.0052], [0, Math.PI / 2, 0], () => m.cyl(0.0017, 0.0204, 12, 0.0003));

  m.at([0, FLAT_SIGHT_Y, 0], null, () => {
    // The leaf, tipped wings flaring a little at the top so they never sit against the post.
    m.use(f.body);
    m.at([0, 0, 0.0030], null, () => m.front(poly([
      [-0.0056, lo], [0.0056, lo], [0.0060, -0.0125, 0.0015], [0.0100, -0.0082, 0.0020], [0.0108, 0.0030, 0.0020], [0.0098, 0.0078, 0.0012],
      [0.0076, 0.0078, 0.0008], [0.0084, 0.0022, 0.0020], [0.0074, -0.0060, 0.0026], [0.0040, -0.0082, 0.0014],
      [-0.0040, -0.0082, 0.0014], [-0.0074, -0.0060, 0.0026], [-0.0084, 0.0022, 0.0020], [-0.0076, 0.0078, 0.0008],
      [-0.0098, 0.0078, 0.0012], [-0.0108, 0.0030, 0.0020], [-0.0100, -0.0082, 0.0020], [-0.0060, -0.0125, 0.0015],
    ], 0.0006), 0.0062, { bevel: 0.0007 }));
    // The post, its tip on the sight line, and the tritium dot on its face.
    m.use(f.dark);
    m.at([0, 0, 0.0030], null, () => m.front(poly([[-0.0016, -0.0088], [0.0016, -0.0088], [0.0009, 0], [-0.0009, 0]], 0.0003), 0.0034, { bevel: 0.0003 }));
    m.glow('sight', () => m.at([0, -0.0012, 0.0048], null, () => m.cyl(0.00088, 0.0005, 10, 0)));
  });
}

/**
 * Stamped nitride-steel upper and lower receiver: stepped side panels, real right-side ejection port cutout,
 * faceted tapered rear receiver shoulder, TIG weld seams, raked magwell with recessed panels, mag release,
 * bolt catch, rotary selector with position stops, and sculpted trigger guard.
 */
function receiver(m: Mesher): void {
  // Stepped stamped upper receiver cross-section: vertical lower skirt (x = ±0.0206), outward stamped horizontal shoulder rib
  // (x = ±0.0224 at y = 0.043..0.056), 45-deg sloped upper bevel up to the narrow top deck (x = ±0.0138, y = REC_DECK_Y).
  const upperProf = poly([
    [-0.0206, 0.023], [0.0206, 0.023], [0.0206, 0.041, 0.0014],
    [0.0224, 0.0435, 0.0014], [0.0224, 0.0555, 0.0020],
    [0.0138, REC_DECK_Y, 0.0020], [-0.0138, REC_DECK_Y, 0.0020],
    [-0.0224, 0.0555, 0.0020], [-0.0224, 0.0435, 0.0014], [-0.0206, 0.041, 0.0014],
  ], 0.0012);

  // Port-span cross-section: identical except the right wall steps deeply inward (x = +0.0095) between y = 0.0425 and 0.0595,
  // forming a REAL recessed 3D ejection port pocket where the bolt carrier sits and cycles!
  const upperPortProf = poly([
    [-0.0206, 0.023], [0.0206, 0.023], [0.0206, 0.041, 0.0014],
    [0.0224, 0.0425, 0.0008], [0.0095, 0.0435, 0.0008], [0.0095, 0.0595, 0.0008],
    [0.0202, 0.0605, 0.0008], [0.0138, REC_DECK_Y, 0.0020], [-0.0138, REC_DECK_Y, 0.0020],
    [-0.0224, 0.0555, 0.0020], [-0.0224, 0.0435, 0.0014], [-0.0206, 0.041, 0.0014],
  ], 0.0008);

  // Three contiguous extruded segments along Z: front of port, C-shaped port cutout, rear of port.
  m.use(NITRIDE);
  const frontLen = PORT_FRONT - REC_FRONT;
  m.at([0, 0, (REC_FRONT + PORT_FRONT) * 0.5], null, () => m.front(upperProf, frontLen + 0.0016, { bevel: 0.0012 }));
  const portLen = PORT_REAR - PORT_FRONT;
  m.at([0, 0, (PORT_FRONT + PORT_REAR) * 0.5], null, () => m.front(upperPortProf, portLen, { bevel: 0.0010 }));
  const rearLen = REC_REAR - PORT_REAR;
  m.at([0, 0, (PORT_REAR + REC_REAR) * 0.5], null, () => m.front(upperProf, rearLen + 0.0016, { bevel: 0.0012 }));

  // Darkened chamber back-wall & inner floor inside the real ejection port pocket.
  m.use(F.black);
  m.at([0.0102, 0.0515, (PORT_FRONT + PORT_REAR) * 0.5], null, () => m.box(0.0020, 0.0155, portLen - 0.002, 0.0003));
  // Crisp chamfered outer lip trim above & below the port opening.
  m.use(COMP_NITRIDE);
  m.at([0.0212, 0.0608, (PORT_FRONT + PORT_REAR) * 0.5], null, () => m.box(0.0024, 0.0022, portLen + 0.006, 0.0005));
  m.at([0.0222, 0.0422, (PORT_FRONT + PORT_REAR) * 0.5], null, () => m.box(0.0024, 0.0022, portLen + 0.006, 0.0005));
  // Sculpted angled brass deflector wedge immediately behind the ejection port.
  m.use(NITRIDE);
  m.at([0.0226, 0.0515, PORT_REAR + 0.006], null, () => m.side(poly([
    [0.0065, -0.0072], [0.0065, 0.0072], [-0.0045, 0.0052], [-0.0045, -0.0052],
  ], 0.0012), 0.0052, { bevel: 0.0011 }));

  // Left-side stamped stepped side panels & longitudinal press-crease (seen prominently in first person & `spine-v2-rear.png`).
  const upperLen = REC_REAR - REC_FRONT;
  const upperMid = (REC_FRONT + REC_REAR) * 0.5;
  m.use(COMP_NITRIDE);
  // Crisp horizontal stamped crease channel dividing the upper shoulder panel from the lower skirt.
  m.at([-0.0216, 0.0408, upperMid + 0.002], null, () => m.box(0.0024, 0.0032, upperLen - 0.016, 0.0006));
  // Raised chamfered stamped stiffening rib plate along the left upper flank.
  m.use(NITRIDE);
  m.at([-0.0226, 0.0496, upperMid + 0.002], null, () => m.side(poly([
    [upperLen * 0.45, -0.0048], [upperLen * 0.45, 0.0048], [-upperLen * 0.45, 0.0048], [-upperLen * 0.45, -0.0048],
  ], 0.0015), 0.0022, { bevel: 0.0008 }));
  // Right-side matching stamped crease aft of the ejection port.
  m.use(COMP_NITRIDE);
  m.at([0.0216, 0.0408, (PORT_REAR + REC_REAR) * 0.5], null, () => m.box(0.0024, 0.0032, rearLen - 0.012, 0.0006));
  // Subtle lower horizontal step ledge just above the upper/lower receiver weld line on both flanks.
  m.mirror(() => {
    m.at([0.0208, 0.0275, upperMid], null, () => m.box(0.0018, 0.0022, upperLen - 0.018, 0.0004));
  });

  // Heavy forged front trunnion collar & stepped handguard seating ring at REC_FRONT.
  m.use(COMP_NITRIDE);
  m.at([0, 0.045, REC_FRONT - 0.006], null, () => m.front(poly([
    [-0.0224, -0.023], [0.0224, -0.023], [0.0224, 0.013], [0.0148, 0.032], [-0.0148, 0.032], [-0.0224, 0.013],
  ], 0.002), 0.015, { bevel: 0.0014 }));
  m.use(NITRIDE);
  m.at([0, BORE, REC_FRONT - 0.014], null, () => m.cyl(0.0218, 0.011, 24));
  // Small machined trunnion cross-rivets on both sides of the collar.
  m.mirror(() => {
    m.at([0.0226, 0.046, REC_FRONT - 0.006], [0, Math.PI / 2, 0], () => rivet(m, 0.0024, STEEL_BRIGHT));
  });

  // The end cap, its own part (`cap762`): the polymer and skeleton stocks bring one of their own in its place.
  m.part('cap762', [0, 0, 0], () => {
    // Faceted tapered rear receiver shoulder transitioning seamlessly into the stock neck (`spine-v2-rear.png`),
    // built with `Solid` so every angled transition facet is razor-crisp and chamfered!
    const zCap0 = REC_REAR - 0.003;
    const zCap1 = REC_REAR + 0.014;
    const zCap2 = REC_REAR + 0.034;
    const capRing0: V3[] = [
      [-0.0195, -0.003, zCap0], [0.0195, -0.003, zCap0],
      [0.0206, 0.023, zCap0], [0.0222, 0.055, zCap0],
      [0.0138, REC_DECK_Y, zCap0], [-0.0138, REC_DECK_Y, zCap0],
      [-0.0222, 0.055, zCap0], [-0.0206, 0.023, zCap0],
    ];
    const capRing1: V3[] = [
      [-0.0185, -0.003, zCap1], [0.0185, -0.003, zCap1],
      [0.0195, 0.023, zCap1], [0.0204, 0.053, zCap1],
      [0.0118, REC_DECK_Y - 0.0015, zCap1], [-0.0118, REC_DECK_Y - 0.0015, zCap1],
      [-0.0204, 0.053, zCap1], [-0.0195, 0.023, zCap1],
    ];
    const capRing2: V3[] = [
      [-0.0175, -0.002, zCap2], [0.0175, -0.002, zCap2],
      [0.0180, 0.022, zCap2], [0.0180, 0.048, zCap2],
      [0.0110, 0.062, zCap2], [-0.0110, 0.062, zCap2],
      [-0.0180, 0.048, zCap2], [-0.0180, 0.022, zCap2],
    ];
    new Solid()
      .band(capRing0, capRing1)
      .band(capRing1, capRing2)
      .face(capRing0, [0, 0, -1])
      .face(capRing2, [0, 0, 1])
      .build(m, NITRIDE, 0.0012);

    // Sculpted cylindrical/chamfered rear buffer/sling boss right behind the carry handle tail (`spine-v2-rear.png`).
    m.use(COMP_NITRIDE);
    m.at([0, REC_DECK_Y + 0.0022, REC_REAR + 0.003], [Math.PI / 2, 0, 0], () => m.cyl(0.0072, 0.0082, 16, 0.001));
    m.use(F.black);
    m.at([0, REC_DECK_Y + 0.0064, REC_REAR + 0.003], [Math.PI / 2, 0, 0], () => m.cyl(0.0038, 0.001, 12, 0));
  });

  // Signature Spine v2 TIG weld seams along front trunnion, upper-to-lower junction (curving neatly down around the bolt catch),
  // and rear receiver shoulder (`spine-v2-handle-closeup.png` & `spine-v2-rear.png`).
  m.mirror(() => {
    // Front trunnion vertical + 45-deg chamfer weld.
    weldBead(m, [
      [0.0210, 0.023, REC_FRONT + 0.003],
      [0.0226, 0.044, REC_FRONT + 0.003],
      [0.0226, 0.0555, REC_FRONT + 0.003],
      [0.0144, REC_DECK_Y - 0.001, REC_FRONT + 0.003],
    ], 0.00135, 11);
    // Horizontal upper-to-lower weld running over the magwell and dropping around the bolt-catch boss.
    weldBead(m, [
      [0.0209, 0.0232, REC_FRONT + 0.005],
      [0.0209, 0.0232, -0.050],
      [0.0209, 0.0205, -0.036],
      [0.0205, 0.005, -0.034],
    ], 0.00125, 13);
    // Rear receiver-to-shoulder vertical + 45-deg chamfer weld.
    weldBead(m, [
      [0.0198, -0.002, REC_REAR - 0.002],
      [0.0210, 0.023, REC_REAR - 0.002],
      [0.0224, 0.055, REC_REAR - 0.002],
      [0.0142, REC_DECK_Y - 0.001, REC_REAR - 0.002],
    ], 0.00135, 11);
  });

  // Lower receiver housing & raked battle-rifle magazine well in contrasting darker brushed nitride.
  m.use(COMP_NITRIDE);
  m.side(poly([
    [REC_REAR - 0.006, 0.025], [REC_REAR - 0.006, -0.005, 0.003], [0.022, -0.007, 0.002],
    [-0.036, -0.007, 0.002], [-0.044, -0.041, 0.003], [-0.134, -0.035, 0.003],
    [-0.140, 0.025, 0.002],
  ], 0.0015), 0.038, { bevel: 0.0015 });

  // Stamped magwell side panels with genuine recessed trapezoidal lightening pockets (`spine-v2-hero.png` & closeup).
  const magPanelOuter = poly([
    [0.039, -0.022], [0.039, 0.027], [-0.040, 0.027], [-0.036, -0.017],
  ], 0.002);
  const magPanelHole = poly([
    [0.030, -0.015], [0.030, 0.019], [-0.031, 0.019], [-0.028, -0.011],
  ], 0.0015);
  m.use(NITRIDE);
  m.mirror(() => {
    m.at([0.0196, -0.014, -0.089], null, () => m.side(magPanelOuter, 0.0030, { bevel: 0.0008, holes: [magPanelHole] }));
  });
  // Front pivot-pin ear protruding neatly at the upper front corner of the magwell.
  m.use(NITRIDE);
  m.at([0, 0.014, -0.136], [0, Math.PI / 2, 0], () => m.cyl(0.0075, 0.040, 16, 0.0012));
  // Flared beveled lower magwell mouth lip.
  m.use(NITRIDE);
  m.at([0, -0.040, MAG_Z], [-0.06, 0, 0], () => m.front(poly([
    [-0.0215, -0.0035], [0.0215, -0.0035], [0.0205, 0.0035], [-0.0205, 0.0035],
  ], 0.0012), 0.095, { bevel: 0.0012 }));

  // Left-side receiver controls (`spine-v2-handle-closeup.png` & `spine-v2-rear.png`):
  // 1. Sculpted vertical ribbed bolt-catch paddle seated inside a protective stamped fence/collar.
  m.use(NITRIDE);
  m.at([-0.0204, 0.010, -0.046], null, () => m.side(poly([
    [0.0085, -0.011], [0.0085, 0.012], [-0.0085, 0.012], [-0.0085, -0.011],
  ], 0.002), 0.0036, { bevel: 0.0009 }));
  m.use(COMP_NITRIDE);
  m.at([-0.0226, 0.013, -0.046], null, () => m.side(poly([
    [0.0052, -0.011], [0.0052, 0.011], [-0.0052, 0.011], [-0.0052, -0.011],
  ], 0.0016), 0.0034, { bevel: 0.0007 }));
  m.at([-0.0246, 0.018, -0.046], null, () => serrations(m, 5, 0.0017, 0.0006, 0.0085, 0.0085, COMP_NITRIDE));

  // 2. Horizontal magazine release bar & beveled press pad below the bolt catch, PLUS battle-rifle rear paddle release.
  m.use(NITRIDE);
  m.at([-0.0214, -0.0055, -0.048], null, () => m.side(poly([
    [0.018, -0.0032], [0.018, 0.0032], [-0.018, 0.0032], [-0.018, -0.0032],
  ], 0.0012), 0.0038, { bevel: 0.0008 }));
  m.at([-0.0232, -0.0055, -0.036], null, () => m.box(0.0022, 0.0068, 0.011, 0.0006));
  // Ambidextrous paddle mag release tucked right behind the magwell ahead of the trigger guard.
  m.use(COMP_NITRIDE);
  m.at([0, -0.024, -0.042], [0.16, 0, 0], () => m.side(poly([
    [0.0045, 0.010], [0.0055, -0.011], [-0.0035, -0.012], [-0.0045, 0.010],
  ], 0.0012), 0.015, { bevel: 0.001 }));

  // 3. Rotary fire selector hub, tapered ribbed thumb lever, and 3 stamped position detent stops above the grip (`spine-v2-rear.png`).
  m.use(COMP_NITRIDE);
  m.at([-0.0202, 0.007, 0.036], [0, Math.PI / 2, 0], () => m.cyl(0.0068, 0.0042, 16, 0.0009));
  m.use(NITRIDE);
  m.at([-0.0226, 0.0062, 0.026], [0.18, 0, 0], () => m.side(poly([
    [0.010, -0.0036], [0.010, 0.0036], [-0.011, 0.0024], [-0.011, -0.0024],
  ], 0.001), 0.0044, { bevel: 0.0008 }));
  m.at([-0.0249, 0.0056, 0.022], [0.18, 0, 0], () => m.box(0.0016, 0.0052, 0.009, 0.0004));
  // Selector position stop pins (safe / semi / auto arc).
  for (const [dy, dz] of [[0.0105, 0.036], [0.0082, 0.0265], [-0.0018, 0.025]] as const) {
    m.at([-0.0202, 0.007 + dy, dz], [0, Math.PI / 2, 0], () => rivet(m, 0.0013, STEEL_BRIGHT));
  }

  // Receiver cross-pins & takedown hardware on both flanks.
  m.mirror(() => {
    hexX(m, 0.0205, 0.014, -0.136, 1, 0.0032, STEEL_BRIGHT);
    hexX(m, 0.0200, 0.006, 0.112, 1, 0.0032, STEEL_BRIGHT);
    screwX(m, 0.0196, 0.006, 0.006, 1, 0.0024, STEEL_BRIGHT);
    screwX(m, 0.0196, 0.006, 0.068, 1, 0.0024, STEEL_BRIGHT);
  });

  // Swept, beveled steel trigger guard curving cleanly between magwell heel and pistol grip tang.
  m.use(NITRIDE);
  m.side(poly([
    [-0.038, -0.006], [-0.036, -0.028, 0.007], [-0.022, -0.0355, 0.006], [0.017, -0.0345, 0.006],
    [0.027, -0.022, 0.005], [0.025, -0.006], [0.020, -0.006], [0.020, -0.020, 0.0035],
    [0.014, -0.0295, 0.004], [-0.020, -0.0305, 0.004], [-0.030, -0.025, 0.004], [-0.033, -0.006],
  ], 0.0012), 0.012, { bevel: 0.0011 });
}

/**
 * Slimmed Spine v2 one-window riveted sheet-steel carry handle, milled top optic channel, and sculpted trapezoidal
 * rear aperture sight block with double-knurled elevation wheel and right-side knurled windage drum.
 */
function carryHandle(m: Mesher): void {
  // Beveled lower mounting feet hugging the upper receiver deck & 45-deg bevels cleanly (`spine-v2-handle-closeup.png`).
  // Their own part (`handleFeet`): the Flat Top (`harrowFlatTop`) takes them off with the rest of the handle.
  shells(m, 'handleFeet', f => {
    const footProf = poly([
      [-0.0168, REC_DECK_Y - 0.0032], [0.0168, REC_DECK_Y - 0.0032],
      [0.0138, REC_DECK_Y + 0.0042], [-0.0138, REC_DECK_Y + 0.0042],
    ], 0.0008);
    m.use(f.body);
    m.at([0, 0, -0.014], null, () => m.front(footProf, 0.242, { bevel: 0.0010 }));

    // Prominent rivet line along both carry-handle mounting feet (4 domed socket rivets per side, `spine-v2-handle-closeup.png`).
    m.mirror(() => {
      for (const z of [-0.118, -0.064, -0.010, 0.044]) {
        m.at([0.0156, REC_DECK_Y - 0.0004, z], [0, Math.PI / 2, 0], () => {
          rivet(m, 0.0031, STEEL_BRIGHT);
          m.use(F.black);
          m.at([0, 0, 0.0016], null, () => m.cyl(0.0011, 0.0006, 8, 0));
        });
      }
    });
  });

  // Slimmed, sleek one-window carry handle arch: angled front strut, top bridge (`y = 0.1145`), angled rear strut.
  // Its own part (`handleArch`): the integrated sight (`harrowIsight`) brings the same arch with a hole through its front post.
  shells(m, 'handleArch', f => {
    const arch = poly([
      ARCH_FRONT_LO, [ARCH_FRONT_HI[0], ARCH_FRONT_HI[1], 0.004], [0.064, 0.1145, 0.003],
      [0.064, 0.094], [0.058, REC_DECK_Y + 0.002],
    ], 0.0018);
    const windowHole = poly([
      [WIN_FRONT_LO[0], WIN_FRONT_LO[1], 0.003], [WIN_FRONT_HI[0], WIN_FRONT_HI[1], 0.003], [0.042, 0.1045, 0.003], [0.049, 0.0835, 0.003],
    ], 0.002);
    m.use(f.body);
    m.side(arch, 0.023, { bevel: 0.0013, holes: [windowHole] });
  });

  // Milled U-channel optic trench along the carry-handle top: twin stepped raised rail lips framing the dark channel floor (`y = 0.1132`).
  // Its own part (`handleRail`): the integrated sight (`harrowIsight`) is the handle's top instead.
  shells(m, 'handleRail', f => {
    m.use(f.dark);
    m.at([0, 0.1130, -0.024], null, () => m.box(0.0168, 0.0022, 0.168, 0.0004));
    m.use(f.body);
    m.mirror(() => {
      m.at([0.0102, 0.1154, -0.024], null, () => m.front(poly([
        [-0.0018, -0.0022], [0.0018, -0.0022], [0.0016, 0.0020], [-0.0018, 0.0020],
      ], 0.0005), 0.172, { bevel: 0.0006 }));
    });
    // Recessed dark cross-slot locking grooves inside the optic channel.
    m.use(F.black);
    for (let i = 0; i < 8; i++) {
      const z = -0.084 + i * 0.017;
      m.at([0, 0.1142, z], null, () => m.box(0.0158, 0.0007, 0.0032, 0.0001));
    }
  });

  // The whole rear sight is its own part (`rearSight`): the tower, its drums, the ears and the peep. The integrated sight's housing
  // stands where it stands.
  shells(m, 'rearSight', f => {
    // Sculpted trapezoidal rear sight tower (`z = +0.056..+0.108`), solid-backed with clean side & rear window for the
    // horizontal double-knurled elevation drum (`spine-v2-rear.png` & `spine-v2-handle-closeup.png`) — ZERO open hollow pole in ADS!
    const y0 = REC_DECK_Y + 0.002;
    const yWin0 = 0.094;
    const yWin1 = 0.1075;
    const yDeck = 0.1145;

    // Lower solid tapered base block below the elevation drum window (`y0..yWin0`).
    const baseLo: V3[] = [
      [-0.0148, y0, 0.056], [0.0148, y0, 0.056], [0.0148, y0, 0.108], [-0.0148, y0, 0.108],
    ];
    const baseHi: V3[] = [
      [-0.0132, yWin0, 0.060], [0.0132, yWin0, 0.060], [0.0132, yWin0, 0.103], [-0.0132, yWin0, 0.103],
    ];
    const sBase = new Solid();
    sBase.face([baseLo[0]!, baseLo[1]!, baseHi[1]!, baseHi[0]!], [0, 0, -1]);
    sBase.face([baseLo[1]!, baseLo[2]!, baseHi[2]!, baseHi[1]!], [1, 0, 0]);
    sBase.face([baseLo[2]!, baseLo[3]!, baseHi[3]!, baseHi[2]!], [0, 0, 1]);
    sBase.face([baseLo[3]!, baseLo[0]!, baseHi[0]!, baseHi[3]!], [-1, 0, 0]);
    sBase.face([baseLo[0]!, baseLo[3]!, baseLo[2]!, baseLo[1]!], [0, -1, 0]);
    sBase.face([baseHi[0]!, baseHi[1]!, baseHi[2]!, baseHi[3]!], [0, 1, 0]);
    sBase.build(m, f.body, 0.0010);

    // Front & rear tapered pillars flanking the elevation drum window (`yWin0..yDeck`), leaving a crisp horizontal window
    // on both sides AND a narrow centered horizontal drum-sighting slot on the back face!
    const buildPillar = (zF0: number, zR0: number, zF1: number, zR1: number) => {
      const pLo: V3[] = [[-0.0132, yWin0, zF0], [0.0132, yWin0, zF0], [0.0132, yWin0, zR0], [-0.0132, yWin0, zR0]];
      const pHi: V3[] = [[-0.0114, yDeck, zF1], [0.0114, yDeck, zF1], [0.0114, yDeck, zR1], [-0.0114, yDeck, zR1]];
      const s = new Solid();
      s.face([pLo[0]!, pLo[1]!, pHi[1]!, pHi[0]!], [0, 0, -1]);
      s.face([pLo[1]!, pLo[2]!, pHi[2]!, pHi[1]!], [1, 0, 0]);
      s.face([pLo[2]!, pLo[3]!, pHi[3]!, pHi[2]!], [0, 0, 1]);
      s.face([pLo[3]!, pLo[0]!, pHi[0]!, pHi[3]!], [-1, 0, 0]);
      s.face([pLo[0]!, pLo[3]!, pLo[2]!, pLo[1]!], [0, -1, 0]);
      s.face([pHi[0]!, pHi[1]!, pHi[2]!, pHi[3]!], [0, 1, 0]);
      s.build(m, f.body, 0.0009);
    };
    // Front pillar (joins smoothly to carry handle rear arch).
    buildPillar(0.060, 0.072, 0.062, 0.073);
    // Solid rear corner buttresses flanking the rear drum slot (so back view is armored & clean!).
    m.mirror(() => {
      const cLo: V3[] = [[0.0068, yWin0, 0.092], [0.0132, yWin0, 0.092], [0.0132, yWin0, 0.103], [0.0068, yWin0, 0.103]];
      const cHi: V3[] = [[0.0060, yDeck, 0.091], [0.0114, yDeck, 0.091], [0.0114, yDeck, 0.099], [0.0060, yDeck, 0.099]];
      const s = new Solid();
      s.face([cLo[0]!, cLo[1]!, cHi[1]!, cHi[0]!], [0, 0, -1]);
      s.face([cLo[1]!, cLo[2]!, cHi[2]!, cHi[1]!], [1, 0, 0]);
      s.face([cLo[2]!, cLo[3]!, cHi[3]!, cHi[2]!], [0, 0, 1]);
      s.face([cLo[3]!, cLo[0]!, cHi[0]!, cHi[3]!], [-1, 0, 0]);
      s.face([cLo[0]!, cLo[3]!, cLo[2]!, cLo[1]!], [0, -1, 0]);
      s.face([cHi[0]!, cHi[1]!, cHi[2]!, cHi[3]!], [0, 1, 0]);
      s.build(m, f.body, 0.0007);
    });

    // Solid upper bridge deck separating the elevation drum window from the rear peep sight (`yWin1..yDeck`).
    m.use(f.dark);
    m.at([0, (yWin1 + yDeck) * 0.5, 0.083], null, () => m.box(0.0226, yDeck - yWin1 + 0.001, 0.032, 0.0008));

    // Double-tier horizontal knurled elevation wheel tucked inside the cutout window (`spine-v2-handle-closeup.png`).
    m.at([0, (yWin0 + yWin1) * 0.5 + 0.0026, 0.083], [Math.PI / 2, 0, 0], () => {
      knurl(m, 0.0108, 0.0046, f.dark, 22, 0.0005);
    });
    m.at([0, (yWin0 + yWin1) * 0.5 - 0.0026, 0.083], [Math.PI / 2, 0, 0], () => {
      knurl(m, 0.0108, 0.0046, f.dark, 22, 0.0005);
    });
    m.use(STEEL_BRIGHT);
    m.at([0, (yWin0 + yWin1) * 0.5, 0.083], [Math.PI / 2, 0, 0], () => m.cyl(0.0102, 0.0014, 18, 0.0003));

    // Contoured protective rear sight ears (`yDeck..0.1315`) framing the circular peep aperture.
    const earSide = poly([
      [0.066, yDeck - 0.001], [0.070, 0.1312, 0.0024], [0.095, 0.1312, 0.0024], [0.099, yDeck - 0.001],
    ], 0.0012);
    m.use(f.body);
    m.mirror(() => {
      m.at([0.0096, 0, 0], null, () => m.side(earSide, 0.0042, { bevel: 0.0008 }));
    });

    // Slotted pivot cross-screw on the left ear (`spine-v2-handle-closeup.png`) & prominent knurled windage drum on the right ear (`spine-v2-rear.png`).
    screwX(m, -0.0120, 0.1235, REAR_SIGHT_Z - 0.003, -1, 0.0035, STEEL_BRIGHT);
    m.at([0.0152, 0.1235, REAR_SIGHT_Z - 0.003], [0, Math.PI / 2, 0], () => {
      knurl(m, 0.0064, 0.0062, f.dark, 20, 0.0005);
    });
    m.use(STEEL_BRIGHT);
    m.at([0.0185, 0.1235, REAR_SIGHT_Z - 0.003], [0, Math.PI / 2, 0], () => m.cyl(0.0030, 0.0010, 12, 0.0003));

    // Circular rear peep aperture centered strictly on [0, SIGHT_Y = 0.1245, REAR_SIGHT_Z = 0.088].
    m.at([0, SIGHT_Y, REAR_SIGHT_Z], null, () => {
      m.use(f.dark);
      m.pipe(0.0069, 0.0050, 0.0038, 24);
      m.at([0, -0.0078, 0], null, () => m.box(0.0076, 0.0055, 0.0048, 0.0005));
    });
  });
}

/** Ribbed walnut pistol grip, plus swappable steel-framed walnut stock (`stockStd`) and Swedish AK5 folding skeleton stock (`stockFold`). */
function furniture(m: Mesher): void {
  // Ribbed walnut pistol grip: ergonomic swept curve with crisp horizontal grip grooves and steel base cap.
  finishVariants(m, 'gripPanel', f => {
    m.use(f.base);
    const gripProf = curve([
      [0.027, -0.004], [0.065, -0.004], [0.069, -0.018], [0.079, -0.044],
      [0.092, -0.078], [0.097, -0.098], [0.084, -0.110], [0.054, -0.106],
      [0.046, -0.074], [0.036, -0.042], [0.028, -0.018],
    ], 3);
    m.side(gripProf, 0.0305, { bevel: 0.0048, smooth: 50 });

    // Eleven crisp horizontal grip ribs wrapping the walnut pistol grip (`spine-v2-hero.png`).
    m.use(f.dark);
    for (let i = 0; i < 11; i++) {
      const t = i / 10;
      const y = -0.026 - t * 0.070;
      const z = 0.050 + t * 0.023 + Math.sin(t * Math.PI) * 0.0025;
      m.at([0, y, z], [0.31, 0, 0], () => m.box(0.0322, 0.0024, 0.036, 0.0006));
    }
  });
  // Steel grip tang & bottom pommel cap.
  m.use(COMP_NITRIDE);
  m.at([0, -0.108, 0.070], [0.12, 0, 0], () => m.box(0.026, 0.004, 0.032, 0.001));

  // Default stock: Spine v2 steel-framed walnut stock (`stockStd`, hidden when `harrowStock` is fitted).
  m.part('stockStd', [0, 0, 0], () => {
    const outerFrame = poly([
      [0.156, 0.062, 0.004], [0.386, 0.058, 0.005], [0.394, 0.048, 0.004],
      [0.390, -0.078, 0.006], [0.376, -0.084, 0.005], [0.184, -0.002, 0.010],
      [0.156, -0.002, 0.004],
    ], 0.003);
    const woodCutout = poly([
      [0.174, 0.049, 0.004], [0.372, 0.046, 0.004], [0.370, -0.066, 0.005],
      [0.188, 0.010, 0.006], [0.172, 0.018, 0.004],
    ], 0.003);

    // Inset sculpted walnut stock panels filling the steel frame cleanly.
    finishVariants(m, 'stockPanel', f => {
      m.use(f.base);
      m.side(woodCutout, 0.0315, { bevel: 0.0036, smooth: 45 });
    });

    // The steel perimeter frame round it, its collar, butt plate and sling loop: bright, or dark on the conversions.
    bright(m, 'stockStdMetal', s => {
      m.use(s.body);
      m.side(outerFrame, 0.0355, { bevel: 0.0030, holes: [woodCutout] });

      // Subtle collar where stock neck joins the faceted rear receiver shoulder.
      m.use(s.dark);
      m.at([0, 0.030, 0.162], null, () => m.box(0.0365, 0.064, 0.010, 0.0014));

      // Ribbed steel/rubber buttplate at the rear of the stock.
      m.use(F.rubber);
      m.side(poly([
        [0.386, 0.060], [0.402, 0.058, 0.003], [0.398, -0.082, 0.004], [0.384, -0.084],
      ], 0.002), 0.0365, { bevel: 0.0024 });
      m.use(s.dark);
      for (let i = 0; i < 8; i++) {
        m.at([0, 0.044 - i * 0.016, 0.402], null, () => m.box(0.030, 0.0034, 0.0024, 0.0005));
      }

      // Hanging rear steel sling swivel loop beneath the stock toe.
      m.use(STEEL_BRIGHT);
      m.at([0, -0.072, 0.340], null, () => m.box(0.010, 0.010, 0.016, 0.0012));
      m.tube([
        [-0.006, -0.076, 0.340], [-0.006, -0.092, 0.344], [0, -0.095, 0.344],
        [0.006, -0.092, 0.344], [0.006, -0.076, 0.340],
      ], 0.0020, { seg: 6 });
    });
  });

  // Mod stock (`harrowStock`): Swedish AK5 folding steel skeleton stock (shown unfolded).
  m.part('stockFold', [0, 0, 0], () => {
    bright(m, 'stockFoldMetal', s => {
      m.use(s.dark);
      m.at([0, 0.029, 0.162], null, () => m.box(0.0385, 0.064, 0.026, 0.002));
      // Vertical folding knuckle cylinder on the right side (AK5 folds to the right) + release latch button on the left.
      m.use(s.body);
      m.at([0.021, 0.029, 0.170], [Math.PI / 2, 0, 0], () => m.cyl(0.0070, 0.064, 16));
      m.use(STEEL_BRIGHT);
      m.at([0.021, 0.029, 0.170], [Math.PI / 2, 0, 0], () => m.cyl(0.0034, 0.072, 12));
      m.at([-0.0205, 0.026, 0.164], null, () => m.box(0.004, 0.020, 0.012, 0.001));

      // Classic Swedish AK5 open triangular/trapezoidal steel skeleton struts.
      m.use(s.body);
      m.tube([[0, 0.054, 0.172], [0, 0.052, 0.370]], 0.0100, { seg: 14 });
      m.tube([[0, 0.004, 0.172], [0, -0.024, 0.255], [0, -0.068, 0.370]], 0.0086, { seg: 12 });
      m.use(s.dark);
      m.tube([[0, 0.050, 0.215], [0, -0.004, 0.195]], 0.0054, { seg: 10 });
      // Rear vertical steel butt frame bar connecting upper and lower struts.
      m.use(s.body);
      m.side(poly([
        [0.362, 0.060], [0.378, 0.060, 0.003], [0.378, -0.076, 0.003], [0.362, -0.076],
      ], 0.002), 0.026, { bevel: 0.0022 });

      // Ribbed black rubber AK5 buttpad bolted to the steel skeleton rear bar.
      m.use(F.rubber);
      m.side(poly([
        [0.376, 0.062], [0.394, 0.058, 0.004], [0.392, -0.078, 0.004], [0.376, -0.078],
      ], 0.002), 0.032, { bevel: 0.0026 });
      m.use(s.dark);
      for (let i = 0; i < 7; i++) {
        m.at([0, 0.042 - i * 0.018, 0.394], null, () => m.box(0.024, 0.0032, 0.0022, 0.0004));
      }
      m.use(STEEL_BRIGHT);
      m.at([-0.012, 0.035, 0.360], null, () => m.box(0.006, 0.022, 0.008, 0.001));
    });
  });

  // Mod stock (`harrowPoly`): black polymer fixed stock (`stockPoly`), owner's reference `harrow-stock-sight/ref/stock.png`.
  m.part('stockPoly', [0, 0, 0], () => polymerStock(m));
  // Mod stock (`harrowSkeleton`): black, hollow, hinged on its own end cap.
  m.part('stockSkeleton', [0, 0, 0], () => skeletonStock(m));
}

/**
 * The Flat Top (`harrowFlatTop`, part `flatTop`): where the carry handle's feet stood, a low steel plate on the receiver's deck,
 * its shoulders chamfered into the receiver's own slopes, with a full-length rail on it. The flip-up rear sight stands on the
 * rail's tail (`flatRear`, its sight `flatRearSight` gone under an optic).
 */
function flatTop(m: Mesher): void {
  const len = FLAT_REAR - FLAT_FRONT;
  const mid = (FLAT_REAR + FLAT_FRONT) / 2;
  shells(m, 'flatTop', f => {
    m.use(f.body);
    m.at([0, 0, mid], null, () => m.front(poly([
      [-0.0170, REC_DECK_Y - 0.0034], [0.0170, REC_DECK_Y - 0.0034], [0.0128, FLAT_RAIL_Y + 0.0006, 0.0012], [-0.0128, FLAT_RAIL_Y + 0.0006, 0.0012],
    ], 0.0008), len, { bevel: 0.0012 }));
    m.at([0, FLAT_RAIL_Y, 0], null, () => rail(m, 0.1040, FLAT_FRONT + 0.003, 0.0212, COMP_NITRIDE));
    // Four flush screws a side through the plate's shoulders into the receiver.
    m.mirror(() => {
      for (const z of [-0.124, -0.050, 0.024, 0.098]) screwX(m, 0.0158, REC_DECK_Y - 0.0006, z, 1, 0.0022, STEEL_BRIGHT);
    });
  });

  m.part('flatRear', [0, 0, 0], () => m.part('flatRearSight', [0, 0, 0], () => bright(m, 'flatRearSight', f => {
    // The base: a clamp down over the rail's teeth, raked at both ends, with a cross bolt.
    m.use(f.dark);
    m.side(poly([
      [0.0670, 0.0795, 0.0010], [0.0670, 0.0862, 0.0016], [0.0745, 0.0902, 0.0020], [0.1000, 0.0902, 0.0020], [0.1050, 0.0868, 0.0016], [0.1050, 0.0795, 0.0010],
    ], 0.0010), 0.0262, { bevel: 0.0012 });
    m.use(STEEL_BRIGHT);
    m.at([0, 0.0826, 0.0760], [0, Math.PI / 2, 0], () => m.cyl(0.0026, 0.0290, 14, 0.0006));
    // The hinge ahead of the leaf: the base's two knuckles and the pin.
    m.use(f.dark);
    m.mirror(() => m.at([0.0094, 0.0912, REAR_SIGHT_Z], [0, Math.PI / 2, 0], () => m.cyl(0.0046, 0.0046, 20, 0.0007)));
    m.use(STEEL_BRIGHT);
    m.at([0, 0.0912, REAR_SIGHT_Z], [0, Math.PI / 2, 0], () => m.cyl(0.0019, 0.0252, 12, 0.0004));

    // The leaf: a stem off the hinge into a round head, the aperture through it on the sight line.
    m.at([0, FLAT_SIGHT_Y, REAR_SIGHT_Z], null, () => {
      const R = 0.0088;
      const head: V2[] = [];
      for (let i = 0; i <= 20; i++) {
        const t = THREE.MathUtils.degToRad(-48 + (276 * i) / 20);
        head.push([Math.cos(t) * R, Math.sin(t) * R]);
      }
      m.use(f.body);
      m.front([[-0.0064, -0.0178], [0.0064, -0.0178], [0.0064, -0.0098], ...head, [-0.0064, -0.0098]], 0.0040, { bevel: 0.0007, smooth: 30, holes: [circle(0, 0, 0.0056, 32)] });
      m.use(f.dark);
      m.pipe(0.0068, 0.0050, 0.0052, 32);
      // Windage: a small knurled drum on the right of the stem, its screw end on the left.
      m.at([0.0084, -0.0098, 0], [0, Math.PI / 2, 0], () => knurl(m, 0.0040, 0.0040, f.dark, 18, 0.0004));
      m.use(STEEL_BRIGHT);
      m.at([0, -0.0098, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0021, 0.0216, 12, 0.0004));
    });
  })));
}

/**
 * The integrated sight (`harrowIsight`, part `isight`): a compact 3x scope housed at the carry handle's back, seen through a
 * round hole in the handle's front post (owner's references `harrow-stock-sight/ref/sight-ref-*.png`). The handle is the plain
 * arch with its front post cut and a slanted boss with the hole put in the cut (its bore runs straight along the line of sight);
 * at the back a chunky steel housing (NITRIDE, its cradle, panels and tube in the darker COMP_NITRIDE) stands over the receiver, the handle's top bar running forward out of its front
 * face. Its front face holds the blue-tinted objective on the line of sight and, on the chamfer above, a small round window with a
 * red-orange glint; behind the housing a short cradled scope tube ends in a ribbed cap, a small rubber eyecup and the eyepiece
 * glass. Fitted, the plain arch (`handleArch`), the optic rail (`handleRail`) and the whole rear sight (`rearSight`) are hidden.
 * The reticle (`reticle.ts`) and the eyepiece's dark rim are added after the Model is made (`isightLens`). Aimed, the gun behind
 * the eyepiece's circle is masked (VmUniforms.uScope).
 */
function integratedSight(m: Mesher, f: Shell): void {
  // The handle: the plain arch, its front post cut between `cutLo` and `cutHi` around the line of sight.
  const cutLo = IS_Y - 0.0105;
  const cutHi = IS_Y + 0.0065;
  m.use(f.body);
  m.side(poly([
    ARCH_FRONT_LO, [0.058, REC_DECK_Y + 0.002], [0.064, 0.094], [0.064, 0.1145, 0.003], [ARCH_FRONT_HI[0], ARCH_FRONT_HI[1], 0.004],
    [postOuterZ(cutHi), cutHi, 0], [postInnerZ(cutHi), cutHi, 0], [WIN_FRONT_HI[0], WIN_FRONT_HI[1], 0],
    [0.042, 0.1045, 0.003], [0.049, 0.0835, 0.003], [WIN_FRONT_LO[0], WIN_FRONT_LO[1], 0],
    [postInnerZ(cutLo), cutLo, 0], [postOuterZ(cutLo), cutLo, 0],
  ], 0.0018), 0.023, { bevel: 0.0013 });
  // The boss in the cut: a little proud of the post all round, leaning with it, the hole with a chamfered rim through it.
  const lean = (ARCH_FRONT_HI[0] - ARCH_FRONT_LO[0]) / (ARCH_FRONT_HI[1] - ARCH_FRONT_LO[1]);
  const zPost = (postOuterZ(IS_Y) + postInnerZ(IS_Y)) / 2;
  const depth = postInnerZ(IS_Y) - postOuterZ(IS_Y) + 0.002;
  m.at([0, IS_Y, zPost], null, () => m.sheared(lean, () => {
    m.front(rect(-0.0124, -0.0145, 0.0124, 0.0115, 0.0018), depth, { bevel: 0.0011, holes: [circle(0, 0, IS_HOLE_R, 32)] });
  }));

  // The housing: a chunky steel block over the receiver's rear, a chamfer across its top front, rounded all over.
  const zF = IS_FRONT;
  const zB = 0.086;
  const yB = REC_DECK_Y - 0.001;
  const yT = 0.1235;
  const yC = 0.111;
  m.use(f.body);
  m.side(poly([[zF, yB, 0.002], [zF, yC, 0.003], [zF + 0.0125, yT, 0.004], [zB, yT, 0.004], [zB, yB, 0.002]], 0.002), 0.042, { bevel: 0.0032, smooth: 40 });
  // The cradle behind it in the darker steel, the scope tube lying in it.
  m.use(f.dark);
  m.side(poly([[zB - 0.004, yB, 0], [zB - 0.004, IS_Y + 0.0035, 0], [0.1065, IS_Y + 0.0035, 0.003], [0.1065, yB, 0.002]], 0.002), 0.040, { bevel: 0.0026, smooth: 40 });
  // A raised moulded panel and screws on each flank, a small vent hole on top.
  m.mirror(() => {
    m.use(f.dark);
    m.at([0.0212, 0.1005, (zF + zB) / 2 + 0.002], null, () => m.box(0.0016, 0.0150, 0.036, 0.0006, 0.002));
    screwX(m, 0.0209, 0.0835, zF + 0.010, 1, 0.0021, F.steelDark);
    screwX(m, 0.0209, 0.0835, zB - 0.012, 1, 0.0021, F.steelDark);
    screwX(m, 0.0199, 0.0835, 0.098, 1, 0.0019, F.steelDark);
  });
  m.use(F.black);
  m.at([0.007, yT + 0.0002, 0.072], [Math.PI / 2, 0, 0], () => m.cyl(0.0013, 0.001, 12, 0));

  // The scope tube: its body in the cradle, a ribbed cap at the back, bored to the eyepiece.
  m.at([0, IS_Y, 0], null, () => {
    const bore = IS_EYE_R + 0.0005;
    const ribs: [number, number][] = [];
    for (let i = 0; i < 5; i++) {
      const z = 0.1165 - i * 0.0026;
      ribs.push([0.0188, z], [0.0188, z - 0.0016], [0.0179, z - 0.0019], [0.0179, z - 0.0023], [0.0188, z - 0.0026]);
    }
    m.use(f.dark);
    m.lathe([[bore, 0.1165], ...ribs, [0.0174, 0.1035], [0.0174, zB - 0.006], [bore, zB - 0.006], [bore, 0.1165]], 40);
    // Two raised flats along its top.
    for (const s of [-1, 1]) {
      m.at([0, 0, 0.0955], [0, 0, s * 0.55], () => m.at([0, 0.0172, 0], null, () => m.box(0.0042, 0.0022, 0.016, 0.0007)));
    }
    // Dark inside, so the housing is not what shows through the glass at the hip.
    m.use(F.black);
    m.at([0, 0, 0.100], null, () => m.cyl(bore, 0.0006, 36, 0));
    // The small rubber eyecup and the eyepiece glass inside it.
    m.use(F.rubber);
    m.lathe([
      [IS_EYE_R + 0.0004, IS_EYE_END], [0.0166, IS_EYE_END - 0.0010], [0.0170, IS_EYE_END - 0.0060], [0.0170, 0.1160],
      [IS_EYE_R + 0.0004, 0.1160], [IS_EYE_R + 0.0004, IS_EYE_END],
    ], 40);
    m.use(F.black);
    m.at([0, 0, IS_EYE_BACK + 0.0004], null, () => m.pipe(IS_EYE_R + 0.0005, IS_EYE_R - 0.0004, 0.0012, 36));
    m.sightGlass(() => m.at([0, 0, IS_EYE_BACK], null, () => m.cyl(IS_EYE_R, 0.0006, 36, 0)));

    // The objective in the housing's front face, on the line of sight: a black bezel, the blue-tinted lens set back in it.
    m.use(F.black);
    m.at([0, 0, zF - 0.0008], null, () => m.pipe(IS_HOLE_R + 0.0022, IS_HOLE_R, 0.0034, 36));
    m.use(IS_LENS_BLUE);
    m.at([0, 0, zF + 0.0004], null, () => m.cyl(IS_HOLE_R, 0.0008, 32, 0));
    m.sightGlass(() => m.at([0, 0, zF - 0.0006], null, () => m.cyl(IS_HOLE_R, 0.0005, 32, 0)));
  });

  // The small round window on the chamfer above: a raised ring, dark red glass and a thin red-orange glint along its top.
  const nz = -(yT - yC);
  const ny = 0.0125;
  m.at([0, (yC + yT) / 2 + 0.0004, zF + 0.0062 - 0.0004], [Math.atan2(-ny, nz), 0, 0], () => {
    m.use(F.black);
    m.at([0, 0, 0.0004], null, () => m.pipe(0.0058, 0.0043, 0.0018, 32));
    m.use(IS_LENS_RED);
    m.cyl(0.0043, 0.0012, 32, 0);
    m.glow('isightGlint', () => {
      m.at([0, 0, 0.0007], null, () => m.lathe([
        [0.0039, 0.0002], [0.0042, 0.0002], [0.0042, -0.0002], [0.0039, -0.0002], [0.0039, 0.0002],
      ], 14, { a0: Math.PI * 0.18, a1: Math.PI * 0.62 }));
    });
    m.glass(() => m.at([0, 0, 0.0008], null, () => m.cyl(0.0043, 0.0004, 32, 0)));
  });
}

/** The integrated sight's reticle disc on its plane and its eyepiece's dark rim and socket. Call after the Model is made. */
function isightLens(model: Model): void {
  const part = model.parts.isight;
  if (!part) return;
  eyepieceShade(model, 'isight', [0, IS_Y, IS_EYE_BACK], IS_EYE_R);
  const map = holdoverReticle();
  if (!map) return;
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(IS_RETICLE_R, 64),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  disc.name = 'isightReticle';
  disc.position.set(0, IS_Y, IS_RETICLE_Z);
  disc.renderOrder = 1;
  part.add(disc);
}

/**
 * Sculpted wide MP5 Navy "tropical" handguard:
 * distinctly wider than tall (~60 mm wide × ~40 mm tall), recessed upper finger/thumb shelf,
 * bold flared front hand-stop lip, ergonomic side finger ridges, and 11 transverse underside ribs.
 */
function mp5NavyHandguard(m: Mesher, f: FurnitureFinish): void {
  // Parametric cross-section generator (20 CCW points in XY looking toward -Z) along Z from front lip (-0.364) to trunnion (-0.156).
  // Built front-to-rear so `m.loft` produces outward normals on both the shell and end caps.
  const zStations: readonly {
    z: number;
    wCheek: number;
    wShelf: number;
    yBot: number;
    yCheek: number;
    yShelf: number;
    yTop: number;
  }[] = [
    // Flared front hand-stop lip (bold outward & downward flare so the hand cannot slip onto the hot stub barrel).
    { z: -0.364, wCheek: 0.0320, wShelf: 0.0255, yBot: 0.0110, yCheek: 0.0285, yShelf: 0.0445, yTop: 0.0565 },
    { z: -0.358, wCheek: 0.0338, wShelf: 0.0265, yBot: 0.0098, yCheek: 0.0285, yShelf: 0.0450, yTop: 0.0570 },
    { z: -0.349, wCheek: 0.0324, wShelf: 0.0252, yBot: 0.0128, yCheek: 0.0295, yShelf: 0.0450, yTop: 0.0568 },
    // Main wide tropical grip body (60 mm wide × 41 mm tall: 1.46× wider than tall!).
    { z: -0.336, wCheek: 0.0296, wShelf: 0.0232, yBot: 0.0158, yCheek: 0.0305, yShelf: 0.0445, yTop: 0.0562 },
    { z: -0.305, wCheek: 0.0304, wShelf: 0.0235, yBot: 0.0154, yCheek: 0.0302, yShelf: 0.0442, yTop: 0.0560 },
    { z: -0.265, wCheek: 0.0308, wShelf: 0.0238, yBot: 0.0148, yCheek: 0.0298, yShelf: 0.0440, yTop: 0.0560 },
    { z: -0.225, wCheek: 0.0302, wShelf: 0.0236, yBot: 0.0144, yCheek: 0.0295, yShelf: 0.0438, yTop: 0.0560 },
    { z: -0.188, wCheek: 0.0284, wShelf: 0.0228, yBot: 0.0142, yCheek: 0.0292, yShelf: 0.0438, yTop: 0.0562 },
    // Clean taper into the heavy steel rear trunnion collar.
    { z: -0.164, wCheek: 0.0254, wShelf: 0.0215, yBot: 0.0142, yCheek: 0.0292, yShelf: 0.0442, yTop: 0.0565 },
    { z: -0.156, wCheek: 0.0238, wShelf: 0.0205, yBot: 0.0146, yCheek: 0.0295, yShelf: 0.0445, yTop: 0.0565 },
  ];

  const rings: V3[][] = zStations.map(s => {
    const { z, wCheek: w, wShelf: ws, yBot: yb, yCheek: yc, yShelf: ys, yTop: yt } = s;
    const wTop = 0.0138;
    // 20 CCW points: broad flat-crowned belly -> wide rounded palm cheeks -> crisp upper finger-rest ledge -> top under tube.
    return [
      [0, yb, z],
      [w * 0.42, yb + 0.0010, z],
      [w * 0.74, yb + 0.0040, z],
      [w * 0.94, yb + 0.0092, z],
      [w, yc, z],
      [w * 0.98, yc + 0.0068, z],
      [w * 0.89, ys - 0.0032, z],
      [ws, ys, z],
      [ws * 0.94, ys + 0.0052, z],
      [wTop, yt, z],
      [-wTop, yt, z],
      [-ws * 0.94, ys + 0.0052, z],
      [-ws, ys, z],
      [-w * 0.89, ys - 0.0032, z],
      [-w * 0.98, yc + 0.0068, z],
      [-w, yc, z],
      [-w * 0.94, yb + 0.0092, z],
      [-w * 0.74, yb + 0.0040, z],
      [-w * 0.42, yb + 0.0010, z],
    ];
  });

  m.use(f.base);
  m.loft(rings, { capStart: true, capEnd: true });

  // Crisp upper longitudinal recessed finger/thumb channel tucked directly under the upper lip on both flanks.
  m.mirror(() => {
    m.use(f.dark);
    m.at([0.0242, 0.0456, -0.258], [0.008, 0, 0], () => m.side(poly([
      [0.088, -0.0024], [0.088, 0.0024], [-0.088, 0.0024], [-0.088, -0.0024],
    ], 0.0010), 0.0036, { bevel: 0.0008 }));

    // Sculpted longitudinal finger-rest ridge lip right below the thumb groove (catches top light cleanly).
    m.use(f.base);
    m.at([0.0282, 0.0410, -0.260], [0.008, 0, 0], () => m.side(poly([
      [0.090, -0.0020], [0.090, 0.0020], [-0.090, 0.0020], [-0.090, -0.0020],
    ], 0.0010), 0.0042, { bevel: 0.0010 }));

    // Six sculpted ergonomic finger traction ridges along the wide palm cheeks.
    for (let i = 0; i < 6; i++) {
      const z = -0.194 - i * 0.0255;
      m.use(f.grip);
      m.at([0.0304, 0.0302, z], [0.16, 0, -0.06], () => m.box(0.0034, 0.0155, 0.0105, 0.0012));
      m.use(f.dark);
      m.at([0.0298, 0.0302, z - 0.0125], [0.16, 0, -0.06], () => m.box(0.0024, 0.0140, 0.0042, 0.0006));
    }

    // Authentic MP5 front push-pin housing boss & cross-pin near the upper front corner.
    m.use(f.dark);
    m.at([0.0232, 0.0525, -0.346], [0, Math.PI / 2, 0], () => m.cyl(0.0052, 0.0055, 14, 0.0008));
    m.use(COMP_NITRIDE);
    m.at([0.0258, 0.0525, -0.346], [0, Math.PI / 2, 0], () => m.cyl(0.0028, 0.0024, 12, 0.0004));
  });

  // Eleven crisp transverse grip ribs wrapping across the wide underside belly!
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const z = -0.180 - t * 0.154;
    const yb = 0.0142 + t * 0.0016;
    const rw = 0.044 + Math.sin(t * Math.PI) * 0.005;
    m.use(f.grip);
    m.at([0, yb, z], null, () => m.front(poly([
      [-rw * 0.5, 0.0032], [-rw * 0.42, -0.0018], [rw * 0.42, -0.0018], [rw * 0.5, 0.0032],
    ], 0.0010), 0.0076, { bevel: 0.0012 }));
    if (i < 10) {
      m.use(f.dark);
      m.at([0, yb + 0.0012, z - 0.0077], null, () => m.box(rw * 0.88, 0.0020, 0.0038, 0.0004));
    }
  }

  // Forward curved lip highlight rim accenting the flared front hand-stop chin.
  m.use(f.dark);
  m.at([0, 0.0155, -0.354], [0.22, 0, 0], () => m.box(0.054, 0.0032, 0.006, 0.0008));
}

/**
 * Standard, short (MP5 Navy), SD (black ribbed shroud, integral can) and long (slotted shroud) barrel/handguard assemblies,
 * plus the shared shifting muzzle mount holding the 3-prong flash hider, ported brake, and octagonal-collar suppressor.
 */
function barrels(m: Mesher): void {
  // 1. Default barrel (`barrelStd`, hidden by `harrowShort` and `harrowLong`):
  //    Galil-style flatter slab-sided walnut handguard + G3 cocking tube + hooded front sight + stepped heavy barrel.
  m.part('barrelStd', [0, 0, 0], () => {
    const galilProf = poly([
      [-0.0175, 0.012], [0.0175, 0.012], [0.0222, 0.021, 0.0025], [0.0222, 0.055, 0.0025],
      [0.0148, 0.063, 0.0022], [-0.0148, 0.063, 0.0022], [-0.0222, 0.055, 0.0025], [-0.0222, 0.021, 0.0025],
    ], 0.0018);
    m.part('stdFurniture', [0, 0, 0], () => {
      m.part('stdOwn762', [0, 0, 0], () => {
        finishVariants(m, 'stdGuard', f => {
          m.use(f.base);
          m.at([0, 0, -0.278], null, () => m.front(galilProf, 0.246, { bevel: 0.0022 }));

          // Subtle longitudinal finger relief groove carved into both flat walnut slab flanks.
          m.use(f.dark);
          m.mirror(() => {
            m.at([0.0218, 0.034, -0.278], null, () => m.box(0.0014, 0.008, 0.210, 0.0005));
          });
        });

        // Three crisp dark elongated cooling vent slots along the upper side of the walnut handguard (`spine-v2-hero.png`).
        m.use(F.black);
        m.mirror(() => {
          for (const z of [-0.245, -0.295, -0.345]) {
            m.at([0.0214, 0.049, z], null, () => m.box(0.0028, 0.0070, 0.034, 0.0012));
          }
          // Flush steel accessory rail pad at z = -0.335 for clean weapon light / laser clamping.
          m.use(COMP_NITRIDE);
          m.at([0.0224, 0.038, -0.335], null, () => m.box(0.0024, 0.011, 0.038, 0.0005));
          m.use(F.black);
        });

        // Heavy steel rear handguard ferrule collar and front retainer band (`spine-v2-hero.png`).
        m.use(NITRIDE);
        m.at([0, 0.038, -0.152], null, () => m.front(poly([
          [-0.0232, -0.027], [0.0232, -0.027], [0.0232, 0.025], [0.0152, 0.037], [-0.0152, 0.037], [-0.0232, 0.025],
        ], 0.002), 0.014, { bevel: 0.0014 }));
        m.at([0, 0.038, -0.402], null, () => m.front(poly([
          [-0.0226, -0.027], [0.0226, -0.027], [0.0226, 0.025], [0.0146, 0.035], [-0.0146, 0.035], [-0.0226, 0.025],
        ], 0.002), 0.014, { bevel: 0.0014 }));
        cockingTube(m, FRONT_SIGHT_STD, CHARGE_REST_Z + CHARGE_TRAVEL);
      });
      m.part('stdOwn9', [0, 0, 0], () => slimGuard(m, 'Std', draw => finishVariants(m, 'stdGuard9', draw)));
    });

    // The vented forend in place of all that, then the front sight's collar and the stepped, turned heavy barrel.
    ventedForend(m, 'Std');
    frontSightAssembly(m, FRONT_SIGHT_STD, 'Std');

    m.part('stdBoreBig', [0, 0, 0], () => {
      // Turned multi-step barrel profile from front sight block (-0.436) to muzzle thread shoulder (TIP_AT = -0.562).
      m.use(BARREL_STEEL);
      m.at([0, BORE, 0], null, () => m.lathe([
        [0, -0.434, 0], [0.0118, -0.434], [0.0118, -0.456], [0.0102, -0.460],
        [0.0102, -0.538], [0.0094, -0.541], [0.0094, -0.553], [0.0110, -0.555],
        [0.0110, TIP_AT], [0, TIP_AT, 0],
      ], 22));
      m.use(COMP_NITRIDE);
      m.at([0, BORE, TIP_AT + 0.003], null, () => m.cyl(0.0114, 0.006, 20));
    });
    m.part('stdBoreSlim', [0, 0, 0], () => slimBarrel(m, 'Std'));
  });

  // 2. Short barrel (`barrelShort`, `harrowShort`): the sculpted MP5 Navy handguard (`shortNavy`). With the suppressor the
  //    regular can threads onto its muzzle (the muzzle mount moves back by SHORT_SHIFT).
  m.part('barrelShort', [0, 0, 0], () => {
    const shortNotchZ = CHARGE_REST_Z + SHORT_CHARGE_SHIFT + CHARGE_TRAVEL;

    // 2a. Sculpted MP5 Navy wide handguard + chunky stepped short battle-rifle barrel (`shortNavy`).
    m.part('shortNavy', [0, 0, 0], () => {
      m.part('shortFurniture', [0, 0, 0], () => {
        m.part('shortOwn762', [0, 0, 0], () => {
          finishVariants(m, 'shortGuard', f => {
            mp5NavyHandguard(m, f);
          });

          // Heavy steel trunnion collar & front retainer band around the chunky short barrel.
          m.use(NITRIDE);
          m.at([0, 0.038, -0.152], null, () => m.front(poly([
            [-0.0245, -0.026], [0.0245, -0.026], [0.0245, 0.024], [0.0152, 0.037], [-0.0152, 0.037], [-0.0245, 0.024],
          ], 0.0025), 0.014, { bevel: 0.0015 }));
          m.use(COMP_NITRIDE);
          m.at([0, 0.038, -0.372], null, () => m.front(poly([
            [-0.0215, -0.022], [0.0215, -0.022], [0.0215, 0.020], [0.0142, 0.034], [-0.0142, 0.034], [-0.0215, 0.020],
          ], 0.0022), 0.013, { bevel: 0.0014 }));
          cockingTube(m, FRONT_SIGHT_SHORT, shortNotchZ);
        });
        m.part('shortOwn9', [0, 0, 0], () => slimGuard(m, 'Short', draw => finishVariants(m, 'shortGuard9', draw)));
      });
      ventedForend(m, 'Short');
      m.part('shortJournal', [0, 0, 0], () => {
        // Inner chunky barrel journal visible between handguard front and gas block.
        m.use(BARREL_STEEL);
        m.at([0, BORE, -0.382], null, () => m.cyl(0.0130, 0.028, 20));
      });


      frontSightAssembly(m, FRONT_SIGHT_SHORT, 'Short');

      m.part('shortBoreBig', [0, 0, 0], () => {
        // Chunky heavy stepped short barrel stub from gas block (-0.398) to muzzle shoulder (TIP_SHORT = -0.454).
        m.use(BARREL_STEEL);
        m.at([0, BORE, 0], null, () => m.lathe([
          [0, FRONT_SIGHT_SHORT + 0.002, 0], [0.0128, FRONT_SIGHT_SHORT + 0.002], [0.0128, -0.414],
          [0.0112, -0.418], [0.0112, -0.445], [0.0124, -0.447], [0.0124, TIP_SHORT], [0, TIP_SHORT, 0],
        ], 22));
        m.use(COMP_NITRIDE);
        m.at([0, BORE, TIP_SHORT + 0.003], null, () => m.cyl(0.0126, 0.006, 20));
      });
      m.part('shortBoreSlim', [0, 0, 0], () => slimBarrel(m, 'Short'));
    });
  });

  // 2b. SD barrel (`barrelSd`, `harrowSd`, its own barrel-slot mod): slim cylindrical ribbed BLACK polymer shroud and a fat integral
  //     dark-steel suppressor out of the front, 30% shorter than the first MP5SD can (0.271 m to 0.190 m past the shroud's bezel).
  //     It shuts the muzzle slot (`ModDef.excludes`), so no flash hider, brake or can ever sits on it: `harrowSd` hides `muzzleMount`.
  m.part('barrelSd', [0, 0, 0], () => {
    const shortNotchZ = CHARGE_REST_Z + SHORT_CHARGE_SHIFT + CHARGE_TRAVEL;
    frontSightAssembly(m, FRONT_SIGHT_SHORT, 'Sd', false);
    m.part('sd762', [0, 0, 0], () => {
      cockingTube(m, FRONT_SIGHT_SHORT, shortNotchZ);
      m.use(COMP_NITRIDE);
      m.at([0, 0.044, -0.154], null, () => m.cyl(0.0268, 0.018, 24));
      m.use(SD_POLY);
      m.at([0, 0.041, -0.262], null, () => m.cyl(0.0248, 0.204, 24));
      // Fourteen crisp circumferential grip ribs in black polymer + recessed darker grooves.
      for (let i = 0; i < 14; i++) {
        const z = -0.172 - i * 0.0138;
        m.use(SD_GRIP);
        m.at([0, 0.041, z], null, () => m.cyl(0.0268, 0.0076, 22, 0.0012));
        m.use(SD_DARK);
        m.at([0, 0.041, z - 0.0068], null, () => m.cyl(0.0242, 0.0036, 20, 0.0004));
      }
      // Front steel shroud bezel ring where the fat integral suppressor exits.
      m.use(NITRIDE);
      m.at([0, 0.042, -0.366], null, () => m.pipe(0.0256, 0.0196, 0.014, 24));
      // Heavy front sight bridge collar hugging the fat integral suppressor cleanly.
      m.use(COMP_NITRIDE);
      m.at([0, BORE, FRONT_SIGHT_SHORT], null, () => m.pipe(0.0226, 0.0195, 0.022, 24));

      // Fat integral dark-steel suppressor from inside the shroud (SD_START) to the mouth (SD_END).
      m.use(BARREL_STEEL);
      m.at([0, BORE, (SD_START + SD_END) * 0.5], null, () => m.cyl(0.0195, SD_START - SD_END, 26));
      m.use(COMP_NITRIDE);
      for (const z of [-0.420, -0.468, -0.516]) {
        m.at([0, BORE, z], null, () => m.cyl(0.0201, 0.0045, 26, 0.0008));
      }
      m.at([0, BORE, SD_END + 0.004], null, () => m.pipe(0.0195, 0.0085, 0.009, 26));
      m.use(F.black);
      m.at([0, BORE, SD_END + 0.003], null, () => m.cyl(0.0085, 0.006, 18, 0));
    });
    m.part('sd9', [0, 0, 0], () => {
      cockingTube(m, FRONT_SIGHT_SHORT, shortNotchZ, GUNMETAL, GUNMETAL_DARK);
      slimSd(m);
    });
  });

  // 3. Long barrel (`barrelLong`, `harrowLong`, hides `barrelStd`):
  //    Matches `spine-v2-blueprint.png` long barrel.
  m.part('barrelLong', [0, 0, 0], () => {
    const longNotchZ = CHARGE_REST_Z + LONG_CHARGE_SHIFT + CHARGE_TRAVEL;
    m.part('longFurniture', [0, 0, 0], () => {
      m.part('longOwn762', [0, 0, 0], () => {
        m.use(F.black);
        m.at([0, BORE + 0.004, -0.350], null, () => m.cyl(0.0155, 0.390, 16));

        // Upper slotted shroud (4 elongated horizontal vents + 4 angled front cooling gills per side).
        const upperSide = poly([
          [-0.154, 0.041], [-0.542, 0.041], [-0.542, 0.064], [-0.154, 0.064],
        ], 0.0015);
        const upperHoles: V2[][] = [
          slot(-0.220, 0.054, -0.264, 0.054, 0.0038, 3),
          slot(-0.280, 0.054, -0.324, 0.054, 0.0038, 3),
          slot(-0.340, 0.054, -0.384, 0.054, 0.0038, 3),
          slot(-0.400, 0.054, -0.436, 0.054, 0.0038, 3),
          slot(-0.456, 0.046, -0.464, 0.059, 0.0032, 3),
          slot(-0.474, 0.046, -0.482, 0.059, 0.0032, 3),
          slot(-0.492, 0.046, -0.500, 0.059, 0.0032, 3),
          slot(-0.510, 0.046, -0.518, 0.059, 0.0032, 3),
        ];
        finishVariants(m, 'longGuard', f => {
          m.use(f.base);
          m.mirror(() => {
            m.at([0.0195, 0, 0], null, () => m.side(upperSide, 0.0055, { bevel: 0.001, holes: upperHoles }));
          });
          m.at([0, 0.0625, -0.348], null, () => m.box(0.036, 0.006, 0.388, 0.0014));

          // Lower ribbed forearm.
          const lowerProf = poly([
            [-0.0175, 0.012], [0.0175, 0.012], [0.0222, 0.022, 0.0025], [0.0222, 0.042],
            [-0.0222, 0.042], [-0.0222, 0.022, 0.0025],
          ], 0.0016);
          m.use(f.dark);
          m.at([0, 0, -0.348], null, () => m.front(lowerProf, 0.388, { bevel: 0.002 }));

          for (let i = 0; i < 16; i++) {
            const z = -0.174 - i * 0.0228;
            m.use(f.grip);
            m.at([0, 0.026, z], null, () => m.box(0.0458, 0.025, 0.0115, 0.0014));
          }
        });

        // Short forward Picatinny under-rail + flush side accessory pads.
        m.at([0, 0.0125, 0], [0, 0, Math.PI], () => rail(m, -0.388, -0.532, 0.021, COMP_NITRIDE));
        m.mirror(() => {
          m.use(COMP_NITRIDE);
          m.at([0.0226, 0.038, -0.475], null, () => m.box(0.0024, 0.011, 0.044, 0.0005));
        });

        // Heavy steel rear trunnion ferrule and front retainer collar.
        m.use(NITRIDE);
        m.at([0, 0.038, -0.152], null, () => m.front(poly([
          [-0.0235, -0.027], [0.0235, -0.027], [0.0235, 0.025], [0.0152, 0.037], [-0.0152, 0.037], [-0.0235, 0.025],
        ], 0.002), 0.014, { bevel: 0.0014 }));
        m.at([0, 0.038, -0.545], null, () => m.front(poly([
          [-0.0230, -0.027], [0.0230, -0.027], [0.0230, 0.025], [0.0148, 0.035], [-0.0148, 0.035], [-0.0230, 0.025],
        ], 0.002), 0.015, { bevel: 0.0014 }));

        cockingTube(m, FRONT_SIGHT_LONG, longNotchZ);
      });
      m.part('longOwn9', [0, 0, 0], () => slimGuard(m, 'Long', draw => finishVariants(m, 'longGuard9', draw)));
    });
    ventedForend(m, 'Long');
    frontSightAssembly(m, FRONT_SIGHT_LONG, 'Long');

    m.part('longBoreBig', [0, 0, 0], () => {
      // Turned stepped precision long barrel + 6 flutes.
      m.use(BARREL_STEEL);
      m.at([0, BORE, 0], null, () => m.lathe([
        [0, FRONT_SIGHT_LONG + 0.002, 0], [0.0118, FRONT_SIGHT_LONG + 0.002], [0.0118, -0.600],
        [0.0104, -0.605], [0.0104, -0.718], [0.0114, -0.722], [0.0114, TIP_LONG], [0, TIP_LONG, 0],
      ], 22));
      m.use(COMP_NITRIDE);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        m.at([Math.cos(a) * 0.0099, BORE + Math.sin(a) * 0.0099, -0.662], null, () => {
          m.cyl(0.0014, 0.098, 8, 0.0004);
        });
      }
      m.at([0, BORE, TIP_LONG + 0.004], null, () => m.cyl(0.0116, 0.008, 20));
    });
    m.part('longBoreSlim', [0, 0, 0], () => slimBarrel(m, 'Long'));
  });

  // 4. Shared shifting muzzle mount: moves back by SHORT_SHIFT on `harrowShort`, forward by LONG_SHIFT on `harrowLong`.
  m.part('muzzleMount', [0, BORE, TIP_AT], () => {
    m.part('muzzleLongShift', [0, 0, 0], () => {
      // 4a. Default Vietnam-era M16A1 open three-prong flash hider (`muzzleStd`, hidden by `harrowBrake` and `harrowCan`).
      m.part('muzzleStd', [0, 0, 0], () => {
        m.part('muzzleStdBig', [0, 0, 0], () => {
          m.use(COMP_NITRIDE);
          m.at([0, 0, -0.008], null, () => m.front(ngon(0, 0, 0.0118, 6, Math.PI / 6), 0.016, { bevel: 0.001 }));
          m.use(BARREL_STEEL);
          m.at([0, 0, -0.018], null, () => m.cyl(0.0108, 0.010, 18));
          m.use(F.black);
          m.at([0, 0, -0.022], null, () => m.cyl(0.0072, 0.004, 14, 0));

          m.use(BARREL_STEEL);
          for (let i = 0; i < 3; i++) {
            const ang = -Math.PI / 2 + (i * Math.PI * 2) / 3;
            m.at([0, 0, 0], [0, 0, ang], () => {
              m.at([0.0086, 0, -0.041], null, () => m.side(poly([
                [0.022, -0.0036], [-0.021, -0.0024], [-0.021, 0.0024], [0.022, 0.0036],
              ], 0.0007), 0.0042, { bevel: 0.0006 }));
            });
          }
        });
        m.part('muzzleStdSlim', [0, 0, 0], () => slimProngs(m));
        m.part('muzzleStdLug', [0, 0, 0], () => triLug(m));
      });

      // 4b. Spine v2 boxy twin-chamber ported muzzle brake (`brake`, `harrowBrake`).
      m.part('brake', [0, 0, 0], () => {
        m.part('brakeBig', [0, 0, 0], () => {
          m.use(COMP_NITRIDE);
          m.at([0, 0, -0.007], null, () => m.cyl(0.0116, 0.014, 18));
          const bodyProf = poly([
            [-0.0124, -0.0088], [-0.0088, -0.0122], [0.0088, -0.0122], [0.0124, -0.0088],
            [0.0124, 0.0088], [0.0088, 0.0122], [-0.0088, 0.0122], [-0.0124, 0.0088],
          ], 0.0012);
          m.use(NITRIDE);
          m.at([0, 0, -0.044], null, () => m.front(bodyProf, 0.064, { bevel: 0.0016 }));
          m.use(F.black);
          for (const z of [-0.030, -0.056]) {
            m.at([0, 0, z], null, () => m.box(0.0258, 0.0142, 0.017, 0.0008));
            m.at([0, 0.0124, z], [Math.PI / 2, 0, 0], () => m.cyl(0.0034, 0.0016, 12, 0));
          }
          m.use(COMP_NITRIDE);
          m.at([0, 0, -0.043], null, () => m.box(0.0238, 0.018, 0.006, 0.0008));
          m.use(F.black);
          m.at([0, 0, -BRAKE_LEN + 0.0006], null, () => m.cyl(0.0072, 0.003, 16, 0));
        });
        m.part('brakeSlim', [0, 0, 0], () => slimBrake(m));
      });

      // 4c. Heavy octagonal-collar suppressor (`can`, `harrowCan`), on whichever barrel is fitted (the mount moves with it).
      m.part('can', [0, 0, 0], () => {
        m.part('canRegular', [0, 0, 0], () => {
          m.part('canBig', [0, 0, 0], () => {
            m.use(NITRIDE);
            m.at([0, 0, -0.012], null, () => m.front(ngon(0, 0, 0.0188, 8, Math.PI / 8), 0.024, { bevel: 0.0014 }));
            m.use(COMP_NITRIDE);
            m.at([0, 0, -0.027], null, () => m.cyl(0.0156, 0.008, 24));
            m.use(BARREL_STEEL);
            m.at([0, 0, -0.109], null, () => m.cyl(0.0166, 0.160, 26));
            m.use(COMP_NITRIDE);
            for (const z of [-0.072, -0.122, -0.168]) {
              m.at([0, 0, z], null, () => m.cyl(0.0170, 0.0032, 26, 0.0006));
            }
            m.at([0, 0, -CAN_LEN + 0.004], null, () => m.pipe(0.0164, 0.0078, 0.008, 26));
            m.use(F.black);
            m.at([0, 0, -CAN_LEN + 0.003], null, () => m.cyl(0.0078, 0.006, 18, 0));
          });
          m.part('canSlim', [0, 0, 0], () => slimCan(m));
        });
      });
    });
  });
}

/** Flared competition magwell funnel (`harrowMagwell`). */
function magwellMod(m: Mesher): void {
  m.part('magwell', [0, -0.042, MAG_Z], () => {
    magwell9(m);
    m.part('magwellStd', [0, 0, 0], () => {
    m.use(COMP_NITRIDE);
    m.at([0, 0, 0], [-0.06, 0, 0], () => {
      m.side(poly([
        [0.052, 0.008], [0.058, -0.014, 0.003], [-0.058, -0.014, 0.003], [-0.052, 0.008],
      ], 0.0018), 0.052, { bevel: 0.002 });
      m.use(F.black);
      m.at([0, -0.012, 0], null, () => m.box(0.036, 0.004, 0.088, 0.0005));
      m.mirror(() => {
        hexX(m, 0.0268, 0.001, 0.028, 1, 0.0024, STEEL_BRIGHT);
        hexX(m, 0.0268, 0.001, -0.028, 1, 0.0024, STEEL_BRIGHT);
      });
    });
    });
  });
}

/** Straight 24-round battle rifle box mag (`magStd`) and curved 40-round extended mag (`magExt`), both animated inside `mag`. */
function magazine(m: Mesher): void {
  m.part('mag', [0, -0.012, MAG_Z], () => {
    // 24-round straight steel box magazine (`magStd`, hidden by `harrowMag`).
    m.part('magStd', [0, 0, 0], () => {
      m.part('magStd762', [0, 0, 0], () => {
      m.use(COMP_NITRIDE);
      m.side(poly([
        [0.036, 0.034], [0.036, -0.118], [-0.036, -0.124], [-0.036, 0.034],
      ], 0.002), 0.0275, { bevel: 0.0016 });
      // Twin vertical stamped reinforcement ribs along both flanks (`spine-v2-hero.png`).
      m.use(NITRIDE);
      m.mirror(() => {
        for (const z of [-0.014, 0.014]) {
          m.at([0.0144, -0.048, z], null, () => m.box(0.0024, 0.132, 0.011, 0.0008));
        }
      });
      // Flanged steel floorplate.
      m.use(NITRIDE);
      m.at([0, -0.123, 0], [-0.08, 0, 0], () => m.box(0.031, 0.007, 0.078, 0.0012));
      });
      conversionMagazines(m, false);
    });

    // 40-round extended curved steel box magazine (`magExt`, `harrowMag`): ~55% longer with a smooth gentle forward curve.
    m.part('magExt', [0, 0, 0], () => {
      m.part('magExt762', [0, 0, 0], () => {
      const backWall = curve([[0.036, 0.034], [0.036, -0.060], [0.028, -0.140], [0.008, -0.214]], 6);
      const frontWall = curve([[-0.064, -0.222], [-0.044, -0.142], [-0.036, -0.060], [-0.036, 0.034]], 6);
      m.use(COMP_NITRIDE);
      m.side([...backWall, ...frontWall], 0.0275, { bevel: 0.0016, smooth: 30 });

      m.use(NITRIDE);
      m.mirror(() => {
        for (const dz of [-0.014, 0.014]) {
          m.tube([
            [0.0142, 0.020, dz],
            [0.0142, -0.062, dz],
            [0.0142, -0.138, dz - 0.008],
            [0.0142, -0.208, dz - 0.028],
          ], 0.0026, { seg: 8 });
        }
        m.use(F.brass);
        for (let i = 0; i < 4; i++) {
          const t = i / 3;
          m.at([0.0142, -0.065 - t * 0.120, 0.026 - t * t * 0.022], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.001, 8, 0));
        }
        m.use(NITRIDE);
      });
      m.use(NITRIDE);
      m.at([0, -0.220, -0.028], [-0.26, 0, 0], () => m.box(0.0315, 0.0085, 0.079, 0.0014));
      });
      conversionMagazines(m, true);
    });

    // Feed lips, visible top brass 7.62 cartridge, and animated follower inside the mag mouth.
    m.part('lips762', [0, 0, 0], () => {
      m.use(F.black);
      m.at([0, 0.034, 0], null, () => m.box(0.023, 0.004, 0.066, 0.0004));
    });
    m.part('magRound', [0, 0, 0], () => {
      m.part('round762', [0, 0, 0], () => {
        m.use(F.brass);
        m.at([0, 0.032, 0.002], null, () => m.cyl(0.0048, 0.048, 12));
        m.use(F.copper);
        m.at([0, 0.032, -0.029], null, () => m.lathe([[0.0038, 0.001, 0], [0.0032, -0.006], [0.0012, -0.015], [0, -0.0165, 0]], 12, { chamfer: 0 }));
      });
      magRounds9(m);
      magRounds556(m);
    });
    m.part('follower', [0, 0.025, 0], () => m.part('follower762', [0, 0, 0], () => {
      m.use(F.polymerGrey);
      m.box(0.020, 0.004, 0.060, 0.0008);
    }));
  });
}

/** Cycling bolt carrier inside the real ejection port, curved left charging handle, tuned bolt hardware, and trigger. */
function action(m: Mesher): void {
  // Contoured bolt carrier seated inside the real right-side ejection port (`boltStd` vs gleaming fluted chrome `boltTuned`).
  m.part('bolt', [0.0162, 0.0515, (PORT_FRONT + PORT_REAR) * 0.5], () => {
    m.part('boltStd', [0, 0, 0], () => {
      // Faceted machined steel carrier visible cleanly inside the recessed port cavity.
      m.use(COMP_NITRIDE);
      m.front(poly([
        [-0.0048, -0.0074], [0.0042, -0.0074], [0.0054, -0.0046],
        [0.0054, 0.0046], [0.0042, 0.0074], [-0.0048, 0.0074],
      ], 0.0008), 0.074, { bevel: 0.0008 });
      // Contrasting bright machined extractor slot & longitudinal carrier rib so the bolt reads clearly inside the port!
      m.use(STEEL_BRIGHT);
      m.at([0.0052, 0.0018, -0.014], null, () => m.box(0.0012, 0.0036, 0.032, 0.0003));
      m.at([0.0050, -0.0012, 0.014], null, () => serrations(m, 5, 0.0054, 0.0008, 0.0095, 0.0013, F.black));
    });

    // Tuned bolt (`harrowBolt`): gleaming fluted stainless/chrome match carrier catching the light in the port.
    m.part('boltTuned', [0, 0, 0], () => {
      m.use(CHROME_BOLT);
      m.front(poly([
        [-0.0048, -0.0076], [0.0044, -0.0076], [0.0058, -0.0048],
        [0.0058, 0.0048], [0.0044, 0.0076], [-0.0048, 0.0076],
      ], 0.0008), 0.076, { bevel: 0.0009 });
      // Two thin flutes only: wider dark strips covered the face and read as a black grille in the port.
      m.use(F.steelDark);
      for (const y of [-0.0036, 0.0036]) {
        m.at([0.0057, y, 0.004], null, () => m.box(0.0008, 0.0008, 0.044, 0.0002));
      }
      m.use(STEEL_BRIGHT);
      m.at([0.0055, 0.002, -0.026], null, () => m.box(0.0018, 0.005, 0.010, 0.0004));
    });
  });

  // Extra tuned-bolt receiver hardware (`boltHardware`, `harrowBolt`): machined stainless brass deflector & match pins.
  m.part('boltHardware', [0, 0, 0], () => {
    m.use(CHROME_BOLT);
    m.at([0.0235, 0.0515, PORT_REAR + 0.007], null, () => m.side(poly([
      [0.0075, -0.0082], [0.0075, 0.0082], [-0.0055, 0.0062], [-0.0055, -0.0062],
    ], 0.0012), 0.0065, { bevel: 0.0012 }));
    m.part('boltPins', [0, 0, 0], () => m.mirror(() => {
      hexX(m, 0.0210, 0.014, -0.136, 1, 0.0036, CHROME_BOLT);
      hexX(m, 0.0205, 0.006, 0.112, 1, 0.0036, CHROME_BOLT);
    }));
  });

  // Forward left-side charging handle on `chargeTrack` -> `charge` (slides back) -> `chargePivot` (flicks UP into notch).
  m.part('chargeTrack', [0, TUBE_Y, CHARGE_REST_Z], () => {
    m.part('charge', [0, 0, 0], () => {
      m.part('chargePivot', [0, 0, 0], () => {
        // Default G3-style sculpted curved folding left charging handle (`chargeStd`, `spine-v2-rear.png`, hidden by `harrowBolt`).
        m.part('chargeStd', [0, 0, 0], () => {
          // Internal shuttle lug riding inside the cocking tube slot + hinge pivot knuckle.
          m.use(COMP_NITRIDE);
          m.at([-0.0108, 0, 0], null, () => m.box(0.0062, 0.0046, 0.016, 0.0006));
          m.use(STEEL_BRIGHT);
          m.at([-0.0135, 0, 0.002], [Math.PI / 2, 0, 0], () => m.cyl(0.0022, 0.0082, 10, 0.0003));
          // Swept curved paddle arm in nitride steel (top-view contour matching `spine-v2-blueprint.png` & `spine-v2-rear.png`).
          m.use(NITRIDE);
          m.at([-0.012, 0.0008, 0.002], null, () => m.top(poly([
            [0.0, -0.0042], [-0.006, -0.0042], [-0.014, 0.0005, 0.003],
            [-0.020, 0.0065, 0.002], [-0.016, 0.0095, 0.002], [-0.007, 0.0045, 0.002], [0.0, 0.0042],
          ], 0.001), 0.0064, { bevel: 0.0010 }));
          // Grooved finger-grip tip pad at the outer end of the handle.
          m.use(COMP_NITRIDE);
          m.at([-0.029, 0.0008, 0.009], [0, 0.55, 0], () => m.box(0.0072, 0.0076, 0.0056, 0.0010));
        });

        // Tuned bolt oversized knurled stainless match charging handle (`chargeTuned`, `harrowBolt`).
        m.part('chargeTuned', [0, 0, 0], () => {
          m.use(STEEL_BRIGHT);
          m.at([-0.0108, 0, 0], null, () => m.box(0.0065, 0.0054, 0.016, 0.0007));
          m.use(CHROME_BOLT);
          m.at([-0.021, 0.001, 0.002], [0, 0.22, 0], () => m.box(0.020, 0.0078, 0.011, 0.0014));
          m.at([-0.032, 0.001, 0.004], [0, Math.PI / 2, 0], () => knurl(m, 0.0072, 0.012, CHROME_BOLT, 18, 0.0006));
          m.use(COMP_NITRIDE);
          m.at([-0.0382, 0.001, 0.004], [0, Math.PI / 2, 0], () => m.cyl(0.0066, 0.0015, 16, 0.0004));
        });
      });
    });
  });

  // Sculpted curved stamped trigger.
  m.part('trigger', [0, -0.007, -0.002], () => {
    m.use(COMP_NITRIDE);
    m.side(poly([
      [-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002],
      [0.0038, -0.0225, 0.0015], [0.0005, -0.0235, 0.001], [-0.0035, -0.0095, 0.003],
    ], 0.001), 0.0068, { bevel: 0.0007 });
  });
}

function buildHarrow(kit: Kit): { model: Model; mods: ViewDef['mods'] } {
  const m = kit.mesher();
  m.bevel = 0.0014;
  m.part('recvStd', [0, 0, 0], () => receiver(m));
  receiver9(m);
  receiver556(m);
  carryHandle(m);
  furniture(m);
  barrels(m);
  magwellMod(m);
  magazine(m);
  action(m);

  // Optics mounted cleanly on top of the slimmed Spine v2 carry handle channel.
  const dot = redDot(m, OPTIC_AT);
  const holo = holoSight(m, OPTIC_AT);
  const scope = acog(m, OPTIC_AT);
  shells(m, 'isight', f => integratedSight(m, f));
  flatTop(m);

  // Side-mounted weapon light (left) and laser aiming module (right), clamping cleanly onto every handguard.
  weaponLight(m, [-0.0365, 0.038, -0.335], -Math.PI / 2);
  weaponLam(m, [0.0365, 0.038, -0.335], Math.PI / 2);

  // Multi-pass AO so mutually exclusive barrels, muzzles, stocks, mags, bolts, and optics never cast dark shadows onto each other.
  const handle = ['handleFeetSteel', 'handleArchSteel', 'handleRailSteel', 'rearSightSteel'];
  const frame = ['recvStd', 'cap762', 'gripPanelWalnut', 'stockPanelWalnut', 'stockStdMetalBright', 'boltStd', 'chargeStd', 'trigger', ...handle];
  const others = frame.filter(p => p !== 'recvStd' && p !== 'cap762');
  const std = ['stdOwn762', 'stdGuardWalnut', 'collarStdBig', 'stdBoreBig'];
  const mag = ['magStd762'];
  const bare = [...frame, ...mag];
  bakeModAo(m.tree, [
    {
      on: [...bare, ...std, 'muzzleStdBig', 'follower762'],
      shade: [
        ['', 'recvStd', 'cap762', 'gripPanelWalnut'], ['stockStdMetalBright', 'stockPanelWalnut'], std, ['muzzleStdBig'], [...mag, 'follower762'], ...handle.map(p => [p]),
        ['boltStd'], ['chargeStd'], ['trigger'],
        ['brakeBig'], ['canBig'], ['magExt762'], ['magwellStd'], ['stockFoldMetalBright'], ['isightSteel'],
        ['boltTuned', 'boltHardware'], ['chargeTuned'],
        ['reddot'], ['holo'], ['acog', 'acogFront'], ['light'], ['lam'],
      ],
    },
    { on: bare, shade: [['shortOwn762', 'shortGuardWalnut', 'collarShortBig', 'shortBoreBig', 'shortJournal'], ['sd762', 'barrelSd', 'collarSdBig'], ['longOwn762', 'longGuardWalnut', 'collarLongBig', 'longBoreBig']] },
    // The Flat Top, shaded with the handle off.
    { on: ['recvStd', 'cap762', 'stockStdMetalBright', ...std], shade: [['flatTopSteel', 'flatRearSightBright']] },
    // The stocks that bring their own end cap.
    { on: ['recvStd', 'gripPanelWalnut'], shade: [['stockPoly'], ['stockSkeleton']] },
    // The conversions, each with its own magazines, barrels and handguards.
    { on: others, shade: [['recv9', 'cap9', 'magStd9', 'stdOwn9', 'stdGuard9Walnut', 'collarStdSlim', 'stdBoreSlim', 'muzzleStdLug'], ['recv9', 'magExt9'], ['recv556', 'cap556', 'magStd556'], ['recv556', 'magExt556']] },
    { on: [...others, 'recv9', 'magStd9'], shade: [['shortOwn9', 'shortGuard9Walnut', 'collarShortSlim', 'shortBoreSlim'], ['longOwn9', 'longGuard9Walnut', 'collarLongSlim', 'longBoreSlim'], ['sd9', 'collarSdSlim'], ['magwell9']] },
    { on: ['stdBoreSlim'], shade: [['muzzleStdSlim'], ['brakeSlim'], ['canSlim']] },
    // The vented forends, each on its barrel.
    ...(['Std', 'Short', 'Long'] as const).map(b => ({
      on: others, shade: [['recv556', `forend${b}762`, `forend${b}762Dark`], ['recv9', `forend${b}9`, `forend${b}9Dark`]],
    })),
  ]);

  // Identical geometry in another finish: reuse the first one's bake rather than overlap the two in the AO grid.
  const twins: [string, readonly string[]][] = [
    ...PANELS.map((panel): [string, readonly string[]] => [panel + 'Walnut', [panel + 'Green', panel + 'Black']]),
    ...SHELLED.map((part): [string, readonly string[]] => [part + 'Steel', [part + 'Dark', part + 'Poly']]),
    ...['Std', 'Short', 'Long'].flatMap(b => ['762', '9'].map((n): [string, readonly string[]] => [`forend${b}${n}Dark`, [`forend${b}${n}Green`]])),
    ...['flatRearSight', 'stockStdMetal', 'stockFoldMetal'].map((p): [string, readonly string[]] => [p + 'Bright', [p + 'Dark']]),
  ];
  // The vented forend's flanks are big flat panels with their corners in the openings, so what the bake finds there smears across
  // them: most of it is taken back out.
  const lighten = (node: typeof m.tree): void => {
    if (/^forend(Std|Short|Long)(762|9)Dark$/.test(node.name)) {
      const a = node.layers.get('hard')!.a;
      for (let i = 3; i < a.length; i += 4) a[i] = 255 - Math.round((255 - a[i]!) * 0.35);
    }
    node.children.forEach(lighten);
  };
  lighten(m.tree);
  function copyAo(node: typeof m.tree): void {
    for (const [first, others] of twins) {
      const from = node.children.find(c => c.name === first)?.layers.get('hard');
      if (!from) continue;
      for (const other of others) {
        const layer = node.children.find(c => c.name === other)!.layers.get('hard')!;
        for (let i = 3; i < from.a.length; i += 4) layer.a[i] = from.a[i]!;
      }
    }
    node.children.forEach(copyAo);
  }
  copyAo(m.tree);

  const model = new Model(m, kit.mats, {
    ao: false,
    glows: { sight: [0x7dff5a, 6], isightGlint: [0xff5a1e, 2.2], torch: TORCH, laser: LASER_GLOW, ...OPTIC_GLOWS },
  });
  acogShade(model);
  isightLens(model);
  lamSocket(model);

  // Muzzle sockets (base, short, long, plus parented brake & can sockets that shift automatically with short/long barrels).
  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  model.socket('muzzleShort', [0, BORE, MUZZLE_SHORT - 0.004]);
  model.socket('muzzleLong', [0, BORE, MUZZLE_LONG - 0.004]);
  model.socket('muzzleBrake', [0, 0, -BRAKE_LEN - 0.004], [0, 0, 0], 'brake');
  model.socket('muzzleCan', [0, 0, -CAN_LEN - 0.004], [0, 0, 0], 'can');
  model.socket('muzzleSd', [0, BORE, SD_END - 0.004]);
  model.socket('eject', [0.024, 0.052, (PORT_FRONT + PORT_REAR) * 0.5]);

  // Hand sockets: right firing grip, left handguard support (shared flush height across all 4 handguards), mag swap, and HK slap sockets.
  model.hand('gripR', GRIP_CONTACT, [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [0, 0.012, -0.275]);
  model.hand('magHold', [-0.020, -0.072, -0.004], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  model.grasp('chargeHold', [-0.029, 0.002, 0.006], [0.85, -0.32, -0.38], [0.32, 0.24, -0.91], 'chargePivot');
  // Wrist frames on the moving track. Local -X is the pinky edge of the left glove.
  model.socket('chargeSlapReady', [-0.069, 0.155, CHARGE_TRAVEL + 0.101], [0.16, -0.80, 1.8], 'chargeTrack');
  model.socket('chargeSlapHit', [-0.069, 0.058, CHARGE_TRAVEL + 0.065], [0.16, -0.40, 1.8], 'chargeTrack');
  model.socket('chargeSlapThrough', [-0.069, -0.039, CHARGE_TRAVEL + 0.029], [0.16, 0, 1.8], 'chargeTrack');

  const green = furnitureLook('Green');
  for (const b of ['Std', 'Short', 'Long']) for (const size of ['762', '9']) {
    green.also.push(`forend${b}${size}Green`);
    green.hides.push(`forend${b}${size}Dark`);
  }
  return {
    model,
    mods: {
      // Optics FIRST so any fitted optic overrides the barrel iron-sight overrides below.
      // Each takes the Flat Top's flip-up irons off (they stand inside parts only that mod shows).
      reddot: { ...dot, hides: FLAT_IRONS },
      harrowHolo: { ...holo, hides: FLAT_IRONS },
      harrowAcog: { ...scope, hides: FLAT_IRONS },
      // The integrated sight: it brings its own handle (the post with the hole) and stands where the rear sight stood, so the
      // plain arch, the rail and the rear sight go, and so does every barrel's front sight post and hood (they stood in its line
      // of sight; their clamp block stays). Aimed, its eyepiece frames the camera's 3x picture as the ACOG's does; the reticle
      // disc sits on its plane inside the eyepiece.
      harrowIsight: {
        part: 'isight',
        hides: ['handleArch', 'handleRail', 'rearSight', 'frontSightStd', 'frontSightShort', 'frontSightSd', 'frontSightLong'],
        rear: null,
        sight: [0, IS_Y, IS_RETICLE_Z], relief: IS_RELIEF + IS_EYE_END - IS_RETICLE_Z,
        eye: { socket: 'isightEye', radius: IS_EYE_R },
      },
      // The Flat Top: no handle and no tall front post, whatever is fitted. An optic comes down onto the rail with its aim
      // (`movedSight`); bare, its own flip-up irons stand up. After the optics so theirs wins, before the barrels so its low
      // sight line wins over theirs: the eye and the line are the same with every barrel, only the front leaf's place differs.
      harrowFlatTop: {
        part: 'flatTop',
        also: ['flatRear', 'frontFlatStd', 'frontFlatShort', 'frontFlatSd', 'frontFlatLong'],
        hides: ['handleFeet', 'handleArch', 'handleRail', 'rearSight', 'frontSightStd', 'frontSightShort', 'frontSightSd', 'frontSightLong'],
        alsoMoves: [
          { part: 'reddot', y: FLAT_OPTIC_DY },
          { part: 'holo', y: FLAT_OPTIC_DY },
          { part: 'acog', y: FLAT_OPTIC_DY },
        ],
        sight: [0, FLAT_SIGHT_Y, FRONT_SIGHT_STD],
        rear: [0, FLAT_SIGHT_Y, REAR_SIGHT_Z],
        relief: RELIEF_STD,
      },
      // The calibre conversions: a receiver, the magazines of both lengths and the round at the lips. The parts of a magazine sit
      // inside `magStd` and `magExt`, which the extended magazine picks between, so the two never have to know of each other.
      harrow9mm: {
        part: 'recv9',
        also: ['magStd9', 'magExt9', 'round9', 'magwell9'],
        // Its handguards are slimmer, so what clamps to them comes in.
        alsoMoves: [{ part: 'light', x: 0.006 }, { part: 'lam', x: -0.006 }],
        hides: ['recvStd', 'magStd762', 'magExt762', 'round762', 'follower762', 'lips762', 'magwellStd', 'boltPins'],
      },
      harrow556: {
        part: 'recv556',
        also: ['magStd556', 'magExt556', 'round556'],
        hides: ['recvStd', 'magStd762', 'magExt762', 'round762', 'follower762', 'lips762'],
      },
      harrowForend: { part: 'forendStd', also: ['forendShort', 'forendLong'], hides: ['stdFurniture', 'shortFurniture', 'longFurniture', 'collarStd', 'collarShort', 'collarLong'] },
      harrowLight: { part: 'light' },
      harrowLam: { part: 'lam', laser: 'lam', laserRange: RIFLE_LAM_RANGE },
      // The SD barrel FIRST: it takes the whole muzzle mount away (nothing fits its front), so its own muzzle wins even over a
      // muzzle device a stale list still holds. It aims as the short barrel.
      harrowSd: {
        part: 'barrelSd',
        hides: ['barrelStd', 'muzzleMount'],
        muzzle: 'muzzleSd',
        alsoMoves: [
          { part: 'chargeTrack', z: SHORT_CHARGE_SHIFT },
          { part: 'light', x: -0.006, z: 0.032 },
          { part: 'lam', x: 0.006, z: 0.032 },
        ],
        sight: [0, SIGHT_Y, FRONT_SIGHT_SHORT],
        rear: [0, SIGHT_Y, REAR_SIGHT_Z],
        relief: RELIEF_SHORT,
      },
      // Muzzle devices BEFORE barrels so `muzzleBrake` / `muzzleCan` win when stacked with short or long barrels.
      harrowBrake: { part: 'brake', hides: 'muzzleStd', muzzle: 'muzzleBrake' },
      harrowCan: { part: 'can', hides: 'muzzleStd', muzzle: 'muzzleCan' },
      harrowShort: {
        part: 'barrelShort',
        hides: 'barrelStd',
        muzzle: 'muzzleShort',
        moves: { part: 'muzzleMount', z: SHORT_SHIFT },
        alsoMoves: [
          { part: 'chargeTrack', z: SHORT_CHARGE_SHIFT },
          { part: 'light', x: -0.006, z: 0.032 },
          { part: 'lam', x: 0.006, z: 0.032 },
        ],
        sight: [0, SIGHT_Y, FRONT_SIGHT_SHORT],
        rear: [0, SIGHT_Y, REAR_SIGHT_Z],
        relief: RELIEF_SHORT,
      },
      harrowLong: {
        part: 'barrelLong',
        hides: 'barrelStd',
        muzzle: 'muzzleLong',
        moves: { part: 'muzzleLongShift', z: LONG_SHIFT },
        alsoMoves: [
          { part: 'chargeTrack', z: LONG_CHARGE_SHIFT },
          { part: 'light', z: -0.14 },
          { part: 'lam', z: -0.14 },
        ],
        sight: [0, SIGHT_Y, FRONT_SIGHT_LONG],
        rear: [0, SIGHT_Y, REAR_SIGHT_Z],
        relief: RELIEF_LONG,
      },
      harrowMag: { part: 'magExt', hides: 'magStd' },
      harrowMagwell: { part: 'magwell' },
      harrowStock: { part: 'stockFold', hides: 'stockStd' },
      // The green furniture turns the vented forend green with it; it is black otherwise.
      harrowGreen: green,
      harrowBlack: furnitureLook('Black'),
      harrowPoly: { part: 'stockPoly', hides: 'stockStd' },
      harrowSkeleton: { part: 'stockSkeleton', hides: 'stockStd' },
      harrowBolt: { part: 'boltTuned', also: ['chargeTuned', 'boltHardware'], hides: ['boltStd', 'chargeStd'] },
    },
  };
}

/** Which of a part's finishes and sizes goes with the calibre and the stock fitted. By the end of the part's name, or its whole name. */
const DRESS: readonly [names: readonly string[], on: (m: ReadonlySet<ModId> | null | undefined) => boolean][] = (() => {
  const nine = (m: ReadonlySet<ModId> | null | undefined): boolean => m?.has('harrow9mm') === true;
  const five = (m: ReadonlySet<ModId> | null | undefined): boolean => m?.has('harrow556') === true;
  const sights = ['frontSightStd', 'frontSightShort', 'frontSightSd', 'frontSightLong', 'flatFrontStd', 'flatFrontShort', 'flatFrontSd', 'flatFrontLong', 'flatRearSight', 'stockStdMetal', 'stockFoldMetal'];
  const metal = ['collarStd', 'collarShort', 'collarSd', 'collarLong', 'stdBore', 'shortBore', 'longBore', 'brake', 'can'];
  const guards = ['stdOwn', 'shortOwn', 'longOwn', 'sd', 'forendStd', 'forendShort', 'forendLong'];
  return [
    [SHELLED.map(p => p + 'Steel'), m => !nine(m) && !five(m)],
    [SHELLED.map(p => p + 'Dark'), nine],
    [SHELLED.map(p => p + 'Poly'), five],
    [sights.map(p => p + 'Bright'), m => !nine(m) && !five(m)],
    [sights.map(p => p + 'Dark'), m => nine(m) || five(m)],
    [[...metal.map(p => p + 'Big'), 'muzzleStdBig', 'shortJournal'], m => !nine(m) && !five(m)],
    [metal.map(p => p + 'Slim'), m => nine(m) || five(m)],
    [['muzzleStdSlim'], five],
    [['muzzleStdLug'], nine],
    [guards.map(p => p + '762'), m => !nine(m)],
    [guards.map(p => p + '9'), nine],
    // The polymer and skeleton stocks bring the receiver's end cap with them.
    [['cap762', 'cap9', 'cap556'], m => !m?.has('harrowPoly') && !m?.has('harrowSkeleton')],
  ];
})();
const dressParts = new WeakMap<THREE.Object3D, THREE.Object3D[][]>();

/** What no single mod can say: see `DRESS`. The parts are found once a model, so a frame costs a few dozen writes. */
function dressHarrow(root: THREE.Object3D, mods: ReadonlySet<ModId> | null | undefined): void {
  let parts = dressParts.get(root);
  if (!parts) {
    parts = DRESS.map(([names]) => names.map(n => root.getObjectByName(n)!));
    dressParts.set(root, parts);
  }
  for (let i = 0; i < DRESS.length; i++) {
    const on = DRESS[i]![1](mods);
    for (const p of parts[i]!) p.visible = on;
  }
}

/** Folds a cocking handle forward along the tube about its hinge, `k` 0 (out) to 1 (flat): it lies in the vented forend's opening. */
function foldHandle(p: THREE.Object3D, k: number): void {
  const a = -1.9 * k;
  const hx = -0.0135, hz = 0.002;
  p.rotation.y += a;
  p.position.x += hx - (hx * Math.cos(a) + hz * Math.sin(a)) + 0.0032 * k;
  p.position.z += hz - (-hx * Math.sin(a) + hz * Math.cos(a));
}

function clip(a: Anim): void {
  const P = a.parts;
  // Cycling bolt carrier on firing (the forward G3 charging handle is non-reciprocating on real roller-delayed guns,
  // while the bolt carrier cycles crisply inside the right ejection port).
  const cycle = a.mods?.has('harrowBolt') ? 0.072 : 0.085;
  const c = a.sinceFire < cycle ? a.sinceFire / cycle : 1;
  const run = Math.sin(c * Math.PI) * BOLT_TRAVEL;
  P.bolt!.position.z += run;
  pullTrigger(a, 0.08, 0.3);
  P.magRound!.visible = a.mag > 0;
  P.follower!.position.y -= fill(a) * 0.1;
  const loaded = fill(a);

  // Under any carry-handle optic the front tritium dot goes dark so the reticle picture stays completely clean.
  const hasOptic = Boolean(a.mods?.has('reddot') || a.mods?.has('harrowHolo') || a.mods?.has('harrowAcog') || a.mods?.has('harrowIsight'));
  a.glow('sight', hasOptic ? 0 : 1);
  // The integrated sight's glint window sits inside the eyepiece's circle seen from the eye; glows are not masked there
  // (VmUniforms.uScope), so it goes dark as the sight comes up and never shows through the 3x picture.
  a.glow('isightGlint', a.aim > 0.6 ? 0 : 1);

  // Unsuppressed short barrel (`harrowShort` without `harrowCan`; the SD barrel is suppressed and never jolts): extra concussive blast jolt straight back & up (no roll/yaw).
  // The 5.56 jolts half as hard and the 9 mm not at all.
  if (a.mods?.has('harrowShort') && !a.mods?.has('harrowCan') && !a.mods?.has('harrow9mm') && a.sinceFire < 0.095) {
    const k = (1 - outQuart(a.sinceFire / 0.095)) * (a.mods.has('harrow556') ? 0.5 : 1);
    a.gunP.z += k * 0.022;
    a.gunP.y += k * 0.005;
    a.gunR.x += k * 0.028;
  }

  // Draw: crisp lift from low ready, ZERO roll or twist.
  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.065;
    a.gunP.z += k * 0.02;
    a.gunR.x -= k * 0.48;
  }

  const p = a.reload;
  // On the vented forend the handle folds flat into its opening, and swings out for the hand only when the reload uses it.
  if (a.mods?.has('harrowForend')) {
    const used = p >= 0 && (a.reloadFromEmpty || a.mag <= 0);
    const out = used ? hold(p, 0.004, 0.05, 0.875, 0.95) : 0;
    foldHandle(P.chargeStd!, 1 - out);
    foldHandle(P.chargeTuned!, 1 - out);
  }
  // The clear 5.56 magazine: what is left in it, and a full one once the hand is back with the new one.
  showClearRounds(P, loaded, p > 0.4);
  if (p < 0) return;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
  const h = a.left;
  h.fingerRate = 42;

  // Let the weight dip first. Rotate around the firing palm, keeping the wrist low
  // as the front comes up, sags during the swap and settles back past level.
  const out = fromEmpty ? 0.25 : 0.08;
  const seat = fromEmpty ? 0.64 : 0.60;
  const gather = hold(p, 0, 0.052, 0.052, 0.135);
  const pitch = hold(p, 0.04, fromEmpty ? 0.265 : 0.244, fromEmpty ? 0.696 : 0.635, 0.932);
  const heavy = hold(p, out + 0.05, seat - 0.085, seat - 0.085, seat + 0.055);
  const tug = impact(p, out, 0.21);
  const punch = impact(p, seat, 0.195);
  a.gunR.x += 0.615 * pitch - 0.036 * gather - 0.085 * heavy - 0.042 * tug
    + 0.048 * impact(p, seat + 0.009, 0.21) - 0.042 * hold(p, 0.851, 0.925, 0.925, 1);

  // Let the roll trail the lift slightly and unwind before the front settles.
  a.gunR.z -= RELOAD_ROLL * hold(p, 0.065, fromEmpty ? 0.31 : 0.28, fromEmpty ? 0.72 : 0.64, 0.905);

  a.gunP.y += -0.006 * gather - 0.007 * tug + 0.009 * punch;
  a.gunP.z -= 0.014 * hold(p, 0.72, 0.892, 0.892, 1);

  if (fromEmpty) {
    const back = inOut(seg(p, 0.055, 0.145)) * (1 - inQuad(seg(p, 0.81, 0.852)));
    const up = inOut(seg(p, 0.13, 0.18)) * (1 - inQuad(seg(p, 0.795, 0.825)));
    P.charge!.position.z += back * CHARGE_TRAVEL;
    P.chargePivot!.rotation.z -= up * 0.72;
    P.bolt!.position.z += back * BOLT_TRAVEL;

    const pull = impact(p, 0.132, 0.174);
    const slap = impact(p, 0.812, 0.188);
    a.gunR.x -= 0.045 * pull + 0.087 * slap;
    a.gunP.z += 0.019 * pull - 0.015 * slap;
    a.gunP.y -= 0.017 * slap;

    h.to('chargeHold', inOut(seg(p, 0, 0.055)));
    h.shape(HANDS.pinch, hold(p, 0.01, 0.055, 0.17, 0.21));
    rifleSwap(a, 0.18, out, 0.397, 0.428, seat, 0.123);

    // One stroke through the three equally spaced frames. Contact is the fastest
    // point, with the same velocity either side. Round the turn into the regrip.
    const stroke = inOut(seg(p, 0.742, 0.87));
    h.to('chargeSlapReady', inOut(seg(p, 0.65, 0.749)));
    h.to('chargeSlapHit', seg(stroke, 0, 0.5));
    h.to('chargeSlapThrough', seg(stroke, 0.5, 1));
    h.to('gripL', inOut(seg(p, 0.852, 0.977)));
    h.shape(HANDS.knifeHand, hold(p, 0.65, 0.718, 0.852, 0.944));
    h.nudge.x -= 0.137 * hold(p, 0.65, 0.73, 0.73, 0.806)
      + 0.091 * hold(p, 0.806, 0.854, 0.854, 0.963);
    h.nudge.y -= 0.097 * hold(p, 0.81, 0.89, 0.89, 0.978);
  } else {
    rifleSwap(a, 0, out, 0.285, 0.337, seat, 0.135);
    h.to('gripL', inOut(seg(p, 0.666, 0.925)));
    h.shape(HANDS.open, hold(p, 0.66, 0.73, 0.75, 0.87));
    const reach = hold(p, 0.666, 0.756, 0.756, 0.925);
    h.nudge.set(-0.048 * reach, -0.044 * reach, 0);
  }

  // Offset the origin by the difference between the palm and its rotated position.
  reloadRotation.setFromVector3(a.gunR);
  rotatedGrip.copy(grip).applyEuler(reloadRotation);
  a.gunP.add(grip).sub(rotatedGrip);
}

export function harrowDef(kit: Kit): ViewDef {
  const { model, mods } = buildHarrow(kit);
  return {
    id: 'harrow',
    model,
    pos: [0.14, -0.148, -0.43],
    rot: [0.02, 0.075, 0],
    // Iron-sight ADS: hooded circular front sight post tip through the rear peep aperture at the back of the carry handle.
    sight: [0, SIGHT_Y, FRONT_SIGHT_STD],
    rear: [0, SIGHT_Y, REAR_SIGHT_Z],
    relief: RELIEF_STD,
    // Straight back into the shoulder with a crisp pitch, zero yaw and zero roll.
    recoil: { back: 0.044, lift: 0.004, pitch: 0.018, yaw: 0, roll: 0, omega: 40, zeta: 0.56 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.016,
    mods,
    dress: dressHarrow,
    animate: clip,
  };
}
