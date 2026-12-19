/**
 * The Billhook: SPAS-12-inspired semi-auto combat shotgun.
 *
 * Rounded stamped-steel parkerized receiver with recessed right-side ejection port and hooked reciprocating charging handle,
 * wide flat-topped perforated steel barrel heat shield over a heavy blued 12-gauge barrel, chunky ribbed combat forend,
 * fat 8-shell tubular magazine (extensible to 11 past the muzzle via `billhookTube`), ergonomic stippled pistol grip, and
 * signature perforated top-folding metal skeleton stock with the curved arm-brace J-hook at the butt.
 *
 * Mods: `billhookDot` (open reflex sight on the top rail, hiding the rear ghost-ring iron), `billhookLam` (right-mounted
 * red laser aiming module), `billhookLight` (left-mounted weapon light), `billhookTube` (11-shell extended tube + clamp).
 * Slugs, flechettes and incendiaries change both the shell in the window and the reload shell.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { poly, rect, slot, slotRow } from '../kit/shapes';
import { screw, screwX } from '../kit/details';
import { bump, hold, inOut, outCubic, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { drawCount, pullTrigger, shell12 } from './common';
import { TORCH } from './light';
import { OPTIC_GLOWS } from './optics';
import { LASER_GLOW, lamSocket } from './laser';
import { aperture, BLUE, DART, DRAGON, loadBand, lockingRing, PARK, reflex, section, sideMount } from './shotgunParts';

const BORE = 0.032;
const TUBE = -0.002;
const REC_W = 0.0225;
const REC_FRONT = -0.175;
const RAIL_TOP = 0.0638;
const MUZZLE = -0.685;
const TUBE_END = -0.635;
const TUBE_EXT_END = -0.785;
const BOLT_TRAVEL = 0.064;

/** Reload shell-in beats matching `WEAPONS.billhook.reloadFoley` in `weapons/data.ts`. */
const SHELLS = [0.08, 0.24, 0.4, 0.56, 0.72] as const;
const FETCH = 0.11;

const PHOSPHATE = { ...F.parkerized, color: 0x535654, rough: 0.46, metal: 0.46, wear: 0.33 };
const NYLON = { ...F.polymerStipple, color: 0x303134, rough: 0.55, wear: 0.14 };

const STAMPED = { ...F.parkerized, color: 0x656765, rough: 0.41, metal: 0.54, wear: 0.38 };

function receiver(m: Mesher): void {
  // Raised action cover with radiused shoulders and a separate trigger housing.
  m.use(PHOSPHATE);
  m.loft([section(-181, 21, 51, 38), section(-171, 23, 56, 37, 0.52),
    section(-145, 23, 59, 37, 0.51), section(21, 23, 59, 37, 0.51),
    section(47, 22, 56, 36), section(71, 20, 50, 32)], { capStart: true, capEnd: true });
  m.loft([section(8, 22, 53, -14, 0.45), section(42, 23, 55, -13, 0.51),
    section(60, 22, 49, -8), section(79, 21, 47, 4), section(89, 16, 43, 19)], { capEnd: true });
  const cheek = poly([[REC_FRONT, 0.04], [-0.165, 0.049], [0.031, 0.049],
    [0.059, 0.037], [0.055, 0.001], [0.026, -0.012], [-0.093, -0.012],
    [-0.112, -0.017], [-0.169, -0.017], [REC_FRONT, -0.009]], 0.006, 2);
  m.at([0.019, 0, 0], null, () => m.side(cheek, 0.007, { bevel: 0.0015,
    holes: [rect(-0.118, 0.014, -0.014, 0.044, 0.008)] }));
  m.at([-0.019, 0, 0], null, () => m.side(cheek, 0.007, { bevel: 0.0015,
    holes: [slot(-0.147, 0.032, -0.099, 0.032, 0.0075)] }));
  m.use(NYLON);
  m.side(poly([[-0.132, -0.009], [-0.124, -0.021], [-0.036, -0.023],
    [0.037, -0.036], [0.082, -0.015], [0.077, 0.013], [0.025, 0.005],
    [0.012, -0.005]], 0.006, 2), 0.042, { bevel: 0.002 });
  m.use(F.black);
  m.at([0, 0.011, -0.072], null, () => m.box(0.016, 0.057, 0.2, 0.003));
  m.use(BLUE);
  m.at([0, -0.016, -0.063], null, () => m.top(rect(-0.021, -0.107, 0.021, 0.109, 0.009), 0.012,
    { holes: [rect(-0.013, -0.087, 0.013, -0.002, 0.008)], bevel: 0.0018 }));
  m.mirror(() => {
    for (const z of [-0.154, -0.013, 0.032]) screwX(m, REC_W, -0.002, z, 1, 0.0036, F.steelDark);
  });
  // Load witness window above the counter and a matching shell in the hand.
  m.at([-0.012, 0.032, -0.092], null, () => {
    shell12(m);
    marks(m, 'Window');
  });
  // Stepped counter bezel keyed into the bottom lip of the receiver.
  m.at([-0.023, 0.005, -0.088], [0, -Math.PI / 2, 0], () => {
    m.use(BLUE);
    m.front(poly([[-0.066, 0.011], [0.065, 0.011], [0.057, -0.011], [-0.056, -0.011]], 0.004),
      0.006, { bevel: 0.0013 });
    m.use(F.black);
    m.front(rect(-0.049, -0.007, 0.049, 0.007, 0.002), 0.007, { bevel: 0.0007 });
    m.at([0, 0, 0.0036], null, () => m.screen('ammo', 0.092, 0.0095));
    for (const z of [-0.055, 0.055]) m.at([z, 0, 0.003], null, () => screw(m, 0.002));
  });
  m.use(BLUE);
  m.at([-0.0226, 0.032, -0.123], null, () => m.side(slot(-0.024, 0, 0.024, 0, 0.0105), 0.002,
    { holes: [slot(-0.024, 0, 0.024, 0, 0.0075)], bevel: 0.00045 }));
  m.at([-0.0226, 0.03, -0.042], [0, -Math.PI / 2, 0], () => m.decal('crucible', 0.067, 0.009, 0xc1beb0));
  m.at([-0.0226, 0.019, -0.04], [0, -Math.PI / 2, 0], () => m.decal('cal12', 0.045, 0.006, 0xa4a6a6));
  m.use(F.steelDark);
  m.at([0.023, -0.003, -0.066], null, () => m.side(slot(-0.012, 0, 0.012, 0, 0.006), 0.006, { bevel: 0.001 }));
  m.use(F.black);
  for (let i = 0; i < 6; i++) m.at([0.026, -0.003, -0.076 + i * 0.004], null, () => m.side(slot(0, -0.003, 0, 0.003, 0.0008, 3), 0.0008, { bevel: 0.00025 }));
  // Swept safety paddle and hinge boss on the shooter's side.
  m.at([-0.023, 0.017, 0.021], null, () => {
    m.use(BLUE);
    m.side(poly([[-0.026, 0.013], [-0.022, 0.003], [-0.004, -0.006],
      [0.008, -0.006], [0.009, 0.006], [-0.012, 0.01]], 0.004, 2), 0.006, { bevel: 0.001 });
    screwX(m, -0.003, 0, 0, -1, 0.004);
    m.use(F.bureauRed);
    m.at([0, 0.015, -0.006], [0, Math.PI / 2, 0], () => m.cyl(0.0024, 0.002, 12, 0));
  });
  m.use(BLUE);
  m.side(poly([[-0.104, 0.056], [-0.088, 0.063], [0.047, 0.063], [0.057, 0.051]], 0.002), 0.019, { bevel: 0.0012 });
  aperture(m, 0.08, 0.036, 0.019, 0.0022, PHOSPHATE);
}

function marks(m: Mesher, at: 'Window' | 'Shell'): void {
  for (const [id, color] of [['slug', F.steel], ['dragon', DRAGON], ['dart', DART]] as const) {
    m.part(id + at, [0, 0, 0], () => loadBand(m, color));
  }
}

function grip(m: Mesher): void {
  m.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => {
    m.use(NYLON);
    m.loft([section(-122, 17, -61, -114), section(-115, 20, -55, -117),
      section(-109, 19, -55, -111), section(-95, 18, -52, -105),
      section(-76, 19, -45, -103), section(-58, 19, -38, -96),
      section(-41, 18, -34, -90), section(-30, 17, -29, -84),
      section(-20, 19, -22, -86), section(0, 21, -11, -83)], { capStart: true, capEnd: true });
    m.use(F.rubber);
    m.loft([section(-127, 16, -62, -112), section(-124, 20, -56, -116),
      section(-119, 20, -56, -116)], { capStart: true, capEnd: true });
  });
  m.mirror(() => {
    m.use(F.rubber);
    m.at([0.016, 0, 0], null, () => m.side(poly([[0.039, -0.031], [0.066, -0.113],
      [0.106, -0.113], [0.077, -0.04], [0.057, -0.031]], 0.009), 0.0075, { bevel: 0.002 }));
    m.use(NYLON);
    for (let i = 0; i < 5; i++) m.at([0.0196, -0.059 - i * 0.01, 0.064 + i * 0.0036], null,
      () => m.side(slot(-0.009, 0, 0.015, -0.004, 0.002, 3), 0.002, { bevel: 0.0007 }));
  });
  m.use(BLUE);
  m.side(poly([[-0.044, -0.016], [-0.036, -0.049, 0.011], [-0.021, -0.056, 0.009],
    [0.028, -0.056, 0.009], [0.049, -0.015]], 0.004), 0.015, {
    holes: [rect(-0.031, -0.049, 0.032, -0.022, 0.012)], bevel: 0.0013 });
  m.use(F.bureauRed);
  m.at([0, -0.026, 0.027], [0, Math.PI / 2, 0], () => {
    m.cyl(0.005, 0.019, 14, 0.0006);
    m.use(F.steelDark);
    m.cyl(0.004, 0.023, 14, 0.0006);
  });
}

/** Stamped cheek channel, diagonal tension rods and the curved arm hook. */
function stock(m: Mesher): void {
  m.use(BLUE);
  m.at([0, 0.041, 0.079], [0, Math.PI / 2, 0], () => m.cyl(0.019, 0.052, 24, 0.0016));
  m.mirror(() => {
    // The folded channel widens at the locking hinge and at the heel.
    m.use(PHOSPHATE);
    const holes = Array.from({ length: 5 }, (_, i) => {
      const z = 0.128 + i * 0.042;
      const y = 0.04 - (z - 0.079) * 0.111;
      return poly([[z - 0.017, y + 0.01], [z + 0.016, y + 0.0065],
        [z + 0.01, y - 0.0095], [z - 0.017, y - 0.006]], 0.004, 2);
    });
    m.at([0.019, 0, 0], null, () => m.side(poly([[0.069, 0.046], [0.087, 0.058],
      [0.328, 0.031], [0.349, 0.03], [0.35, -0.021], [0.309, 0.001], [0.127, 0.018],
      [0.094, -0.001], [0.068, 0.006]], 0.006, 2), 0.005, { bevel: 0.001, holes }));
    m.use(STAMPED);
    m.at([0.022, 0.041, 0.21], null, () => m.side(slot(-0.11, 0.012, 0.115, -0.013, 0.002, 3), 0.003, { bevel: 0.0007 }));
    m.at([0.024, 0.041, 0.079], [0, Math.PI / 2, 0], () => {
      m.lathe([[0.008, 0.003], [0.012, 0.003], [0.013, 0.002], [0.013, -0.003]], 20);
      m.use(F.blued);
      m.lathe([[0, 0.003], [0.0078, 0.003], [0.0078, 0]], 16);
    });
    screwX(m, 0.027, 0.041, 0.079, 1, 0.0055);
    m.use(BLUE);
    m.at([0.022, 0.012, 0.085], null, () => m.side(slot(-0.007, 0.009, 0.011, 0, 0.006), 0.007,
      { bevel: 0.001 }));
    screwX(m, 0.0255, 0.012, 0.094, 1, 0.0035, STAMPED);
    // Lower strut under tension between the hinge lug and the hook pivot.
    m.at([0.016, -0.023, 0.215], [0.296, 0, 0], () => {
      m.use(BLUE);
      m.lathe([[0.007, 0.136], [0.007, 0.104], [0.005, 0.097], [0.005, -0.085],
        [0.007, -0.089], [0.007, -0.128]], 12);
    });
  });
  m.use(PHOSPHATE);
  m.at([0, 0.043, 0.213], [0.111, 0, 0], () => m.top(rect(-0.021, -0.129, 0.021, 0.135, 0.005), 0.004,
    { holes: slotRow(0, -0.093, 0, 0.109, 6, 0.009, 0.021), bevel: 0.0009 }));
  m.use(BLUE);
  m.loft([section(329, 15, 26, -57, 0.55, 3), section(339, 22, 32, -74, 0.49, 3),
    section(352, 23, 32, -78, 0.5, 3)], { capStart: true });
  m.use(F.rubber);
  m.loft([section(352, 23, 32, -78, 0.5, 3), section(356, 24, 34, -82, 0.54, 3),
    section(366, 23, 33, -81, 0.54, 3), section(371, 19, 29, -77, 0.64, 3)], { capEnd: true });
  m.use(NYLON);
  for (let i = -5; i <= 5; i++) m.at([0, -0.024 + i * 0.0085, 0.371 - i * 0.0005], null,
    () => m.box(0.028 - i * i * 0.00045, 0.0035, 0.003, 0.0007));
  m.use(F.steelDark);
  m.at([0, -0.064, 0.338], [0, Math.PI / 2, 0], () => m.cyl(0.009, 0.049, 20, 0.001));
  m.use(BLUE);
  m.tube([[0, -0.064, 0.338], [0, -0.091, 0.325], [0, -0.112, 0.301],
    [0, -0.119, 0.264], [0, -0.11, 0.229], [0, -0.094, 0.209]], 0.008, { samples: 20, seg: 10 });
  m.use(F.rubber);
  m.tube([[0, -0.11, 0.303], [0, -0.118, 0.275], [0, -0.116, 0.245], [0, -0.105, 0.22], [0, -0.093, 0.209]],
    0.0105, { samples: 16, seg: 12 });
  m.at([0, -0.093, 0.209], [0.95, 0, 0], () => m.lathe([[0.0095, 0.006], [0.0107, 0.004],
    [0.0107, 0], [0.0096, -0.003], [0, -0.005]], 16));
  m.mirror(() => screwX(m, 0.0245, -0.064, 0.338, 1, 0.005, PHOSPHATE));
}

function barrelAndShroud(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(F.barrel);
    m.lathe([[0.017, -0.17], [0.017, -0.212], [0.014, -0.224], [0.014, -0.658],
      [0.0155, -0.662], [0.0155, -0.68], [0.014, MUZZLE], [0.01, MUZZLE]], 26);
    m.use(F.black);
    m.lathe([[0.01, MUZZLE], [0.0095, -0.681], [0.0095, -0.637], [0, -0.637]], 20);
    // Folded jacket. The broad side vents sit above the slide and the
    // transverse slots in the crown expose the blued barrel from the hip.
    m.use(STAMPED);
    m.at([0, 0, -0.372], null, () => {
      m.at([0, 0.025, 0], null, () => m.top(rect(-0.017, -0.194, 0.017, 0.194, 0.003), 0.003,
        { holes: slotRow(0, -0.167, 0, 0.167, 11, 0.012, 0.014, 0), bevel: 0.00065 }));
      const vents = Array.from({ length: 11 }, (_, i) => {
        const z = (i - 5) * 0.0334;
        return rect(z - 0.011, 0.002, z + 0.011, 0.017, 0.0045, 1);
      });
      m.mirror(() => {
        m.at([0.022, 0, 0], null, () => m.side(poly([[-0.194, -0.005], [-0.172, -0.014],
          [0.194, -0.014], [0.194, 0.022], [-0.194, 0.022]], 0.004, 2), 0.003, { holes: vents, bevel: 0.0007 }));
        m.front(poly([[0.015, 0.0265], [0.019, 0.026], [0.0235, 0.022],
          [0.0235, 0.019], [0.0205, 0.019], [0.015, 0.024]], 0.0007, 2), 0.388, { bevel: 0.0005 });
        m.at([0.023, -0.002, 0], null, () => m.side(slot(-0.17, 0, 0.173, 0, 0.0017, 3), 0.003, { bevel: 0.0006 }));
      });
    });
    m.use(BLUE);
    for (const z of [-0.186, -0.558]) {
      m.at([0, 0.005, z], null, () => m.front(rect(-0.024, -0.021, 0.024, 0.022, 0.008, 2), 0.013, { bevel: 0.001 }));
      m.mirror(() => screwX(m, 0.024, 0, z, 1, 0.0037));
    }
    m.at([0, 0, -0.618], null, () => {
      m.lathe([[0.014, 0.02], [0.0175, 0.015], [0.0175, -0.011], [0.014, -0.015]], 24);
      m.side(poly([[0.022, 0.013], [0.007, 0.034], [-0.007, 0.034], [-0.012, 0.013]], 0.002), 0.014, { bevel: 0.0015 });
      m.mirror(() => m.at([0.007, 0.036, 0], [0, 0, -0.16], () => m.side(slot(0, -0.007, 0, 0.01, 0.004), 0.003, { bevel: 0.0007 })));
      m.at([0, 0.037, 0], [-Math.PI / 2, 0, 0], () => m.cyl(0.0025, 0.011, 14, 0.0005));
      m.glow('sight', () => m.at([0, 0.0425, 0], null, () => m.cyl(0.0018, 0.005, 12, 0)));
    });
  });
}

/** A deeply ribbed slide with a flared hand stop and a separate moulded
 * lip running under the vents. The rib peaks sweep back at the heel. */
function forend(m: Mesher): void {
  const rib = (z: number, width: number, depth: number): V3[] => {
    const half = [[0, 15], [22, 15], [width - 3, 11], [width, 6], [width, -7],
      [width - 2, -depth * 0.65], [width * 0.67, 2 - depth], [width * 0.36, -depth], [0, -depth]];
    return [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])].reverse()
      .map(([x, y]): V3 => [x / 1000, y / 1000, (z + y * 0.12) / 1000]);
  };
  const ribs = [rib(-475, 24, 24), rib(-468, 33, 35), rib(-460, 35, 36), rib(-452, 34, 31)];
  for (let i = 0; i < 11; i++) {
    const z = -449 + i * 21;
    const w = 32 - 1.5 * Math.sin(i * Math.PI / 10);
    ribs.push(rib(z, w - 5, 22), rib(z + 6, w - 5, 22), rib(z + 9, w, 28), rib(z + 18, w, 28));
  }
  ribs.push(rib(-218, 28, 23), rib(-211, 33, 30), rib(-201, 34, 31), rib(-187, 25, 19));
  m.use(NYLON);
  m.loft(ribs, { capStart: true, capEnd: true });
  m.mirror(() => {
    m.use(F.polymer);
    m.at([0.026, 0, 0], null, () => m.side(poly([[-0.472, -0.002], [-0.464, 0.022],
      [-0.439, 0.027], [-0.222, 0.027], [-0.19, 0.016], [-0.188, 0.002]], 0.005),
      0.012, { bevel: 0.002 }));
    m.use(F.rubber);
    m.at([0.032, 0.017, -0.331], null, () => m.side(slot(-0.103, 0, 0.103, 0, 0.004, 4), 0.002, { bevel: 0.0006 }));
    screwX(m, 0.034, -0.003, -0.462, 1, 0.004, PHOSPHATE);
  });
  m.use(BLUE);
  m.at([0, -0.034, -0.461], null, () => m.top(rect(-0.013, -0.009, 0.013, 0.008, 0.004), 0.009, { bevel: 0.001 }));
}

function tubeAndClamps(m: Mesher): void {
  m.at([0, TUBE, 0], null, () => {
    m.use(F.blued);
    m.lathe([[0.0144, REC_FRONT], [0.0144, -0.456], [0.019, -0.461], [0.019, -0.469],
      [0.0144, -0.472], [0.0144, -0.612]], 24);
    for (const extended of [false, true]) m.part(extended ? 'tubeExt' : 'tubeCap', [0, 0, 0], () => {
      const end = extended ? TUBE_EXT_END : TUBE_END;
      m.use(BLUE);
      if (extended) {
        m.lathe([[0.0144, -0.612], [0.0162, -0.614], [0.0162, -0.635],
          [0.0148, -0.638], [0.0148, -0.661], [0.0168, -0.664], [0.0168, -0.676],
          [0.0152, -0.68], [0.0152, end + 0.035], [0.014, end + 0.032], [0.014, end + 0.023]], 22, { chamfer: 0 });
        m.use(STAMPED);
        m.lathe([[0.0166, -0.667], [0.017, -0.668], [0.017, -0.672], [0.0166, -0.673]], 20);
        lockingRing(m, -0.624, 0.0173, 0.014, 20);
        m.use(PARK);
        m.at([0, 0, -0.648], null, () => {
          m.front(slot(0, 0, 0, BORE - TUBE, 0.018, 10), 0.013, { bevel: 0.0008 });
          m.mirror(() => screwX(m, 0.018, 0.017, 0, 1, 0.0033));
        });
      }
      m.use(F.steelDark);
      m.lathe([[0.0144, end + 0.023], [0.017, end + 0.021], [0.017, end + 0.005],
        [0.014, end + 0.001], [0.011, end], [0.009, end + 0.002], [0, end + 0.002]], 24);
      lockingRing(m, end + 0.013, 0.0182, 0.012, 20);
      m.at([0, 0, end + 0.002], [0, Math.PI, 0], () => screw(m, 0.004, BLUE));
    });
  });
  m.use(BLUE);
  m.at([0, 0, -0.585], null, () => {
    m.front(slot(0, TUBE, 0, BORE, 0.019, 12), 0.019, { bevel: 0.0012 });
    m.mirror(() => screwX(m, 0.019, 0.015, 0, 1, 0.0035));
    m.tube([[-0.01, -0.017, 0], [0.01, -0.017, 0], [0.014, -0.03, 0.004], [-0.014, -0.03, 0.004]],
      0.0015, { closed: true, samples: 16, seg: 7 });
  });
}

function buildBillhook(kit: Kit): { model: Model; dotLook: NonNullable<ViewDef['mods']>['billhookDot'] } {
  const m = kit.mesher();
  m.bevel = 0.0014;
  receiver(m);
  grip(m);
  stock(m);
  barrelAndShroud(m);
  forend(m);
  tubeAndClamps(m);
  const dotLook = reflex(m, RAIL_TOP, -0.048, 0.005, BLUE, F.steelDark);
  sideMount(m, [-0.035, 0.014, -0.595], false);
  sideMount(m, [0.035, 0.014, -0.595], true);
  m.part('bolt', [0.002, BORE - 0.001, -0.068], () => {
    m.use(F.steel);
    m.at([0.011, 0, 0], null, () => m.side(rect(-0.054, -0.018, 0.059, 0.016, 0.008), 0.012, { bevel: 0.002 }));
    m.use(F.steelDark);
    m.at([0.017, 0.006, 0], null, () => m.side(slot(-0.046, 0, 0.021, 0, 0.002), 0.001, { bevel: 0.0004 }));
    m.use(BLUE);
    m.tube([[0.014, 0, -0.018], [0.029, 0, -0.018], [0.038, 0, -0.012], [0.039, 0, -0.003]],
      0.005, { samples: 10, seg: 10 });
    m.at([0.039, 0, -0.006], null, () => m.lathe([[0, 0.009], [0.005, 0.009],
      [0.0072, 0.007], [0.0072, 0.004], [0.006, 0.003], [0.006, -0.005],
      [0.0072, -0.006], [0.0072, -0.009], [0.006, -0.011], [0, -0.011]], 16, { chamfer: 0 }));
  });

  // Curved steel trigger.
  m.part('trigger', [0, -0.02, -0.002], () => {
    m.use(F.steel);
    m.side(poly([
      [-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.01, 0.002],
      [0.0042, -0.022, 0.0015], [0.0008, -0.023, 0.001], [-0.0036, -0.011, 0.003],
    ], 0.001), 0.0065, { bevel: 0.0007 });
  });

  // 12-gauge shell carried by the off-hand during reload.
  m.part('shell', [0, -0.032, -0.105], () => { shell12(m); marks(m, 'Shell'); });

  const model = new Model(m, kit.mats, {
    glows: { sight: [0x9cff3a, 6], dot: OPTIC_GLOWS.dot, laser: LASER_GLOW, torch: TORCH },
    screens: { ammo: [240, 22] },
  });
  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  model.socket('eject', [REC_W + 0.004, BORE + 0.002, -0.068]);
  lamSocket(model);
  model.hand('gripR', [0.019, -0.064, 0.074], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.002, -0.026, -0.32]);
  model.hand('shellHold', [-0.017, 0.0, -0.03], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'shell');
  model.hand('boltHold', [0.034, -0.004, -0.018], [0, -0.9, 0.4], [-0.25, -0.35, -0.9], 'bolt');
  return { model, dotLook };
}

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a);
  a.glow('sight', 1);
  a.glow('dot', 1);
  a.glow('laser', 1);

  // Snappy semi-auto bolt reciprocation on every shot (fits cleanly inside the 0.26 s refire).
  let boltBack = a.sinceFire < 0.14 ? bump(a.sinceFire, 0, 0.12) : 0;

  // Crisp combat bring-up on draw with a quick charging-handle rack.
  if (a.draw < 1) {
    const down = 1 - outCubic(a.draw);
    a.gunP.y -= down * 0.075;
    a.gunR.x -= down * 0.34;
    boltBack = Math.max(boltBack, hold(a.draw, 0.35, 0.56, 0.62, 0.88));
  }

  P.shell!.visible = false;
  const p = a.reload;
  if (p >= 0) {
    // Clean, readable reload pose: slight lift and gentle tilt so the under-receiver loading port stays clear without awkward twisting.
    const dynamic = a.reloadShells > 0;
    const count = dynamic ? a.reloadShells : SHELLS.length;
    const fetch = dynamic ? a.reloadStep * 0.72 : FETCH;
    const presentIn = dynamic ? Math.min(0.06, a.reloadStart * 0.85) : 0.06;
    const presentEnd = dynamic ? a.reloadStart + count * a.reloadStep : 0.76;
    const presentOut = dynamic ? Math.min(1, presentEnd + (a.reloadFromEmpty ? 0.05 : Math.max(0.04, 1 - presentEnd))) : 0.85;
    const present = hold(p, 0, presentIn, presentEnd, presentOut);
    const pushOut = dynamic ? a.reloadStep * 0.18 : 0.045;
    const seatDur = dynamic ? a.reloadStep * 0.35 : 0.07;
    let seat = 0;
    let hand = 0;
    for (let i = 0; i < count; i++) {
      const at = dynamic ? a.reloadStart + (i + 0.72) * a.reloadStep : SHELLS[i]!;
      const k = seg(p, at - fetch, at);
      if (p > at - fetch && p < at + pushOut) {
        const pushEnd = dynamic ? pushOut * 0.25 : 0.01;
        P.shell!.visible = p < at + pushEnd;
        const u = inOut(k);
        const sh = P.shell!;
        sh.position.x += (1 - u) * -0.14;
        sh.position.y += (1 - u) * -0.26 - 0.012 * u;
        sh.position.z += (1 - u) * 0.1 + (p > at ? seg(p, at, at + pushEnd) * -0.048 : 0);
        sh.rotation.x += (1 - u) * 1.15;
        sh.rotation.y += (1 - u) * -0.4;
        hand = Math.max(hand, hold(p, at - fetch, at - fetch + fetch * 0.35, at + pushOut * 0.45, at + pushOut * 1.2));
      }
      seat = Math.max(seat, p >= at ? thud(seg(p, at, at + seatDur)) : 0);
    }
    a.gunR.z -= present * 0.34;
    a.gunR.x += present * 0.16 + seat * 0.02;
    a.gunR.y -= present * 0.06;
    a.gunP.x -= present * 0.022;
    a.gunP.y += present * 0.04 + seat * 0.005;
    a.gunP.z += present * 0.035;

    a.left.fingerRate = 44;
    a.left.to('shellHold', hand);
    a.left.shape(HANDS.pinch, hand);

    if (!dynamic || a.reloadFromEmpty) {
      // Final bolt-rack beat when loading from an empty chamber.
      const rackStart = dynamic ? presentEnd : 0.82;
      const rackSpan = 1 - rackStart;
      const rackEnd = dynamic ? Math.min(0.96, rackStart + rackSpan * 0.88) : 0.96;
      const rack = bump(p, rackStart, rackEnd);
      boltBack = Math.max(boltBack, rack);
      a.gunR.x -= rack * 0.035;
      a.gunP.z += rack * 0.012;

      const chargeHand = dynamic
        ? hold(p, Math.max(0, rackStart - 0.02), rackStart + rackSpan * 0.18, rackStart + rackSpan * 0.62, Math.min(0.98, rackStart + rackSpan * 0.92))
        : hold(p, 0.8, 0.85, 0.91, 0.97);
      if (chargeHand > 0.01) {
        a.right.to('boltHold', chargeHand);
        a.right.shape(HANDS.pinch, chargeHand);
      }
    }
  }

  P.bolt!.position.z += boltBack * BOLT_TRAVEL;
}

export function billhookDef(kit: Kit): ViewDef {
  const { model, dotLook } = buildBillhook(kit);
  return {
    id: 'billhook',
    model,
    irons: 'rearSight',
    pos: [0.145, -0.115, -0.39],
    rot: [0.03, 0.08, 0],
    // ADS irons: tall front sight post bead through the rear ghost ring.
    sight: [0, 0.0745, -0.618],
    rear: [0, 0.08, 0.036],
    relief: 0.78,
    recoil: { back: 0.056, lift: 0.012, pitch: 0.09, yaw: 0.012, roll: 0.024, omega: 33, zeta: 0.56 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.08,
    animate: clip,
    readout: a => drawCount(a, 'ammo', 2, a.magSize, '#ff8c2a'),
    mods: {
      billhookSlug: { part: 'slugWindow', also: 'slugShell' },
      billhookDragon: { part: 'dragonWindow', also: 'dragonShell' },
      billhookFlechette: { part: 'dartWindow', also: 'dartShell' },
      billhookDot: dotLook,
      billhookLam: { part: 'lam', laser: 'lam' },
      billhookLight: { part: 'light' },
      billhookTube: { part: 'tubeExt', hides: 'tubeCap' },
    },
  };
}
