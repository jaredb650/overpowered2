/**
 * The Mattock: a giga pump shotgun (KS-23 inspired; docs/proposals/mattock.md). Built bulkier than the pump in every
 * direction: a fat 23 mm barrel with cooling flutes at the breech and a plain chamfered crown, a magazine tube nearly as
 * thick under it tied by a barrel band with a sling loop, a tall slab receiver with milled windows and a real ejection port
 * the bolt shows through, a deep grooved forend on twin action bars, a raked pistol grip, and the KS-23's own stock: one steel
 * rod running straight back to a big crescent rubber pad.
 *
 * Its mods are parts: the walnut stock (a wooden stock with its own wrist) in the rod stock's and pistol grip's place, the
 * ribbed and slick forends, the greased pump's chrome bars, the slab muzzle brake, the flat duckbill choke or the slim Pound of Flesh choke, the sawn-off and choked long barrels, the
 * extended tube, the reflex sight, light and laser. The shells are solid brass; the ones in the magazine show through the
 * receiver's windows and wear the fitted load's mark at the mouth (slug steel, rubber blue, dragon's breath red, flechette
 * white, flash yellow; buckshot plain). The shell in the hand on a reload is the same.
 *
 * Its clip never rolls or twists the gun: the forend runs straight back and forward along the tube (weapons/mattock.ts `PUMP`),
 * and a reload tips the muzzle up to show the loading port underneath.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { circle, curve, ngon, poly, rect, type V2 } from '../kit/shapes';
import { hexX, knurl, rail, rivet, screwX } from '../kit/details';
import { hold, inOut, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { MATTOCK_GREASE } from '../../mods';
import { EMPTY_RACK, PUMP, RELOAD } from '../../mattock';
import { HANDS } from '../poses';
import { drawCount, pullTrigger } from './common';
import { TORCH, weaponLight } from './light';
import { LASER_GLOW, lamSocket, weaponLam } from './laser';
import { OPTIC_GLOWS, openReflex } from './optics';

/** The barrel's axis over the tube's. */
const BORE = 0.048;
const TUBE = 0;
const BARREL_R = 0.0222;
const BORE_R = 0.0125;
const TUBE_R = 0.0185;
/**
 * Where each barrel ends (the owner, 2026-12-02: three clearly different lengths). The plain barrel runs 0.56 m out of the
 * receiver; the sawn-off is cut back to 0.48 m (the gun's first, shorter barrel); the long barrel runs 0.88 m, half as long
 * again as the plain one, with its choke a short sleeve at the tip.
 */
const MUZZLE = -0.75;
const MUZZLE_SAWN = -0.668;
const MUZZLE_LONG = -1.07;
/** The long barrel's front post sits behind its choke sleeve. */
const LONG_POST = MUZZLE_LONG + 0.085;
const BAND = -0.548;
/** Where the forend sits at rest, along the tube. */
const PUMP_Z = -0.37;

/** The side plates: brushed steel a step lighter than the parkerized slab, so the flanks read as two pieces. */
const PLATE: Finish = { color: 0x5d6168, rough: 0.4, metal: 1, wear: 0.35, kind: F.steel.kind };

/** The 23 mm hull: solid drawn brass, as the real gun's, warm and a little rough from handling. */
const BRASS: Finish = { color: 0xb8904c, rough: 0.36, metal: 1, wear: 0.08 };
/** The mark a load wears on its mouth (buckshot none: plain brass). The hull stays brass whatever is in it. */
const MARK = {
  buck: null,
  slug: { color: 0x9aa0a8, rough: 0.3, metal: 1, wear: 0.2 },
  rubber: { color: 0x1d3f78, rough: 0.5, metal: 0.05, wear: 0.4 },
  dragon: { color: 0xb0261a, rough: 0.4, metal: 0.05, wear: 0.4 },
  flechette: { color: 0xd8dde2, rough: 0.4, metal: 0.1, wear: 0.4 },
  flash: { color: 0xe8c22a, rough: 0.4, metal: 0.05, wear: 0.4 },
} as const satisfies Record<string, Finish | null>;
type Load = keyof typeof MARK;
const LOADS: readonly Load[] = ['buck', 'slug', 'rubber', 'dragon', 'flechette', 'flash'];
/** The ammo mod that puts each load in the gun, buckshot's none. */
const LOAD_MOD = { slug: 'mattockSlug', rubber: 'mattockRubber', dragon: 'mattockDragon', flechette: 'mattockFlechette', flash: 'mattockFlash' } as const;

/**
 * A 23 mm shell lying along Z, head at the origin and the mouth toward -Z: all brass, a rim and an extractor groove, a drawn
 * body, and a rolled mouth closed by a card. A load's `mark` is a band round the mouth and the card's colour.
 */
export function shell23(m: Mesher, mark: Finish | null = null): void {
  m.use(BRASS);
  m.lathe([
    [0, 0.0007, 0], [0.0142, 0.0007], [0.0142, -0.0024], [0.0122, -0.003], [0.0122, -0.0052], [0.0128, -0.0058],
    [0.0128, -0.072], [0.0118, -0.0752], [0.0096, -0.0762, 0],
  ], 20, { chamfer: 0.0004 });
  // Primer pocket and primer.
  m.use(F.copper);
  m.at([0, 0, 0.0004], null, () => m.cyl(0.0034, 0.0012, 12, 0.0002));
  // The mouth's card, and the load's band.
  m.use(mark ?? F.walnutDark);
  m.lathe([[0.0097, -0.0758, 0], [0.0097, -0.0766], [0, -0.0766, 0]], 18);
  if (mark) {
    m.use(mark);
    m.lathe([[0.01282, -0.061, 0], [0.01282, -0.0695, 0]], 20, { chamfer: 0.0002 });
  }
}

function receiver(m: Mesher): void {
  // The slab: a tall block, a long ramp down at the front onto the barrel and tube, and the loading port's mouth underneath.
  const outline = poly([
    [0.07, -0.03], [0.078, 0.032, 0.012], [0.068, 0.08, 0.01], [-0.165, 0.08, 0.006], [-0.192, 0.062, 0.004],
    [-0.192, -0.026, 0.004], [-0.15, -0.034, 0.006], [-0.03, -0.034, 0.003], [0.02, -0.03, 0.004],
  ], 0.002);
  const port = rect(-0.14, 0.03, -0.035, 0.072, 0.004);
  m.use(F.parkerized);
  // The left of it solid, the right a wall with the ejection port cut through, so the bolt shows in the cavity behind.
  m.at([-0.007, 0, 0], null, () => m.side(outline, 0.042, { bevel: 0.0022 }));
  m.at([0.0205, 0, 0], null, () => m.side(outline, 0.013, { bevel: 0.0016, holes: [port] }));
  // Dark steel side plates screwed over each flank, the left with two milled windows.
  const plate = poly([[0.058, -0.02], [0.064, 0.026, 0.01], [0.054, 0.07, 0.008], [-0.172, 0.07, 0.003], [-0.178, -0.02, 0.003]], 0.0018);
  m.use(PLATE);
  m.at([-0.0292, 0, 0], null, () => m.side(plate, 0.0026, {
    bevel: 0.0007,
    holes: [poly([[-0.02, 0.0375], [-0.085, 0.0375], [-0.088, 0.0605], [-0.024, 0.0605]], 0.004), poly([[-0.1, 0.0375], [-0.16, 0.0375], [-0.163, 0.0605], [-0.104, 0.0605]], 0.004)],
  }));
  // The right plate: the ejection port, and under its front a small window onto the magazine (the shop's side shows the load).
  m.at([0.0292, 0, 0], null, () => m.side(plate, 0.0026, { bevel: 0.0007, holes: [rect(-0.143, 0.027, -0.032, 0.075, 0.005), rect(-0.146, -0.012, -0.088, 0.013, 0.004)] }));
  // The windows show the shells in the magazine (`windowShells`).
  m.use(F.black);
  // Port's inner walls, dark, so the hole has depth.
  m.at([0.016, 0.051, -0.0875], null, () => m.box(0.0012, 0.04, 0.103, 0.0002));
  m.mirror(() => {
    for (const z of [0.042, -0.07, -0.16]) screwX(m, 0.0306, -0.008, z, 1, 0.0028);
    screwX(m, 0.0306, 0.061, 0.04, 1, 0.0024);
  });
  // A heavy cross pin through the front of the receiver and the trigger group's two pins.
  m.mirror(() => {
    m.at([0.031, 0.012, -0.182], [0, Math.PI / 2, 0], () => { m.use(F.steel); m.cyl(0.0046, 0.004, 14, 0.0006); });
    m.at([0.031, -0.02, 0.006], [0, Math.PI / 2, 0], () => { m.use(F.steel); m.cyl(0.0028, 0.003, 10, 0.0004); });
    m.at([0.031, -0.02, 0.04], [0, Math.PI / 2, 0], () => { m.use(F.steel); m.cyl(0.0028, 0.003, 10, 0.0004); });
  });
  // The loading port's lip underneath: a dark mouth the shells go up through.
  m.use(F.black);
  m.at([0, -0.0335, -0.095], null, () => m.box(0.028, 0.002, 0.09, 0.0006));
  m.use(F.steelDark);
  m.at([0, -0.0345, -0.095], null, () => m.side(rect(-0.05, -0.0025, 0.05, 0.0025, 0.002), 0.036, { bevel: 0.0008, holes: [] }));
  // Top rail for the reflex sight, behind a short hump the sight line looks over.
  m.use(F.parkerized);
  m.at([0, 0.08, -0.07], null, () => rail(m, 0.04, -0.15, 0.024, F.anodized));
  // Ammo strip on the left flank, in the rear window's frame.
  m.at([-0.0308, 0.03, -0.065], [0, -Math.PI / 2, 0], () => {
    m.use(F.black);
    m.prism(rect(-0.052, -0.0055, 0.052, 0.0055, 0.0012), 0.0008, { bevel: 0 });
    m.at([0, 0, 0.0006], null, () => m.screen('ammo', 0.098, 0.0092));
  });
  // Slide release, knurled, behind the trigger guard on the left.
  m.at([-0.0305, -0.012, -0.012], [0, Math.PI / 2, 0], () => knurl(m, 0.006, 0.005, F.steelDark, 14, 0.0005));
  // Open notch rear sight on the rail's back end (hidden when the reflex sight is fitted).
  m.part('rearSight', [0, 0.0835, 0.045], () => {
    // Two ears either side of the notch (each a convex piece, so nothing fills the notch), on a low base to the notch's floor.
    m.use(F.steelDark);
    m.at([0, 0.0035, 0], null, () => m.box(0.032, 0.007, 0.008, 0.0008));
    m.mirror(() => m.at([0.0095, 0, 0], null, () => m.front(poly([[-0.006, 0], [0.0065, 0], [0.0065, 0.009, 0.002], [-0.006, 0.012, 0.001]], 0.0006), 0.008, { bevel: 0.0007 })));
    m.use(F.anodized);
    m.at([0, -0.001, 0.004], null, () => m.box(0.03, 0.004, 0.02, 0.001));
  });
  // Trigger guard, a heavy loop.
  m.use(F.steelDark);
  const out = poly([[-0.034, -0.03], [-0.04, -0.044, 0.008], [-0.026, -0.064, 0.01], [0.032, -0.064, 0.01], [0.05, -0.034, 0.005], [0.05, -0.03]], 0.002);
  const inner = poly([[-0.029, -0.032], [-0.032, -0.043, 0.006], [-0.022, -0.0585, 0.006], [0.028, -0.0585, 0.006], [0.043, -0.034, 0.004], [0.043, -0.032]], 0.002);
  m.at([0, 0, 0.004], null, () => m.side(out, 0.016, { bevel: 0.0016, holes: [inner] }));
}

/**
 * The pistol grip: stippled polymer raked back under the receiver's heel, finger grooves, a steel cap. Its own part
 * (`pistolGrip`), hidden by the walnut stock, which has a wrist of its own; the firing hand's socket rides on it, so the walnut
 * stock's `alsoMoves` puts the hand on its wrist.
 */
function grip(m: Mesher): void {
  m.part('pistolGrip', [0, 0, 0], () => {
    const back = curve([[0.098, -0.03], [0.105, -0.07], [0.118, -0.11], [0.126, -0.148]], 5);
    const front = curve([[0.086, -0.15], [0.078, -0.12], [0.07, -0.1], [0.072, -0.088], [0.064, -0.07], [0.066, -0.058], [0.058, -0.04], [0.054, -0.03]], 6);
    m.use(F.polymerStipple);
    m.side([...back, [0.127, -0.154], [0.088, -0.156], ...front], 0.036, { bevel: 0.006, smooth: 44 });
    m.use(F.steelDark);
    m.at([0, -0.157, 0.107], [-0.18, 0, 0], () => m.box(0.034, 0.005, 0.044, 0.0014));
    m.use(F.polymer);
    m.mirror(() => m.at([0.0182, -0.09, 0.094], [-0.27, 0, 0], () => m.box(0.0016, 0.05, 0.024, 0.0005)));
  });
}

/** Where the stock's rod leaves its mount behind the grip, and where it meets the pad, in (z, y). */
const ROD_FROM: V2 = [0.128, -0.047];
const ROD_TO: V2 = [0.386, -0.058];
const ROD_R = 0.0058;

/**
 * The base stock, the KS-23's (the owner's reference, configuration 2): one straight round steel rod running back from a
 * small mount block behind the pistol grip, nearly level and only a little under the receiver's bottom line, to a big separate
 * rubber butt pad: tall (taller than the receiver), thick, rounded, curved and concave on the shoulder side.
 */
function rodStock(m: Mesher): void {
  m.part('rodStock', [0, 0, 0], () => {
    // The mount: a bevelled steel block on the grip's back, a lock screw through it and a collar the rod seats in.
    m.use(F.parkerized);
    m.side(poly([[0.094, -0.031], [0.122, -0.034, 0.005], [0.13, -0.044, 0.004], [0.13, -0.054, 0.004], [0.114, -0.064, 0.005], [0.1, -0.062, 0.004]], 0.002), 0.028, { bevel: 0.0024 });
    m.use(F.steel);
    m.mirror(() => screwX(m, 0.0142, -0.048, 0.112, 1, 0.0026));
    const len = Math.hypot(ROD_TO[0] - ROD_FROM[0], ROD_TO[1] - ROD_FROM[1]);
    const tilt = Math.atan2(ROD_FROM[1] - ROD_TO[1], ROD_TO[0] - ROD_FROM[0]);
    m.at([0, ROD_FROM[1], ROD_FROM[0]], [tilt, 0, 0], () => {
      // The collar, then the rod, chamfered at both ends: the profile walks from the pad end (+Z) to the mount (-Z).
      m.use(F.steelDark);
      m.lathe([[0, 0.012, 0], [ROD_R + 0.0026, 0.012], [ROD_R + 0.0026, -0.004], [ROD_R + 0.0012, -0.006], [0, -0.006, 0]], 18, { chamfer: 0.0007 });
      m.use(F.steel);
      m.lathe([[0, len + 0.004, 0], [ROD_R - 0.0008, len + 0.004], [ROD_R, len + 0.002], [ROD_R, 0.002], [0, 0.002, 0]], 18, { chamfer: 0.0006 });
      // Where it meets the pad: a steel flange and its nut.
      m.use(F.steelDark);
      m.at([0, 0, len - 0.004], null, () => m.lathe([[0, 0.004, 0], [0.016, 0.004], [0.017, 0.002], [0.017, -0.003], [0.0085, -0.006], [0, -0.006, 0]], 22, { chamfer: 0.0008 }));
    });
    // The pad: tall, thick, rounded, a crescent in side view: convex toward the gun, concave where the shoulder goes.
    const pad = poly([
      [0.397, 0.016, 0.012], [0.388, -0.02, 0.02], [0.385, -0.06, 0.02], [0.388, -0.1, 0.02], [0.397, -0.138, 0.012],
      [0.41, -0.152, 0.01], [0.432, -0.144, 0.014], [0.421, -0.1, 0.03], [0.418, -0.06, 0.03], [0.421, -0.02, 0.03], [0.432, 0.024, 0.014],
      [0.41, 0.032, 0.01],
    ], 0.004, 4);
    m.use(F.rubber);
    m.side(pad, 0.05, { bevel: 0.008, smooth: 50 });
    // A steel insert moulded into the pad's face, where the rod's flange bolts on, and three grip ribs across the back.
    m.use(F.steelDark);
    m.side(poly([[0.3835, -0.03, 0.004], [0.389, -0.032, 0.004], [0.389, -0.088, 0.004], [0.3835, -0.09, 0.004]], 0.002), 0.03, { bevel: 0.0012 });
    m.use(F.polymer);
    for (const y of [-0.025, -0.06, -0.095]) m.at([0, y, 0.4185], null, () => m.box(0.04, 0.003, 0.004, 0.001));
  });
}

/**
 * The walnut stock (`mattockWalnut`, the owner's reference configurations 1 and 3): a classic wooden shotgun stock with its own
 * wrist (the pistol grip comes off), a straight comb, checkering at the wrist and a ventilated rubber recoil pad.
 */
function walnutStock(m: Mesher): void {
  m.part('walnutStock', [0, 0, 0], () => {
    // The comb leaves the receiver's heel, dips to a slim wrist where the hand goes, and runs back to the heel of the butt.
    const top = curve([[0.066, 0.074], [0.095, 0.062], [0.125, 0.038], [0.16, 0.036], [0.22, 0.044], [0.29, 0.05], [0.356, 0.053]], 8);
    // Under it: a swell for the hand behind the trigger guard, the narrow wrist, then the long line down to the toe.
    const bottom = curve([[0.356, -0.136], [0.29, -0.108], [0.22, -0.082], [0.165, -0.058], [0.135, -0.054], [0.11, -0.066], [0.09, -0.064], [0.076, -0.048], [0.066, -0.032]], 9);
    m.use(F.walnut);
    m.side([...top, [0.36, 0.05], [0.36, -0.132], ...bottom], 0.042, { bevel: 0.0065, smooth: 42 });
    // Checkering where the firing hand wraps the wrist.
    m.use({ ...F.walnutDark, kind: 2 });
    m.mirror(() => m.at([0.0205, 0, 0], null, () => m.side(poly([[0.088, 0.03], [0.15, 0.022], [0.15, -0.044], [0.1, -0.05]], 0.004), 0.003, { bevel: 0.001 })));
    // The recoil pad, with its vents.
    m.use(F.rubber);
    m.side(poly([[0.358, 0.054, 0.004], [0.378, 0.054, 0.008], [0.378, -0.136, 0.008], [0.358, -0.138, 0.004]], 0.003), 0.045, { bevel: 0.004 });
    m.use(F.black);
    for (const y of [0.025, -0.01, -0.045, -0.08, -0.11]) m.at([0, y, 0.3695], null, () => m.box(0.046, 0.006, 0.012, 0.0015));
    m.use(F.steelDark);
    m.at([0, -0.1, 0.27], null, () => m.lathe([[0.0055, 0.002, 0], [0.0055, -0.002], [0, -0.002, 0]], 12));
  });
}

/** A tall front post on a ramp, its bead lit, standing on the barrel at `z`. */
function frontPost(m: Mesher, z: number): void {
  m.at([0, BARREL_R - 0.001, z], null, () => {
    m.use(F.steelDark);
    m.side(poly([[0.026, 0], [-0.012, 0], [-0.016, 0.012, 0.003], [-0.006, 0.021, 0.002], [0.004, 0.021, 0.002], [0.006, 0.01, 0.004]], 0.0012), 0.0085, { bevel: 0.0008 });
    m.glow('sight', () => m.at([0, 0.0215, -0.001], null, () => m.cyl(0.0026, 0.004, 12, 0)));
  });
}

/**
 * A barrel from the receiver to `muzzle`, in the bore's frame: the tube, its breech fins, a plain chamfered crown and big bore
 * as part `crown` (hidden under the brake), and the front post at `post`.
 */
function barrelRun(m: Mesher, muzzle: number, crown: string, post: number): void {
  m.use(F.barrel);
  m.lathe([[BARREL_R + 0.0012, -0.186, 0], [BARREL_R + 0.0012, -0.24], [BARREL_R, -0.246], [BARREL_R - 0.0012, muzzle + 0.012, 0]], 28);
  // Cooling flutes: a ring of fins at the breech.
  m.use(F.barrelBlack);
  for (let i = 0; i < 7; i++) {
    const z = -0.254 - i * 0.0105;
    m.at([0, 0, z], null, () => m.lathe([[BARREL_R + 0.0005, 0.003, 0], [BARREL_R + 0.0032, 0.0022], [BARREL_R + 0.0032, -0.0022], [BARREL_R + 0.0005, -0.003, 0]], 28, { chamfer: 0.0006 }));
  }
  m.part(crown, [0, 0, 0], () => {
    m.use(F.barrel);
    m.lathe([[BARREL_R - 0.0012, muzzle + 0.012, 0], [BARREL_R + 0.0004, muzzle + 0.01], [BARREL_R + 0.0004, muzzle + 0.002], [BARREL_R - 0.003, muzzle], [BORE_R + 0.002, muzzle, 0]], 28, { chamfer: 0.0008 });
    m.use(F.black);
    m.lathe([[BORE_R + 0.002, muzzle, 0], [BORE_R, muzzle + 0.003], [BORE_R, muzzle + 0.06, 0], [0, muzzle + 0.0605, 0]], 22);
  });
  frontPost(m, post);
}

/** The plain barrel (`baseBarrel`, hidden by the long one), the tube and the band: everything the sawn-off takes away. */
function barrel(m: Mesher): void {
  m.at([0, BORE, 0], null, () => m.part('baseBarrel', [0, 0, 0], () => barrelRun(m, MUZZLE, 'crown', MUZZLE + 0.04)));
  // The tube, nearly as thick as the barrel, and its knurled cap.
  m.part('tubeStd', [0, 0, 0], () => m.at([0, TUBE, 0], null, () => tubeBody(m, -0.585)));
  // The band that ties barrel and tube, with a sling loop under it.
  bandAt(m, BAND);
}

function tubeBody(m: Mesher, end: number): void {
  m.use(F.blued);
  m.lathe([[TUBE_R, -0.186, 0], [TUBE_R, end + 0.012, 0]], 26);
  m.use(F.steelDark);
  m.at([0, 0, end + 0.004], null, () => knurl(m, TUBE_R + 0.0028, 0.014, F.steelDark, 28, 0.0007));
  m.lathe([[TUBE_R, end + 0.012, 0], [TUBE_R + 0.003, end + 0.011], [TUBE_R + 0.003, end - 0.004, 0], [TUBE_R + 0.0005, end - 0.008], [0, end - 0.008, 0]], 26);
}

function bandAt(m: Mesher, z: number): void {
  m.use(F.parkerized);
  m.at([0, 0, z], null, () => {
    const outer = poly([
      [-0.026, -0.022], [0.026, -0.022], [0.0268, BORE - 0.006, 0.01], [0.02, BORE + 0.026, 0.012], [-0.02, BORE + 0.026, 0.012], [-0.0268, BORE - 0.006, 0.01],
    ], 0.004);
    m.front(outer, 0.024, { bevel: 0.0022, holes: [circle(0, BORE, BARREL_R + 0.0002, 26), circle(0, TUBE, TUBE_R + 0.0002, 24)] });
    m.mirror(() => hexX(m, 0.027, 0.023, 0, 1, 0.0032, F.steelDark));
    // Sling loop hanging off the left side.
    m.use(F.steel);
    m.at([-0.03, -0.01, 0], [0, Math.PI / 2, 0], () => m.side(rect(-0.012, -0.012, 0.012, 0.004, 0.006), 0.004, { bevel: 0.0008, holes: [rect(-0.0085, -0.0085, 0.0085, 0.0005, 0.0035)] }));
  });
}

/** Extended tube (`mattockTube`): six shells, the tube running out to the muzzle and a second band holding it. */
function tubeExt(m: Mesher): void {
  m.part('tubeExt', [0, 0, 0], () => {
    m.at([0, TUBE, 0], null, () => tubeBody(m, MUZZLE + 0.008));
    m.use(F.parkerized);
    m.at([0, 0, MUZZLE + 0.04], null, () => {
      m.front(poly([[-0.024, -0.021], [0.024, -0.021], [0.025, BORE - 0.008, 0.01], [0.019, BORE + 0.024, 0.011], [-0.019, BORE + 0.024, 0.011], [-0.025, BORE - 0.008, 0.01]], 0.004),
        0.016, { bevel: 0.0018, holes: [circle(0, BORE, BARREL_R - 0.001, 26), circle(0, TUBE, TUBE_R + 0.0002, 24)] });
      m.mirror(() => screwX(m, 0.025, 0.02, 0, 1, 0.0026));
    });
  });
}

/**
 * Sawn-off barrel (`mattockSawn`): the barrel cut back to 0.48 m out of the receiver (the length the gun first had), its own crown
 * and post, the standard tube and band.
 */
function sawn(m: Mesher): void {
  m.part('sawn', [0, 0, 0], () => {
    m.at([0, BORE, 0], null, () => barrelRun(m, MUZZLE_SAWN, 'sawnCrown', MUZZLE_SAWN + 0.04));
    m.at([0, TUBE, 0], null, () => tubeBody(m, -0.585));
    bandAt(m, BAND);
  });
}

/**
 * Long barrel with choke (`mattockLong`): the barrel run out to 0.88 m, a steel barrel ring half way along it, the post set back
 * behind the tip, and at the tip a short choke sleeve (`longChoke`: a knurled collar, a brass constriction ring, a narrowed bore),
 * which the brake takes the place of.
 */
function longBarrel(m: Mesher): void {
  m.part('longBarrel', [0, BORE, 0], () => {
    barrelRun(m, MUZZLE_LONG, 'longCrown', LONG_POST);
    // A ring half way out, to hold the long tube true: a steel collar with a sling stud under it.
    m.use(F.steelDark);
    m.at([0, 0, (MUZZLE + MUZZLE_LONG) / 2 + 0.06], null, () => {
      m.lathe([[BARREL_R - 0.0004, 0.007, 0], [BARREL_R + 0.0026, 0.006], [BARREL_R + 0.0026, -0.006], [BARREL_R - 0.0004, -0.007, 0]], 28, { chamfer: 0.0006 });
      m.at([0, -BARREL_R - 0.004, 0], [Math.PI / 2, 0, 0], () => m.cyl(0.0032, 0.008, 10, 0.0006));
    });
    m.part('longChoke', [0, 0, 0], () => {
      const z0 = MUZZLE_LONG + 0.05;
      m.use(F.steel);
      m.lathe([[BARREL_R - 0.0004, z0, 0], [BARREL_R + 0.0016, z0 - 0.002], [BARREL_R + 0.0016, z0 - 0.024], [BARREL_R + 0.0008, z0 - 0.028], [BARREL_R + 0.0008, z0 - 0.046], [BARREL_R - 0.0014, z0 - 0.05], [BORE_R - 0.0012, z0 - 0.05, 0]], 28, { chamfer: 0.0006 });
      m.at([0, 0, z0 - 0.012], null, () => knurl(m, BARREL_R + 0.0019, 0.016, F.steelDark, 30, 0.0007));
      m.use(F.brass);
      m.at([0, 0, z0 - 0.036], null, () => m.lathe([[BARREL_R + 0.0004, 0.0018, 0], [BARREL_R + 0.0012, 0], [BARREL_R + 0.0004, -0.0018, 0]], 28));
      m.use(F.black);
      m.lathe([[BORE_R - 0.0012, z0 - 0.05, 0], [BORE_R - 0.0018, z0 - 0.03], [BORE_R, z0 - 0.002], [0, z0 - 0.0015, 0]], 22);
    });
  });
}

/**
 * Muzzle brake (`mattockBrake`): a slab brake as wide as the band, three baffles with the ports open between them to either
 * flank, a top and bottom bridge, and two hex bolts clamping it to the barrel. The flash leaves through the ports sideways
 * (fx/recipes/muzzle.ts MATTOCK_BRAKE_FLASH).
 */
function brake(m: Mesher): void {
  m.part('brake', [0, BORE, MUZZLE + 0.012], () => {
    const slab = poly([[-0.03, -0.024], [0.03, -0.024], [0.032, -0.018, 0.004], [0.032, 0.018, 0.004], [0.026, 0.026, 0.006], [-0.026, 0.026, 0.006], [-0.032, 0.018, 0.004], [-0.032, -0.018, 0.004]], 0.004);
    const bore = [circle(0, 0, BORE_R + 0.0012, 24)];
    // Clamp collar over the barrel.
    m.use(F.steelDark);
    m.at([0, 0, -0.012], null, () => m.front(slab, 0.026, { bevel: 0.002, holes: [circle(0, 0, BARREL_R - 0.0008, 26)] }));
    m.mirror(() => {
      hexX(m, 0.032, -0.011, -0.012, 1, 0.0034, F.steel);
      hexX(m, 0.032, 0.011, -0.012, 1, 0.0034, F.steel);
    });
    // Three baffles, ports between them.
    m.use(F.parkerized);
    for (let i = 0; i < 3; i++) m.at([0, 0, -0.034 - i * 0.022], null, () => m.front(slab, 0.01, { bevel: 0.0016, holes: bore }));
    // Bridges over and under the ports, and the ports' black floors so they read as deep.
    m.use(F.steelDark);
    m.at([0, 0.022, -0.056], null, () => m.box(0.044, 0.008, 0.056, 0.002));
    m.at([0, -0.02, -0.056], null, () => m.box(0.05, 0.008, 0.056, 0.002));
    m.use(F.black);
    m.lathe([[BORE_R + 0.0012, -0.02, 0], [BORE_R + 0.0012, -0.085, 0]], 22);
    // Front face: a heavy chamfered end plate with the bore and four teeth biting forward.
    m.use(F.steelDark);
    m.at([0, 0, -0.088], null, () => m.front(slab, 0.012, { bevel: 0.0024, holes: bore }));
    m.use(F.parkerized);
    for (const [x, y] of [[-0.022, -0.016], [0.022, -0.016], [-0.02, 0.018], [0.02, 0.018]] as const) {
      m.at([x, y, -0.099], [Math.PI / 2, 0, 0], () => m.lathe([[0.0042, 0.0, 0], [0.0042, -0.002], [0.0, -0.0075, 0]], 6, { chamfer: 0.0004 }));
    }
  });
}

/** A superellipse loop of `n` points at `z`, half-width `a`, half-height `b`: `p` 2 is an ellipse, higher squarer. */
function superRing(z: number, a: number, b: number, p: number, n = 48): [number, number, number][] {
  const pts: [number, number, number][] = [];
  const e = 2 / p;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push([a * Math.sign(c) * Math.abs(c) ** e, b * Math.sign(s) * Math.abs(s) ** e, z]);
  }
  return pts;
}

/** The same loop as a 2D outline, for an extruded plate. */
function superOutline(a: number, b: number, p: number, n = 48): V2[] {
  return superRing(0, a, b, p, n).map(([x, y]) => [x, y] as V2);
}

/**
 * The duckbill's mouth: `DUCK.a` half as wide as it is long and `DUCK.b` half as tall, squared off to `DUCK.p`. The flare runs
 * from the collar at `DUCK.z0` to the lip at `DUCK.z1` (part space, the barrel's crown at -0.012), round at the start.
 */
const DUCK = { r0: 0.0252, a: 0.042, b: 0.0108, p: 4, z0: -0.022, z1: -0.1 } as const;

/**
 * Duckbill choke (`mattockDuckbill`): a clamp collar over the crown with a lug under it and a cross bolt, and in front of it the
 * nozzle, lofted from the round barrel out to a wide flat slot (the shot leaves as a flat fan: mods.ts `MATTOCK_DUCKBILL`),
 * flaring across and pressed thin top to bottom, the slot framed by a bevelled bright steel lip and dark inside. The flash fans
 * flat out of it (fx/recipes/muzzle.ts MATTOCK_DUCKBILL_FLASH). The long and sawn-off barrels move it with their crowns.
 */
function duckbill(m: Mesher): void {
  m.part('duckbill', [0, BORE, MUZZLE + 0.012], () => {
    const d = DUCK;
    // Clamp collar over the barrel's end, chamfered both ends, with a lug under it and a hex bolt across the lug.
    m.use(F.steelDark);
    m.lathe([
      [BARREL_R - 0.0004, 0.002, 0], [BARREL_R + 0.0036, 0.002], [d.r0 + 0.0012, -0.003], [d.r0 + 0.0012, -0.021], [d.r0 - 0.0006, d.z0 - 0.001, 0],
    ], 32, { chamfer: 0.0008 });
    m.at([0, -d.r0 - 0.003, -0.011], null, () => m.front(poly([[-0.009, -0.006, 0.002], [0.009, -0.006, 0.002], [0.011, 0.006], [-0.011, 0.006]], 0.001), 0.018, { bevel: 0.0015 }));
    hexX(m, 0.0115, -d.r0 - 0.003, -0.011, 1, 0.0026, F.steel);
    m.at([-0.0115, -d.r0 - 0.003, -0.011], [0, -Math.PI / 2, 0], () => m.cyl(0.0018, 0.003, 10, 0.0004));
    // Two set screws on top, into the crown.
    m.at([0, d.r0 + 0.0008, -0.006], [-Math.PI / 2, 0, 0], () => m.cyl(0.0024, 0.002, 10, 0.0005));
    m.at([0, d.r0 + 0.0008, -0.016], [-Math.PI / 2, 0, 0], () => m.cyl(0.0024, 0.002, 10, 0.0005));
    // The nozzle: round to the flat slot, flaring across faster than it thins, squaring off as it goes.
    const STEPS = 14;
    const outer: [number, number, number][][] = [];
    const inner: [number, number, number][][] = [];
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      const z = d.z0 + (d.z1 - d.z0) * t;
      const wide = 1 - (1 - t) ** 1.6;
      const thin = t * t * (3 - 2 * t);
      const a = d.r0 + (d.a - d.r0) * wide;
      const b = d.r0 + (d.b - d.r0) * thin;
      const p = 2 + (d.p - 2) * thin;
      outer.push(superRing(z, a, b, p));
      const ia = BORE_R + 0.0008 + (d.a - 0.0038 - BORE_R - 0.0008) * wide;
      const ib = BORE_R + 0.0008 + (d.b - 0.0038 - BORE_R - 0.0008) * thin;
      inner.push(superRing(z, ia, ib, p));
    }
    m.use(F.parkerized);
    m.loft(outer);
    m.use(F.black);
    m.loft(inner, { flip: true, capStart: true });
    // The lip: a bright bevelled frame round the slot.
    m.use(F.steel);
    m.at([0, 0, d.z1 - 0.0025], null, () => m.front(superOutline(d.a + 0.0016, d.b + 0.0016, d.p), 0.006, {
      bevel: 0.0016, holes: [superOutline(d.a - 0.0038, d.b - 0.0038, d.p)],
    }));
  });
}

/**
 * The Pound of Flesh choke's lengths (part space, the barrel's crown at -0.012): the collar's radius `r0`, the hex's across
 * flats `hex`, the taper from `rTaper` at `zTaper` to `rTip` at `zTip`, and the lip out to `zLip`.
 */
const POUND = { r0: 0.0248, hex: 0.0262, zHex: -0.03, rTaper: 0.0226, zTaper: -0.042, rTip: 0.0152, zTip: -0.152, zLip: -0.164 } as const;

/**
 * Pound of Flesh choke (`mattockPound`): a long, slim full choke screwed over the crown, round all the way where the duckbill is
 * a flat slot and the brake a ported slab. A knurled collar, a hex for the wrench, then a long parkerized taper narrowing to
 * two thirds of the barrel, three bright witness rings along it and a brass constriction band, and at the tip a bevelled
 * bright steel lip around a bore narrowed inside (black). The flash leaves it as one long jet (fx/recipes/muzzle.ts
 * MATTOCK_POUND_FLASH). The long and sawn-off barrels move it with their crowns.
 */
function poundChoke(m: Mesher): void {
  m.part('pound', [0, BORE, MUZZLE + 0.012], () => {
    const p = POUND;
    // Collar over the crown: chamfered at both ends, knurled round its middle.
    m.use(F.steelDark);
    m.lathe([[BARREL_R - 0.0004, 0.002, 0], [p.r0, 0.0005], [p.r0, -0.02], [p.r0 - 0.0012, -0.022, 0]], 32, { chamfer: 0.0008 });
    m.at([0, 0, -0.0095], null, () => knurl(m, p.r0 + 0.0004, 0.013, F.steelDark, 34, 0.0007));
    // The wrench hex, its corners chamfered, standing proud of the collar.
    m.use(F.steel);
    m.at([0, 0, p.zHex + 0.004], null, () => m.front(ngon(0, 0, p.hex / Math.cos(Math.PI / 6), 6, Math.PI / 6), 0.014, {
      bevel: 0.0016, holes: [circle(0, 0, BORE_R + 0.0006, 24)],
    }));
    // The taper: long and slim, from the hex to the tip.
    m.use(F.parkerized);
    m.lathe([
      [p.r0 - 0.0006, p.zHex - 0.004, 0], [p.rTaper, p.zTaper], [(p.rTaper + p.rTip) / 2 + 0.0006, (p.zTaper + p.zTip) / 2],
      [p.rTip, p.zTip],
    ], 32, { chamfer: 0.0006 });
    // Three bright witness rings along the taper, and a brass band where the constriction starts inside.
    const rAt = (z: number) => p.rTaper + ((p.rTip - p.rTaper) * (z - p.zTaper)) / (p.zTip - p.zTaper);
    m.use(F.steel);
    for (const z of [-0.062, -0.084, -0.106]) {
      m.at([0, 0, z], null, () => m.lathe([[rAt(z) - 0.0002, 0.0014, 0], [rAt(z) + 0.0007, 0.0008], [rAt(z) + 0.0007, -0.0008], [rAt(z) - 0.0002, -0.0014, 0]], 30));
    }
    m.use(F.brass);
    m.at([0, 0, -0.13], null, () => m.lathe([[rAt(-0.13) - 0.0002, 0.003, 0], [rAt(-0.13) + 0.0006, 0.0022], [rAt(-0.13) + 0.0006, -0.0022], [rAt(-0.13) - 0.0002, -0.003, 0]], 30));
    // The lip: a bright ring flaring a touch past the taper, bevelled into the bore.
    m.use(F.steel);
    m.lathe([
      [p.rTip - 0.0006, p.zTip + 0.002, 0], [p.rTip + 0.0016, p.zTip - 0.001], [p.rTip + 0.0016, p.zLip + 0.003],
      [p.rTip - 0.0004, p.zLip], [BORE_R * 0.72 + 0.0016, p.zLip], [BORE_R * 0.72, p.zLip + 0.002, 0],
    ], 32, { chamfer: 0.0007 });
    // The bore, narrowing inside: black, so the mouth reads deep.
    m.use(F.black);
    m.lathe([[BORE_R * 0.72, p.zLip + 0.002, 0], [BORE_R * 0.72, -0.12], [BORE_R + 0.0004, -0.03], [BORE_R + 0.0004, 0.0, 0]], 24);
  });
}

/**
 * The shells in the magazine as the left flank's two windows show them: brass, with the load's mark at the mouth. One set a
 * load; the ammo mods show theirs (`mods` below).
 */
function windowShells(m: Mesher): void {
  for (const load of LOADS) {
    m.part(`window_${load}`, [0, 0, 0], () => {
      // Far enough in that the rim stays behind the side plate: only the body shows, in the windows.
      m.at([-0.016, 0.049, -0.006], null, () => shell23(m, MARK[load]));
      m.at([-0.016, 0.049, -0.084], null, () => shell23(m, MARK[load]));
      m.at([0.016, 0.0005, -0.074], null, () => shell23(m, MARK[load]));
    });
  }
}

/** The forend, on the tube, with its action bars: the plain one, and the two the shop sells (`mattockRibbed`, `mattockSlick`). */
function pump(m: Mesher): void {
  m.part('pump', [0, TUBE, PUMP_Z], () => {
    // Twin action bars back into the receiver, and the collar round the tube.
    m.use(F.steel);
    m.mirror(() => m.at([0.0205, 0.004, 0.155], null, () => m.box(0.0028, 0.01, 0.16, 0.0007)));
    m.use(F.steelDark);
    m.at([0, 0, 0.098], null, () => m.lathe([[TUBE_R, 0.005, 0], [TUBE_R + 0.004, 0.005], [TUBE_R + 0.004, -0.005], [TUBE_R, -0.005, 0]], 24));
    m.part('forendStd', [0, 0, 0], () => forendGrooved(m));
    m.part('forendRibbed', [0, 0, 0], () => forendRibbed(m));
    m.part('forendSlick', [0, 0, 0], () => forendSlick(m));
    // Greased pump: chrome bars over the steel ones and a brass collar.
    m.part('greaseBars', [0, 0, 0], () => {
      m.use(F.chrome);
      m.mirror(() => m.at([0.0209, 0.004, 0.155], null, () => m.box(0.0032, 0.0108, 0.162, 0.0007)));
      m.use(F.brass);
      m.at([0, 0, 0.098], null, () => m.lathe([[TUBE_R + 0.0004, 0.0054, 0], [TUBE_R + 0.0046, 0.0054], [TUBE_R + 0.0046, -0.0054], [TUBE_R + 0.0004, -0.0054, 0]], 24));
    });
  });
}

/**
 * A U round the tube, open at the top under the barrel, cut level at `top` on both sides: outer radius `r`, inner `ri`. The outer
 * arc runs from the left round the bottom to the right, and the inner arc back.
 */
function uSection(r: number, ri: number, top: number): V2[] {
  const a = Math.asin(Math.min(0.99, top / r));
  const n = 16;
  const pts: V2[] = [];
  const ai = Math.asin(Math.min(0.99, top / ri));
  for (let i = 0; i <= n; i++) {
    const t = Math.PI - a + ((Math.PI + 2 * a) * i) / n;
    pts.push([Math.cos(t) * r, Math.sin(t) * r]);
  }
  for (let i = n; i >= 0; i--) {
    const t = Math.PI - ai + ((Math.PI + 2 * ai) * i) / n;
    pts.push([Math.cos(t) * ri, Math.sin(t) * ri]);
  }
  return pts;
}

/** The plain forend: black stippled polymer, deep and long, nine grooves round it. */
function forendGrooved(m: Mesher): void {
  const top = 0.0205;
  const rib = uSection(0.0355, TUBE_R + 0.0008, top);
  const groove = uSection(0.0322, TUBE_R + 0.0008, top);
  m.use(F.polymerStipple);
  const n = 10;
  const len = 0.22;
  const pitch = len / n;
  for (let i = 0; i < n; i++) {
    const zc = len / 2 - pitch * (i + 0.5);
    m.at([0, 0, zc], null, () => m.front(rib, pitch - 0.006, { bevel: 0.0016, smooth: 40 }));
    if (i < n - 1) m.at([0, 0, zc - pitch / 2], null, () => m.front(groove, 0.0072, { bevel: 0.0005, smooth: 40 }));
  }
  // End caps: a flared finger stop at the front.
  m.at([0, 0, -len / 2 - 0.004], null, () => m.front(uSection(0.039, TUBE_R + 0.0008, top + 0.0015), 0.009, { bevel: 0.0022, smooth: 40 }));
  m.use(F.polymer);
  m.mirror(() => m.at([0.035, 0.008, 0], null, () => m.box(0.0018, 0.012, len - 0.02, 0.0005)));
}

/** Ribbed forend (`mattockRibbed`): heavy steel, longer, square fins along it and bolts through the flanks. */
function forendRibbed(m: Mesher): void {
  const top = 0.021;
  const body = uSection(0.035, TUBE_R + 0.0008, top);
  const fin = poly([[-0.041, top], [-0.041, -0.018, 0.008], [-0.025, -0.04, 0.01], [0.025, -0.04, 0.01], [0.041, -0.018, 0.008], [0.041, top]], 0.002);
  m.use(F.steelDark);
  m.front(body, 0.235, { bevel: 0.002, smooth: 40 });
  m.use(F.parkerized);
  for (let i = 0; i < 7; i++) m.at([0, 0, 0.099 - i * 0.033], null, () => m.front(fin, 0.01, { bevel: 0.0018, holes: [circle(0, 0, TUBE_R + 0.0008, 22)] }));
  m.mirror(() => {
    for (const z of [0.066, -0.066]) hexX(m, 0.0412, 0.002, z, 1, 0.0032, F.steel);
  });
}

/** Slick forend (`mattockSlick`): short, light grey polymer, smooth with one front lip. */
function forendSlick(m: Mesher): void {
  const top = 0.019;
  m.use(F.polymerGrey);
  m.at([0, 0, 0.02], null, () => m.front(uSection(0.031, TUBE_R + 0.0008, top), 0.15, { bevel: 0.004, smooth: 40 }));
  m.use(F.polymer);
  m.at([0, 0, -0.06], null, () => m.front(uSection(0.037, TUBE_R + 0.0008, top + 0.001), 0.012, { bevel: 0.0035, smooth: 40 }));
  m.mirror(() => m.at([0.0308, -0.004, 0.02], null, () => m.box(0.0012, 0.004, 0.11, 0.0004)));
}

function buildMattock(kit: Kit): { model: Model; dotLook: NonNullable<ViewDef['mods']>['mattockDot'] } {
  const m = kit.mesher();
  m.bevel = 0.0016;
  receiver(m);
  grip(m);
  rodStock(m);
  walnutStock(m);
  m.part('barrelFull', [0, 0, 0], () => barrel(m));
  tubeExt(m);
  sawn(m);
  longBarrel(m);
  brake(m);
  duckbill(m);
  poundChoke(m);
  windowShells(m);
  pump(m);

  // Reflex sight on a riser over the rail.
  m.part('rmrBase', [0, 0.0845, -0.075], () => {
    m.use(F.anodized);
    m.at([0, 0.0024, 0], null, () => m.box(0.03, 0.0056, 0.046, 0.001));
    m.mirror(() => screwX(m, 0.0156, 0.0024, 0.004, 1, 0.0022, F.steelDark));
  });
  const dotLook = openReflex(m, [0, 0.0895, -0.075], { name: 'rmr', scale: 1.22, relief: 0.25, finish: F.anodized, accent: F.steelDark });

  // The bolt, seen through the port: rides with the forend.
  m.part('bolt', [0.0182, BORE - 0.004, -0.088], () => {
    m.use(F.steel);
    m.box(0.012, 0.036, 0.1, 0.0016);
    m.use(F.steelDark);
    for (let i = 0; i < 8; i++) m.at([0.0062, 0, -0.035 + i * 0.01], null, () => m.box(0.0012, 0.026, 0.004, 0.0003));
    m.use(F.chrome);
    m.at([0.0058, 0.012, -0.046], null, () => m.box(0.0016, 0.006, 0.012, 0.0004));
    m.part('greaseBolt', [0, 0, 0], () => {
      m.use(F.chrome);
      m.at([0.0004, 0, 0], null, () => m.box(0.0122, 0.0364, 0.101, 0.0016));
      m.use(F.brass);
      for (let i = 0; i < 6; i++) m.at([0.0066, 0, -0.03 + i * 0.012], [0.35, 0, 0], () => m.box(0.0012, 0.026, 0.0036, 0.0003));
    });
  });
  m.part('trigger', [0, -0.03, 0.006], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.004, 0.002], [0.004, 0.002], [0.003, -0.012, 0.003], [0.005, -0.026, 0.002], [0.0005, -0.0275, 0.0012], [-0.004, -0.012, 0.004]], 0.001), 0.008, { bevel: 0.0008 });
  });
  // The shell in the hand during a reload, one a load. Its part origin is the shell's head.
  for (const load of LOADS) m.part(`shell_${load}`, [0, -0.06, -0.06], () => shell23(m, MARK[load]));

  // Light and laser on the band's flanks, ahead of the forend's travel.
  weaponLight(m, [-0.04, 0.022, BAND - 0.03], -Math.PI / 2);
  weaponLam(m, [0.04, 0.022, BAND - 0.03], Math.PI / 2);

  const model = new Model(m, kit.mats, {
    glows: { sight: [0x9cff3a, 6], dot: OPTIC_GLOWS.dot, torch: TORCH, laser: LASER_GLOW },
    screens: { ammo: [240, 22] },
  });
  lamSocket(model);
  model.socket('muzzle', [0, BORE, MUZZLE - 0.002]);
  model.socket('muzzleLong', [0, BORE, MUZZLE_LONG - 0.002]);
  model.socket('muzzleSawn', [0, BORE, MUZZLE_SAWN - 0.002]);
  model.socket('muzzleBrake', [0, 0, -0.106], [0, 0, 0], 'brake');
  model.socket('muzzleDuckbill', [0, 0, DUCK.z1 - 0.006], [0, 0, 0], 'duckbill');
  model.socket('muzzlePound', [0, 0, POUND.zLip - 0.004], [0, 0, 0], 'pound');
  model.socket('eject', [0.031, BORE + 0.004, -0.09]);
  // On the pistol grip's part, so the walnut stock can move the hand onto its own wrist (`mods` below).
  model.hand('gripR', [0.022, -0.074, 0.092], [0, -0.96, 0.27], [-0.3, -0.25, -0.92], 'pistolGrip');
  // On the near flank of the deep forend, a little forward of its middle, so the hand shows round it at the hip.
  model.support('pumpL', [-0.016, -0.033, -0.04], 'pump');
  model.hand('shellHold', [-0.02, -0.008, 0.01], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'shell_buck');
  return { model, dotLook: { ...dotLook, also: 'rmrBase' } };
}

/** The load the gun has in it, by its fitted ammo mod. */
function loadOf(a: Anim): Load {
  for (const load of LOADS) if (load !== 'buck' && a.mods?.has(LOAD_MOD[load])) return load;
  return 'buck';
}

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.08, 0.36);
  // The pump: straight back along the tube and home, at weapons/mattock.ts `PUMP`, or MATTOCK_GREASE of it greased. The gun
  // dips its muzzle a touch as the hand hauls the forend, and comes back level: no roll, no twist.
  const cycle = a.mods?.has('mattockGrease') ? MATTOCK_GREASE : 1;
  const t = a.sinceFire / cycle;
  let rack = t < PUMP.home + 0.05 ? hold(t, PUMP.start, PUMP.back, PUMP.turn, PUMP.home) : 0;
  a.gunP.z += rack * 0.016;
  a.gunR.x -= rack * 0.02;
  a.glow('sight', 1);
  a.glow('dot', 1);

  if (a.draw < 1) rack = Math.max(rack, hold(a.draw, 0.3, 0.56, 0.62, 0.94));

  // The shell in the hand is the load fitted (the saddle shows it too, by `mods` below). All move together; one shows.
  const load = loadOf(a);
  for (const l of LOADS) P[`shell_${l}`]!.visible = false;
  const shell = P[`shell_${load}`]!;
  const p = a.reload;
  if (p >= 0) {
    const dynamic = a.reloadShells > 0;
    const count = dynamic ? a.reloadShells : 4;
    const step = dynamic ? a.reloadStep : 0.17;
    const start = dynamic ? a.reloadStart : 0.1;
    const fetch = step * 0.7;
    const presentIn = Math.min(0.1, start * 0.85);
    const presentEnd = start + count * step;
    const presentOut = Math.min(1, presentEnd + (a.reloadFromEmpty ? 0.05 : Math.max(0.04, 1 - presentEnd)));
    // Tipped muzzle-up and drawn in to show the loading port underneath, never rolled.
    const present = hold(p, 0, presentIn, presentEnd, presentOut);
    const pushOut = step * 0.18;
    const seatDur = step * 0.35;
    let seat = 0;
    let hand = 0;
    for (let i = 0; i < count; i++) {
      // The shell seats at 0.72 of its step: where the owner's recording lands its clunk (`shellLead`, data.ts).
      const at = start + (i + 0.72) * step;
      const k = seg(p, at - fetch, at);
      if (p > at - fetch && p < at + pushOut) {
        const pushEnd = pushOut * 0.3;
        shell.visible = p < at + pushEnd;
        const u = inOut(k);
        // Up from the belt to under the port, then pushed up and forward into the tube.
        for (const l of LOADS) {
          const sh = P[`shell_${l}`]!;
          sh.position.x += (1 - u) * -0.14;
          sh.position.y += (1 - u) * -0.24 + u * 0.018;
          sh.position.z += (1 - u) * 0.1 + (p > at ? seg(p, at, at + pushEnd) * -0.06 : 0);
          sh.rotation.x += (1 - u) * 1.1;
          sh.rotation.y += (1 - u) * -0.45;
        }
        hand = Math.max(hand, hold(p, at - fetch, at - fetch + fetch * 0.38, at + pushOut * 0.6, at + pushOut * 1.4));
      }
      seat = Math.max(seat, p >= at ? thud(seg(p, at, at + seatDur)) : 0);
    }
    a.gunR.x += present * 0.22 + seat * 0.024;
    a.gunP.x -= present * 0.03;
    a.gunP.y += present * 0.04 + seat * 0.006;
    a.gunP.z += present * 0.05;

    if (a.reloadFromEmpty) {
      // The rack from empty, in the reload's last `RELOAD.emptyRack` s: back by `EMPTY_RACK.back`, home by `EMPTY_RACK.home`.
      const tail = 1 - presentEnd;
      const w = (s: number) => presentEnd + (s / RELOAD.emptyRack) * tail;
      const last = hold(p, w(EMPTY_RACK.back - 0.11), w(EMPTY_RACK.back), w(EMPTY_RACK.back + 0.06), w(EMPTY_RACK.home));
      rack = Math.max(rack, last);
      a.gunR.x -= last * 0.03;
      a.gunP.z += last * 0.012;
    }

    a.left.fingerRate = 42;
    a.left.to('shellHold', hand);
    a.left.shape(HANDS.pinch, hand);
  }
  P.pump!.position.z += rack * PUMP.travel;
  P.bolt!.position.z += rack * PUMP.travel;
}

export function mattockDef(kit: Kit): ViewDef {
  const { model, dotLook } = buildMattock(kit);
  return {
    id: 'mattock',
    model,
    irons: 'rearSight',
    pos: [0.15, -0.122, -0.4],
    rot: [0.03, 0.08, 0],
    // ADS: the post's bead through the notch.
    // `relief` is the eye to the front post: each barrel keeps the eye 0.147 m behind the notch, as the first build had it.
    sight: [0, 0.0915, MUZZLE + 0.04], rear: [0, 0.0915, 0.045], relief: 0.9,
    // A big shove back and up, no roll and no yaw (the owner's rule for gun animations).
    recoil: { back: 0.092, lift: 0.02, pitch: 0.17, yaw: 0, roll: 0, omega: 24, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'pumpL', pose: HANDS.support },
    // Times the shot's recoil (1.8): about the pump's 0.09 a shot.
    heatPerShot: 0.05,
    animate: clip,
    readout: a => drawCount(a, 'ammo', 0, a.magSize, '#9cff3a'),
    mods: {
      mattockDot: dotLook,
      // The brake takes the place of whichever crown or choke is on the barrel fitted, and the long and sawn-off barrels move it.
      mattockBrake: { part: 'brake', hides: ['crown', 'sawnCrown', 'longCrown', 'longChoke'], muzzle: 'muzzleBrake' },
      // The duckbill takes the brake's place (one muzzle device), over whichever crown or choke is on.
      mattockDuckbill: { part: 'duckbill', hides: ['crown', 'sawnCrown', 'longCrown', 'longChoke'], muzzle: 'muzzleDuckbill' },
      // The Pound of Flesh likewise: a muzzle device, over whichever crown or choke is on.
      mattockPound: { part: 'pound', hides: ['crown', 'sawnCrown', 'longCrown', 'longChoke'], muzzle: 'muzzlePound' },
      mattockLong: {
        part: 'longBarrel', hides: 'baseBarrel', muzzle: 'muzzleLong',
        sight: [0, 0.0915, LONG_POST], rear: [0, 0.0915, 0.045], relief: 1.18,
        moves: { part: 'brake', z: MUZZLE_LONG - MUZZLE },
        alsoMoves: [{ part: 'duckbill', z: MUZZLE_LONG - MUZZLE }, { part: 'pound', z: MUZZLE_LONG - MUZZLE }],
      },
      mattockTube: { part: 'tubeExt', hides: 'tubeStd' },
      // After the tube, so a sawn-off hides the long tube too.
      mattockSawn: {
        part: 'sawn', hides: ['barrelFull', 'tubeExt'], muzzle: 'muzzleSawn',
        sight: [0, 0.0915, MUZZLE_SAWN + 0.04], rear: [0, 0.0915, 0.045], relief: 0.82,
        moves: { part: 'brake', z: MUZZLE_SAWN - MUZZLE },
        alsoMoves: [{ part: 'duckbill', z: MUZZLE_SAWN - MUZZLE }, { part: 'pound', z: MUZZLE_SAWN - MUZZLE }],
      },
      mattockGrease: { part: 'greaseBars', also: 'greaseBolt' },
      // The wooden stock has its own wrist: the pistol grip comes off, and the firing hand moves onto the wrist.
      mattockWalnut: { part: 'walnutStock', hides: ['rodStock', 'pistolGrip'], alsoMoves: [{ part: 'pistolGrip', y: 0.02, z: 0.012 }] },
      mattockRibbed: { part: 'forendRibbed', hides: 'forendStd' },
      mattockSlick: { part: 'forendSlick', hides: 'forendStd' },
      mattockLight: { part: 'light' },
      mattockLam: { part: 'lam', laser: 'lam' },
      // The loads: the shells in the flank windows wear the load's mark (the shell in the hand follows, in the clip).
      mattockSlug: { part: 'window_slug', hides: 'window_buck' },
      mattockRubber: { part: 'window_rubber', hides: 'window_buck' },
      mattockDragon: { part: 'window_dragon', hides: 'window_buck' },
      mattockFlechette: { part: 'window_flechette', hides: 'window_buck' },
      mattockFlash: { part: 'window_flash', hides: 'window_buck' },
    },
  };
}
