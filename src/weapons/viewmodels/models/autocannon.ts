/**
 * Key 4's two guns. They share nothing on the outside any more (owner, 2026-11-14):
 *
 * - The autocannon is a shoulder-fired 20 mm-class cannon-rifle, 1.8 m of old heavy iron: a long riveted slab of a receiver
 *   running straight back into a flat skeleton stock, a clip of three big rounds standing in the top of it like a Bofors
 *   gun's, a telescopic sight on a bracket off the left flank, a stepped and banded barrel jacket, and a fat long-recoil
 *   barrel under a flat slotted box of a brake that slams back into the jacket through a coil spring and a buffer on
 *   every shot.
 * - The Sabot is a slim anti-armour sniper rifle: a narrow receiver, a long fluted barrel out of a free-float handguard,
 *   a long scope, and its fin-stabilised darts stacked in an open side magazine on the left.
 *
 * Origin at the top of the grip on both, so the right hand sits the same.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { circle, curve, ngon, poly, rect, slot, slotRow, type V2 } from '../kit/shapes';
import { coil, hexBolt, hexX, knurl, rail, rivet, screwX, screwY } from '../kit/details';
import { bump, hold, inCubic, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { drawCount, pullTrigger } from './common';
import { LASER_GLOW, SNIPER_LAM_RANGE, lamSocket, weaponLam } from './laser';

const AP_BLUE: Finish = { color: 0x1d4f93, rough: 0.42, metal: 0.1, wear: 0.9 };

// --- Rounds ---------------------------------------------------------------------------------------

/** A fin-stabilised dart in its sabot, lying along Z with its head at +Z. */
function dart(m: Mesher): void {
  m.use(F.brass);
  m.lathe([[0, 0.1, 0], [0.0165, 0.1], [0.0165, 0.094], [0.0148, 0.092], [0.015, 0.088], [0.0152, -0.012], [0.0128, -0.028], [0.0118, -0.03, 0]], 18, { chamfer: 0.0006 });
  m.use(AP_BLUE);
  m.lathe([[0.0118, -0.03, 0], [0.0118, -0.05], [0.0126, -0.052], [0.0126, -0.062], [0.0106, -0.066], [0.0062, -0.07, 0]], 18, { chamfer: 0.0004 });
  m.use({ color: 0x565a60, rough: 0.3, metal: 1, wear: 0.1 });
  m.lathe([[0.0046, -0.07, 0], [0.0046, -0.1], [0.0026, -0.116], [0, -0.122, 0]], 12, { chamfer: 0 });
  // Fins at the tail of the rod, where the sabot petals end.
  m.use({ color: 0x565a60, rough: 0.3, metal: 1, wear: 0.1 });
  for (let i = 0; i < 4; i++) m.at([0, 0, -0.074], [0, 0, (i * Math.PI) / 2 + Math.PI / 4], () => m.at([0.0068, 0, 0], null, () => m.box(0.005, 0.0009, 0.009, 0.0002)));
}

/** A high-explosive cannon round lying along Z with its head at +Z. */
function shell(m: Mesher): void {
  m.use(F.brass);
  m.lathe([[0, 0.1, 0], [0.0165, 0.1], [0.0165, 0.094], [0.0148, 0.092], [0.015, 0.088], [0.0152, -0.012], [0.0128, -0.028], [0.0118, -0.03, 0]], 18, { chamfer: 0.0006 });
  m.use({ color: 0x2d2f33, rough: 0.5, metal: 0.4, wear: 0.4 });
  m.lathe([[0.0118, -0.03, 0], [0.0118, -0.042], [0.0124, -0.044], [0.0124, -0.052], [0.0118, -0.054], [0.0112, -0.08], [0.0085, -0.098, 0]], 18, { chamfer: 0.0004 });
  m.use(F.yellow);
  m.lathe([[0.0085, -0.098, 0], [0.0055, -0.11], [0.0022, -0.119], [0, -0.12, 0]], 18, { chamfer: 0 });
}

/**
 * A flak round (the `autocannonFlak` mod), as `shell` lies: the same case, an olive body under a red driving band and a white
 * stripe, and a proximity fuze for a nose, a knurled steel collar, a black ogive ringed with its sensor window and an orange cap.
 */
function flakShell(m: Mesher): void {
  m.use(F.brass);
  m.lathe([[0, 0.1, 0], [0.0165, 0.1], [0.0165, 0.094], [0.0148, 0.092], [0.015, 0.088], [0.0152, -0.012], [0.0128, -0.028], [0.0118, -0.03, 0]], 18, { chamfer: 0.0006 });
  m.use(F.oliveDark);
  m.lathe([[0.0118, -0.03, 0], [0.0118, -0.04], [0.0116, -0.06], [0.0112, -0.068], [0.0108, -0.07, 0]], 18, { chamfer: 0.0004 });
  m.use(F.enamelRed);
  m.lathe([[0.0118, -0.04, 0], [0.0124, -0.0412], [0.0124, -0.0478], [0.0118, -0.049, 0]], 18, { chamfer: 0.0002 });
  m.use(F.white);
  m.lathe([[0.0117, -0.053, 0], [0.012, -0.0534], [0.012, -0.0556], [0.0117, -0.056, 0]], 18, { chamfer: 0 });
  m.at([0, 0, -0.0735], null, () => knurl(m, 0.0108, 0.007, F.steel, 18, 0.0004));
  m.use(F.black);
  m.lathe([[0.0102, -0.077, 0], [0.0098, -0.086], [0.0084, -0.096], [0.0062, -0.105], [0.0042, -0.111, 0]], 18, { chamfer: 0.0003 });
  m.use(F.steelDark);
  m.lathe([[0.0095, -0.0885, 0], [0.0099, -0.089], [0.0097, -0.0915], [0.009, -0.092, 0]], 18, { chamfer: 0 });
  m.use({ color: 0xff6a1a, rough: 0.35, metal: 0.1, wear: 0.2 });
  m.lathe([[0.0042, -0.111, 0], [0.0034, -0.116], [0.0016, -0.1195], [0, -0.1205, 0]], 18, { chamfer: 0 });
}

/** Pistol grip, trigger guard and the housing they hang from. Both guns, so the right hand sits the same on each. */
function lower(m: Mesher, grip: Finish = F.polymerStipple): void {
  m.use(F.parkerized);
  m.side(poly([[0.11, 0.006], [0.106, -0.012, 0.006], [0.088, -0.018, 0.006], [-0.05, -0.018, 0.006], [-0.056, 0.006]], 0.003), 0.052, { bevel: 0.002 });
  m.use(grip);
  const front = curve([[0.02, -0.016], [0.021, -0.04], [0.028, -0.062], [0.036, -0.084], [0.044, -0.116]], 4);
  const back = curve([[0.1, -0.116], [0.096, -0.082], [0.088, -0.048], [0.082, -0.016]], 4);
  m.side([...front, [0.046, -0.122], [0.098, -0.122], ...back], 0.033, { bevel: 0.0036, smooth: 50 });
  m.use(F.anodized);
  m.at([0, -0.1245, 0.073], null, () => m.box(0.034, 0.006, 0.058, 0.0014, 0.003));
  m.use(F.steelDark);
  m.side(poly([[-0.04, -0.016], [-0.044, -0.034, 0.006], [-0.026, -0.05, 0.008], [0.03, -0.05, 0.008], [0.05, -0.022, 0.004], [0.05, -0.016]], 0.002), 0.014, {
    bevel: 0.0013,
    holes: [poly([[-0.035, -0.018], [-0.037, -0.032, 0.005], [-0.023, -0.0445, 0.005], [0.022, -0.0445, 0.005], [0.041, -0.0215, 0.003], [0.042, -0.018]], 0.002)],
  });
  m.part('trigger', [0, -0.018, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0065, { bevel: 0.0007 });
  });
}

/** A readout angled up at the eye. */
function readout(m: Mesher, pos: readonly [number, number, number]): void {
  m.at(pos, [-Math.PI / 2 + 0.12, 0, 0], () => {
    m.use(F.polymer);
    m.prism(rect(-0.0185, -0.0345, 0.0185, 0.0345, 0.003), 0.003, { bevel: 0.0009 });
    m.use(F.black);
    m.at([0, 0, 0.0012], null, () => m.prism(rect(-0.016, -0.031, 0.016, 0.031, 0.0014), 0.001, { bevel: 0 }));
    m.at([0, 0, 0.002], [0, 0, Math.PI / 2], () => m.screen('ammo', 0.058, 0.029));
  });
}

// --- The autocannon -----------------------------------------------------------------------------

const C_BORE = 0.09;
/** Receiver top, front face and half width. */
const C_TOP = 0.168;
const C_FRONT = -0.3;
const C_HALF = 0.07;
/** The clip: rounds sit along Z, stacked upright, the bottom one half down in the well. */
const CLIP_Z = -0.07;
const CLIP_SCALE = 1.18;
const C_PITCH = 0.04;
const CLIP_ROUNDS = ['r0', 'r1', 'r2'] as const;
/** The same clip loaded with flak (the `autocannonFlak` mod's look): a set of its own, shown in the plain set's place. */
const FLAK_ROUNDS = ['f0', 'f1', 'f2'] as const;
/**
 * Stations along the barrel, measured forward (-Z) from the receiver's face, which is the `barrel` part's origin: the
 * trunnion block, the stepped jacket's mouth, the spring out of it to the barrel's collar, the yoke the barrel slides
 * through, and the joint where the standard brake or the long barrel goes on.
 */
const J_TRUNNION = -0.04;
const J_FRONT = -0.17;
const SPRING = 0.26;
const COLLAR = 0.03;
const Z_YOKE = -0.49;
const Z_SPLIT = -0.82;
/** How far the barrel runs back on a shot: the spring is squashed to 3 cm and the brake's collar stops at the yoke. */
const SLAM = 0.23;
/** The barrel: 7.6 cm across at the collar, 7.2 at the joint. */
const R_BARREL = 0.038;
const R_JOINT = 0.036;
/** The sight's axis off the left flank, the middle of its length, and its eyepiece. */
const SIGHT_X = -0.124;
const SIGHT_Y = 0.17;
const SIGHT_Z = 0.03;
const SIGHT_EYE = 0.195;

/** The jacket's sleeves: the barrel's steel, but it is the barrel inside that takes the heat of a shot. */
const JACKET: Finish = { ...F.barrel, heat: 0 };

/** A dome rivet on a flank facing +X or -X. */
function rivetX(m: Mesher, x: number, y: number, z: number, sign: 1 | -1, r = 0.0034, finish: Finish = F.steelDark): void {
  m.at([x, y, z], [0, (sign * Math.PI) / 2, 0], () => rivet(m, r, finish));
}

function cannonReceiver(m: Mesher): void {
  // A long slab-sided box, square at the nose so the trunnion block seats on its whole face.
  m.use(F.parkerized);
  m.side(poly([[0.226, -0.004], [0.232, 0.146, 0.008], [0.212, C_TOP, 0.01], [-0.288, C_TOP, 0.008], [C_FRONT, 0.156, 0.006], [C_FRONT, 0.012, 0.006], [-0.284, -0.004, 0.006]], 0.003), C_HALF * 2, { bevel: 0.0036 });

  // A slab of plate riveted down each flank. The right one is cut for the ejection port, the left for the charging handle's run.
  const armour = poly([[0.205, 0.012], [0.21, 0.14, 0.006], [0.196, 0.154, 0.006], [-0.262, 0.154, 0.005], [-0.286, 0.13, 0.005], [-0.286, 0.022, 0.005], [-0.27, 0.008, 0.005]], 0.0025);
  const vents = slotRow(-0.255, 0.108, -0.2, 0.108, 3, 0.05, 0.011, Math.PI / 2);
  m.use(F.anodized);
  m.at([C_HALF + 0.002, 0, 0], null, () => m.side(armour, 0.006, { bevel: 0.0014, holes: [rect(-0.06, 0.078, 0.07, 0.128, 0.006), ...vents] }));
  m.at([-C_HALF - 0.002, 0, 0], null, () => m.side(armour, 0.006, { bevel: 0.0014, holes: [slot(-0.178, 0.07, -0.018, 0.07, 0.0085, 4), ...vents] }));
  m.use(F.black);
  m.at([C_HALF + 0.0005, 0.103, 0.005], null, () => m.box(0.0012, 0.054, 0.134, 0));
  m.at([-C_HALF - 0.0005, 0.07, -0.098], null, () => m.box(0.0012, 0.02, 0.18, 0));
  m.mirror(() => m.at([C_HALF + 0.0005, 0.108, -0.2275], null, () => m.box(0.0012, 0.056, 0.072, 0)));
  // The bolt's flank in the port.
  m.use(F.steel);
  m.at([C_HALF - 0.001, 0.103, 0.03], null, () => m.box(0.004, 0.04, 0.066, 0.001));
  for (const s of [1, -1] as const) {
    const x = s * (C_HALF + 0.005);
    for (let i = 0; i < 12; i++) rivetX(m, x, 0.146, -0.25 + i * 0.04, s);
    for (let i = 0; i < 12; i++) rivetX(m, x, 0.02, -0.25 + i * 0.04, s);
    for (const y of [0.051, 0.083, 0.115]) rivetX(m, x, y, 0.198, s);
    for (const y of [0.05, 0.078]) rivetX(m, x, y, -0.276, s);
  }
  // A strap of heavier plate along the belly line, bolted through.
  m.use(F.steelDark);
  m.mirror(() => m.at([C_HALF + 0.006, 0.042, -0.05], null, () => m.side(poly([[-0.2, -0.009], [0.21, -0.009], [0.218, 0], [0.21, 0.009], [-0.2, 0.009], [-0.208, 0]], 0.002), 0.004, { bevel: 0.0012 })));
  m.mirror(() => {
    for (const z of [-0.24, -0.1, 0.04, 0.15]) hexX(m, C_HALF + 0.008, 0.042, z, 1, 0.0046);
  });
  m.at([-C_HALF - 0.0054, 0.074, 0.13], [0, -Math.PI / 2, 0], () => m.decal('cal30', 0.088, 0.0135, 0xc4c8cc));
  m.at([-C_HALF - 0.0054, 0.06, 0.11], [0, -Math.PI / 2, 0], () => m.decal('crucible', 0.12, 0.0155, 0x9aa0a6));
  m.at([-C_HALF - 0.0054, 0.09, 0.15], [0, -Math.PI / 2, 0], () => m.decal('hazard', 0.1, 0.013, 0xc9a227));

  // The well the clip stands in: a dark mouth in the top plate with a lip either side.
  m.use(F.black);
  m.at([0, C_TOP + 0.0004, CLIP_Z + 0.006], null, () => m.box(0.044, 0.001, 0.27, 0));
  m.use(F.steelDark);
  for (const s of [-1, 1]) {
    m.at([s * 0.029, C_TOP + 0.006, CLIP_Z + 0.006], null, () => m.box(0.01, 0.012, 0.28, 0.0016, 0.003));
  }
  // Rear and front posts of the hopper that guide a clip in from above.
  for (const z of [CLIP_Z + 0.142, CLIP_Z - 0.13]) {
    m.mirror(() => m.at([0.026, C_TOP + 0.03, z], null, () => m.box(0.008, 0.06, 0.012, 0.0014, 0.003)));
  }
  m.use(F.anodizedGrey);
  m.at([0, C_TOP + 0.003, 0.17], null, () => m.top(rect(-0.05, -0.045, 0.05, 0.045, 0.006), 0.006, { bevel: 0.0016 }));
  readout(m, [0.022, C_TOP + 0.0065, 0.17]);
  // A top cover ahead of the well, screwed down, so the roof is not one bare sheet.
  m.use(F.anodized);
  m.at([0, C_TOP + 0.002, -0.25], null, () => m.top(poly([[-0.056, -0.034], [0.056, -0.034], [0.056, 0.02], [0.04, 0.034], [-0.04, 0.034], [-0.056, 0.02]], 0.004), 0.005, { bevel: 0.0014 }));
  m.mirror(() => {
    screwY(m, 0.046, C_TOP + 0.0045, -0.274, 0.0032);
    screwY(m, 0.046, C_TOP + 0.0045, -0.24, 0.0032);
  });

  lower(m, F.walnut);
  // Escutcheons and screws through the wooden grip.
  m.mirror(() => {
    for (const [y, z] of [[-0.05, 0.058], [-0.096, 0.072]] as const) {
      m.use(F.steelDark);
      m.at([0.0166, y, z], [0, Math.PI / 2, 0], () => m.cyl(0.0052, 0.0012, 14, 0.0003));
      screwX(m, 0.0172, y, z, 1, 0.0028, F.steel);
    }
  });

  cannonStock(m);

  // Fore grip on the receiver's belly, on the block the buffer runs back into.
  m.use(F.parkerized);
  m.at([0, -0.011, -0.24], null, () => m.box(0.058, 0.018, 0.118, 0.0024, 0.004));
  m.use(F.steelDark);
  m.at([0, -0.024, -0.24], null, () => m.box(0.042, 0.01, 0.064, 0.002, 0.004));
  m.use(F.walnut);
  m.at([0, -0.03, -0.24], null, () => {
    const f = curve([[-0.022, 0], [-0.026, -0.03], [-0.027, -0.06], [-0.022, -0.104]], 4);
    const b = curve([[0.026, -0.104], [0.028, -0.06], [0.026, -0.03], [0.022, 0]], 4);
    m.side([...f, ...b], 0.036, { bevel: 0.0036, smooth: 50 });
  });
  m.use(F.steelDark);
  m.at([0, -0.137, -0.24], null, () => m.box(0.038, 0.006, 0.054, 0.0014, 0.003));

  cannonJacket(m);
  cannonCradle(m);
}

/** A flat angular skeleton stock straight off the back of the receiver, its top in line with the receiver's. */
function cannonStock(m: Mesher): void {
  // The receiver's back plate.
  m.use(F.anodized);
  m.at([0, 0.075, 0.243], null, () => m.front(poly([[-0.058, -0.079], [0.058, -0.079], [0.066, -0.064], [0.066, 0.07], [0.054, 0.088], [-0.054, 0.088], [-0.066, 0.07], [-0.066, -0.064]], 0.004), 0.03, { bevel: 0.0026 }));
  m.mirror(() => {
    for (const y of [0.03, 0.12]) m.at([0.05, y, 0.2585], null, () => hexBolt(m, 0.0052));
  });
  m.use(F.parkerized);
  m.side(poly([[0.25, 0.15], [0.5, 0.15, 0.008], [0.522, 0.128, 0.008], [0.522, -0.07, 0.01], [0.486, -0.082, 0.01], [0.4, 0.0, 0.014], [0.25, 0.012]], 0.004), 0.034, {
    bevel: 0.003,
    holes: [
      poly([[0.276, 0.122], [0.394, 0.122, 0.008], [0.394, 0.04, 0.008], [0.276, 0.04]], 0.006),
      poly([[0.42, 0.122], [0.498, 0.122, 0.008], [0.498, -0.044, 0.008], [0.476, -0.05, 0.008], [0.42, 0.008, 0.008]], 0.006),
    ],
  });
  // A flange along its top for the cheek, with a pad, and one down the web between the windows.
  m.use(F.steelDark);
  m.at([0, 0.151, 0.38], null, () => m.box(0.05, 0.012, 0.25, 0.003, 0.005));
  m.at([0, 0.066, 0.407], null, () => m.box(0.044, 0.15, 0.012, 0.003, 0.004));
  m.use(F.leatherGrey);
  m.at([0, 0.161, 0.365], null, () => m.box(0.044, 0.012, 0.15, 0.004, 0.006));
  m.mirror(() => {
    for (const [y, z] of [[0.136, 0.262], [0.026, 0.262], [0.136, 0.508], [-0.064, 0.504]] as const) rivetX(m, 0.017, y, z, 1, 0.0036);
  });
  // Butt plate and the pad that goes into the shoulder.
  m.use(F.steelDark);
  m.at([0, 0.03, 0.528], null, () => m.front(poly([[-0.03, -0.116], [0.03, -0.116], [0.037, -0.1], [0.037, 0.116], [0.03, 0.13], [-0.03, 0.13], [-0.037, 0.116], [-0.037, -0.1]], 0.004), 0.012, { bevel: 0.002 }));
  m.use(F.rubber);
  m.at([0, 0.03, 0.549], null, () => m.front(rect(-0.035, -0.114, 0.035, 0.128, 0.014), 0.03, { bevel: 0.006 }));
}

/**
 * The barrel jacket on the receiver's face: an octagonal trunnion block, then turned collars of different diameters stepping
 * down to the mouth the spring and the barrel run into. It is fixed; the barrel slides in it.
 */
function cannonJacket(m: Mesher): void {
  m.at([0, C_BORE, C_FRONT], null, () => {
    m.use(F.parkerized);
    m.at([0, 0, J_TRUNNION / 2], null, () => m.front(ngon(0, 0, 0.0745, 8, Math.PI / 8), -J_TRUNNION, { bevel: 0.003 }));
    m.mirror(() => hexX(m, 0.0688, 0, J_TRUNNION / 2, 1, 0.0058));
    m.at([0, 0.0688, J_TRUNNION / 2], [-Math.PI / 2, 0, 0], () => hexBolt(m, 0.0058));
    // Base collar, 13.6 cm across.
    m.use(F.steelDark);
    m.lathe([[0.05, J_TRUNNION, 0], [0.068, J_TRUNNION], [0.068, -0.058], [0.064, -0.062], [0.05, -0.062, 0]], 32, { chamfer: 0.0016 });
    m.use(JACKET);
    m.lathe([[0.05, -0.062, 0], [0.062, -0.062], [0.062, -0.082], [0.05, -0.082, 0]], 32, { chamfer: 0.0012 });
    // A knurled band the jacket is turned off by.
    m.use(F.steel);
    m.lathe([[0.05, -0.082, 0], [0.0636, -0.082], [0.0636, -0.112], [0.05, -0.112, 0]], 32, { chamfer: 0.0006 });
    m.at([0, 0, -0.097], null, () => knurl(m, 0.065, 0.0296, F.steel, 30, 0.0012));
    m.use(JACKET);
    m.lathe([[0.05, -0.112, 0], [0.058, -0.112], [0.058, -0.128], [0.05, -0.128, 0]], 32, { chamfer: 0.0012 });
    m.use(F.copper);
    m.lathe([[0.05, -0.128, 0], [0.061, -0.128], [0.061, -0.135], [0.05, -0.135, 0]], 32, { chamfer: 0.0008 });
    // The mouth: a sleeve with a lip, open to the spring.
    m.use(F.steelDark);
    m.lathe([[0.05, -0.135, 0], [0.0545, -0.135], [0.0545, -0.156], [0.058, -0.158], [0.058, J_FRONT], [0.051, J_FRONT], [0.051, J_FRONT + 0.012, 0]], 32, { chamfer: 0.001 });
    m.use(F.black);
    m.at([0, 0, J_FRONT + 0.012], null, () => m.cyl(0.051, 0.001, 28, 0));
  });
}

/**
 * The cradle under the barrel: two slotted rails off the receiver with a tray between them, the buffer cylinder at their
 * back, the yoke the barrel slides through at their front, and a bipod folded back along them.
 */
function cannonCradle(m: Mesher): void {
  m.at([0, 0, C_FRONT], null, () => {
    const railProf = poly([[0.0, -0.016], [0.0, 0.028], [-0.45, 0.028, 0.004], [-0.474, 0.05, 0.004], [-0.506, 0.05, 0.004], [-0.506, -0.016, 0.004]], 0.003);
    m.use(F.parkerized);
    m.mirror(() => m.at([0.054, 0, 0], null, () => m.side(railProf, 0.011, { bevel: 0.002, holes: slotRow(-0.07, 0.006, -0.41, 0.006, 6, 0.04, 0.015, 0) })));
    m.use(F.anodized);
    m.at([0, -0.014, -0.255], null, () => m.top(rect(-0.052, -0.25, 0.052, 0.25, 0.004), 0.005, { bevel: 0.0014, holes: slotRow(0, -0.2, 0, 0.14, 5, 0.05, 0.036, Math.PI / 2) }));
    m.mirror(() => {
      for (let i = 0; i < 7; i++) rivetX(m, 0.0595, -0.008, -0.035 - i * 0.064, 1, 0.003);
    });
    // Buffer: the cylinder the barrel's rod runs back into, with a gland at its mouth.
    m.at([0, C_BORE - 0.088, 0], null, () => {
      m.use(F.steelDark);
      m.lathe([[0.0165, 0.01, 0], [0.0165, -0.184], [0.0195, -0.186], [0.0195, -0.2], [0.0095, -0.2, 0]], 22, { chamfer: 0.001 });
      m.use(F.steel);
      m.lathe([[0.0165, -0.03, 0], [0.018, -0.031], [0.018, -0.039], [0.0165, -0.04, 0]], 22, { chamfer: 0.0004 });
    });
    // Yoke: the bearing the barrel slides through, capped and bolted.
    m.use(F.anodized);
    m.at([0, C_BORE, Z_YOKE], null, () => m.front(poly([[-0.062, -0.106], [0.062, -0.106], [0.062, 0.018, 0.01], [0.036, 0.057, 0.012], [-0.036, 0.057, 0.012], [-0.062, 0.018, 0.01]], 0.004), 0.03, { bevel: 0.0026, holes: [circle(0, 0, 0.0405, 30)] }));
    m.use(F.chrome);
    m.at([0, C_BORE, Z_YOKE], null, () => m.lathe([[0.0385, 0.016, 0], [0.0425, 0.016], [0.0425, -0.016], [0.0385, -0.016, 0]], 30, { chamfer: 0.0006 }));
    m.mirror(() => {
      m.at([0.05, C_BORE - 0.04, Z_YOKE - 0.015], [0, Math.PI, 0], () => hexBolt(m, 0.0048));
      m.at([0.05, C_BORE - 0.085, Z_YOKE - 0.015], [0, Math.PI, 0], () => hexBolt(m, 0.0048));
      m.at([0.05, C_BORE - 0.04, Z_YOKE + 0.015], null, () => hexBolt(m, 0.0048));
    });
    // Bipod: a hinge block under the tray behind the yoke, the legs folded back under the rails.
    const zHinge = Z_YOKE + 0.03;
    m.use(F.steelDark);
    m.at([0, -0.027, zHinge], null, () => m.box(0.096, 0.02, 0.04, 0.003, 0.005));
    m.mirror(() => m.at([0.038, -0.036, zHinge], null, () => {
      m.use(F.steel);
      m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.026, 12));
      m.use(F.parkerized);
      m.lathe([[0, 0.19, 0], [0.0095, 0.19], [0.0095, 0.008], [0.006, 0.0, 0]], 16, { chamfer: 0.0008 });
      m.use(F.steelDark);
      m.lathe([[0.0065, 0.21, 0], [0.011, 0.208], [0.0118, 0.203], [0.0118, 0.192], [0.0095, 0.186, 0]], 16, { chamfer: 0.0008 });
      m.use(F.steel);
      m.lathe([[0.0065, 0.318, 0], [0.0065, 0.2, 0]], 14);
      // A spade foot.
      m.use(F.steelDark);
      m.lathe([[0, 0.336, 0], [0.014, 0.336], [0.016, 0.33], [0.016, 0.322], [0.0065, 0.314, 0]], 16, { chamfer: 0.0008 });
    }));
  });
}

/** Port to port along a brake. */
const BRAKE_PITCH = 0.034;

/**
 * The flat muzzle brake: a slotted brick, wider than tall, with a row of rectangular ports through it from side to side and
 * a plate riveted over its top and bottom. `z0` is the barrel's end it clamps to; returns the muzzle's Z.
 */
function boxBrake(m: Mesher, z0: number, ports: number): number {
  const pitch = BRAKE_PITCH;
  const half = 0.038;
  const width = 0.18;
  const cut = 0.013;
  const zb0 = z0 - 0.024;
  const zb1 = zb0 - 0.056 - (ports - 1) * pitch;
  // The collar it clamps on by, and a jam ring.
  m.use(F.barrelBlack);
  m.lathe([[R_JOINT, z0 + 0.004, 0], [0.046, z0], [0.046, z0 - 0.02], [0.04, z0 - 0.026], [R_JOINT, z0 - 0.026, 0]], 28, { chamfer: 0.0012 });
  m.use(F.steel);
  m.lathe([[0.046, z0 - 0.006, 0], [0.0476, z0 - 0.007], [0.0476, z0 - 0.013], [0.046, z0 - 0.014, 0]], 28, { chamfer: 0.0004 });
  // The brick, its corners cut off, the ports through it.
  const holes: V2[][] = [];
  for (let i = 0; i < ports; i++) {
    const zc = zb0 - 0.028 - i * pitch;
    holes.push(rect(zc - 0.0095, -0.023, zc + 0.0095, 0.023, 0.003));
  }
  m.use(F.barrelBlack);
  m.side(poly([[zb0, -half + cut], [zb0, half - cut], [zb0 - cut, half], [zb1 + cut, half], [zb1, half - cut], [zb1, -half + cut], [zb1 + cut, -half], [zb0 - cut, -half]], 0.002), width, { bevel: 0.0035, holes });
  // Cover plates, corners clipped, riveted over every baffle.
  const hw = width / 2 - 0.012;
  const zp0 = zb0 - cut - 0.002;
  const zp1 = zb1 + cut + 0.002;
  const plate = poly([[-hw + 0.014, zp0], [hw - 0.014, zp0], [hw, zp0 - 0.014], [hw, zp1 + 0.014], [hw - 0.014, zp1], [-hw + 0.014, zp1], [-hw, zp1 + 0.014], [-hw, zp0 - 0.014]], 0.003);
  m.use(F.parkerized);
  for (const s of [1, -1]) m.at([0, s * (half + 0.003), 0], null, () => m.top(plate, 0.008, { bevel: 0.002 }));
  m.mirror(() => {
    for (let i = 0; i <= ports; i++) {
      const zr = zb0 - 0.028 + pitch / 2 - i * pitch;
      if (zr > zp0 - 0.006 || zr < zp1 + 0.006) continue;
      m.at([hw - 0.016, half + 0.007, zr], [-Math.PI / 2, 0, 0], () => rivet(m, 0.0036, F.steel));
      m.at([hw - 0.016, -half - 0.007, zr], [Math.PI / 2, 0, 0], () => rivet(m, 0.0036, F.steel));
    }
  });
  // A stiffening rib down the middle of each plate.
  m.use(F.steelDark);
  for (const s of [1, -1]) {
    m.at([0, s * (half + 0.0085), (zp0 + zp1) / 2], null, () => m.box(0.024, 0.005, zp0 - zp1 - 0.03, 0.0016, 0.003));
  }
  // The bore's sleeve through the chambers, dark behind the ports, and a short crown out of the front face.
  m.use(F.black);
  m.at([0, 0, (zb0 + zb1) / 2], null, () => m.lathe([[0.027, (zb0 - zb1) / 2 - 0.002, 0], [0.027, -(zb0 - zb1) / 2 + 0.002, 0]], 20));
  m.use(F.barrelBlack);
  m.lathe([[0.03, zb1 + 0.002, 0], [0.039, zb1 - 0.002], [0.039, zb1 - 0.016], [0.035, zb1 - 0.021], [0.027, zb1 - 0.021, 0]], 28, { chamfer: 0.0012 });
  m.use(F.black);
  m.lathe([[0.0268, zb1 - 0.0208, 0], [0.0262, zb1 + 0.018, 0], [0, zb1 + 0.04, 0]], 20);
  return zb1 - 0.021;
}

/** Where `boxBrake` puts the muzzle for a barrel that ends at `z0`. */
const brakeMuzzle = (z0: number, ports: number) => z0 - 0.024 - 0.056 - (ports - 1) * BRAKE_PITCH - 0.021;
/** The standard five-port brake. */
const STD_PORTS = 5;
/** The long barrel's joint to its seven-port brake. */
const LONG_PORTS = 7;
const Z_LONG = -1.03;

/** The barrel's own part: everything on it rides back into the jacket on a shot. */
function cannonBarrel(m: Mesher): void {
  const zCollar = J_FRONT - SPRING - COLLAR / 2;
  m.part('barrel', [0, C_BORE, C_FRONT], () => {
    m.use(F.barrel);
    m.lathe([[R_BARREL, 0.12, 0], [R_BARREL, zCollar - 0.03], [R_JOINT, Z_SPLIT, 0]], 30);
    // Collar the spring bears on, with a lug down to the buffer rod, and a jam nut ahead of it.
    m.use(F.steelDark);
    m.at([0, 0, zCollar], null, () => {
      m.lathe([[R_BARREL, COLLAR / 2, 0], [0.054, COLLAR / 2], [0.058, COLLAR / 2 - 0.004], [0.058, -COLLAR / 2 + 0.006], [0.05, -COLLAR / 2], [R_BARREL, -COLLAR / 2, 0]], 30, { chamfer: 0.001 });
      m.at([0, -0.075, 0], null, () => m.box(0.032, 0.052, 0.024, 0.002, 0.004));
    });
    m.use(F.steel);
    m.at([0, 0, zCollar - COLLAR / 2 - 0.007], null, () => m.front(ngon(0, 0, 0.049, 6), 0.012, { bevel: 0.0016, holes: [circle(0, 0, R_BARREL - 0.0004, 26)] }));
    m.use(F.chrome);
    m.at([0, -0.088, zCollar + 0.1225], null, () => m.cyl(0.008, 0.245, 16));
    // A paint band on the barrel's run, flush, so the eye can read how far it has come back.
    m.use(F.white);
    m.lathe([[0.0368, -0.66, 0], [0.0372, -0.6605], [0.03715, -0.6695], [0.0367, -0.67, 0]], 30, { chamfer: 0 });

    // The standard brake. Its own part so `autocannonBarrel` hides it cleanly.
    m.part('stdBrake', [0, 0, 0], () => {
      boxBrake(m, Z_SPLIT, STD_PORTS);
    });

    cannonLongBarrel(m);
  });
  // The spring between the jacket's mouth and the collar. Its own part, pivoted at the mouth, so the clip can squash it as
  // the barrel comes back.
  m.part('spring', [0, C_BORE, C_FRONT + J_FRONT], () => m.at([0, 0, -SPRING / 2 + 0.006], null, () => coil(m, 0.0462, 0.0042, SPRING + 0.012, 11, F.steel)));
}

/**
 * The `autocannonBarrel` mod: a heavy barrel extension on an octagonal quick-change collar at the joint, deep flutes down
 * its run, a clamped sleeve at its middle, and a longer seven-port flat brake. It rides inside `barrel`, and its joint is
 * ahead of the yoke by the whole of the barrel's travel, so it recoils clean of the cradle.
 */
function cannonLongBarrel(m: Mesher): void {
  m.part('longBarrel', [0, 0, 0], () => {
    // Chrome witness ring and the octagonal locking collar at the joint.
    m.use(F.chrome);
    m.lathe([[R_JOINT, Z_SPLIT + 0.004, 0], [0.039, Z_SPLIT + 0.002], [0.039, Z_SPLIT - 0.003], [R_JOINT, Z_SPLIT - 0.005, 0]], 28, { chamfer: 0.0004 });
    m.use(F.steelDark);
    m.at([0, 0, Z_SPLIT - 0.02], null, () => m.front(ngon(0, 0, 0.052, 8, Math.PI / 8), 0.03, { bevel: 0.0026, holes: [circle(0, 0, 0.035, 24)] }));
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      m.at([0, 0, Z_SPLIT - 0.02], [0, 0, a], () => hexX(m, 0.048, 0, 0, 1, 0.004, F.steel));
    }
    m.use(F.parkerized);
    m.lathe([[R_JOINT, Z_SPLIT - 0.035, 0], [0.046, Z_SPLIT - 0.037], [0.046, Z_SPLIT - 0.052], [0.04, Z_SPLIT - 0.06], [R_JOINT, Z_SPLIT - 0.06, 0]], 28, { chamfer: 0.001 });
    m.at([0, 0, Z_SPLIT - 0.0445], null, () => knurl(m, 0.0466, 0.013, F.steel, 28, 0.0009));

    // The run: eight deep flutes with machined runouts.
    const zFlute0 = Z_SPLIT - 0.058;
    const zFlute1 = Z_LONG + 0.002;
    const flutes = 8;
    m.use(F.barrel);
    m.surface(flutes * 8, 28, (u, v, out) => {
      const a = u * Math.PI * 2;
      const runout = Math.min(1, v / 0.1, (1 - v) / 0.1);
      const cut = Math.max(0, (Math.cos(a * flutes) - 0.12) / 0.88);
      const r = 0.0375 - v * 0.0015 - 0.0052 * Math.sqrt(cut) * runout;
      out.set(Math.cos(a) * r, Math.sin(a) * r, zFlute0 + v * (zFlute1 - zFlute0));
    }, {
      wrapU: true,
      flip: true,
      edge: (u, v) => {
        const runout = Math.min(1, v / 0.1, (1 - v) / 0.1);
        const crest = Math.max(0, -Math.cos(u * Math.PI * 2 * flutes));
        return crest > 0.7 ? 0.55 * runout : 0;
      },
    });

    // A clamped sleeve at the middle of the run, steel rings either side.
    const zMid = (zFlute0 + zFlute1) / 2;
    m.use(F.parkerized);
    m.at([0, 0, zMid], null, () => m.front(ngon(0, 0, 0.0445, 8, Math.PI / 8), 0.034, { bevel: 0.0022, holes: [circle(0, 0, 0.033, 24)] }));
    m.use(F.steel);
    for (const dz of [0.02, -0.02]) {
      m.at([0, 0, zMid + dz], null, () => m.lathe([[0.033, 0.0045, 0], [0.042, 0.0038], [0.042, -0.0038], [0.033, -0.0045, 0]], 26, { chamfer: 0.0007 }));
    }
    m.mirror(() => hexX(m, 0.041, 0, zMid, 1, 0.0038));

    boxBrake(m, Z_LONG, LONG_PORTS);
  });
}

/**
 * A telescopic sight on a bracket off the left flank, the eye's side of a gun carried on the right, so the clip and the
 * barrel's run stay in view: a plate bolted to the flank and two arms out and up to the rings. It was on the right flank
 * until 2026-11-16 (owner), and a short ranging tube on a block until 2026-12-03.
 */
function cannonSight(m: Mesher): void {
  // The plate on the flank.
  m.use(F.steelDark);
  m.at([-(C_HALF + 0.008), 0.118, SIGHT_Z], null, () => m.side(poly([[-0.1, -0.022], [0.1, -0.022], [0.112, -0.01], [0.112, 0.022], [-0.112, 0.022], [-0.112, -0.01]], 0.004), 0.008, { bevel: 0.0018 }));
  for (const dz of [-0.096, -0.03, 0.03, 0.096]) hexX(m, -(C_HALF + 0.012), 0.108, SIGHT_Z + dz, -1, 0.0046, F.steel);
  // The arms, each ending in the ring it clamps the tube with.
  const arm = poly([[-0.079, 0.1], [-0.096, 0.1, 0.004], [-0.152, 0.152, 0.006], [-0.152, 0.186, 0.006], [-0.14, 0.2, 0.004], [-0.108, 0.2, 0.004], [-0.096, 0.186, 0.004], [-0.079, 0.14, 0.003]], 0.003);
  for (const dz of [-0.06, 0.06]) {
    m.use(F.anodized);
    m.at([0, 0, SIGHT_Z + dz], null, () => m.front(arm, 0.022, { bevel: 0.002, holes: [circle(SIGHT_X, SIGHT_Y, 0.0194, 26)] }));
    screwY(m, -0.142, 0.2, SIGHT_Z + dz, 0.003, F.steel);
    screwY(m, -0.106, 0.2, SIGHT_Z + dz, 0.003, F.steel);
    // The split line of the ring's cap.
    m.use(F.black);
    m.at([-0.1525, SIGHT_Y, SIGHT_Z + dz], null, () => m.box(0.0008, 0.0016, 0.0224, 0));
  }
  m.at([SIGHT_X, SIGHT_Y, SIGHT_Z], null, () => {
    // Eyepiece, a 38 mm tube, and the objective's bell with its hood.
    m.use(F.anodized);
    m.lathe([[0.02, 0.15, 0], [0.0262, 0.146], [0.0262, 0.102], [0.0236, 0.094], [0.0236, 0.084], [0.0192, 0.076], [0.0192, -0.086], [0.03, -0.116], [0.031, -0.186], [0.029, -0.19], [0.0282, -0.19, 0]], 30, { chamfer: 0.0012, smooth: 24 });
    m.at([0, 0, 0.123], null, () => knurl(m, 0.0274, 0.016, F.steelDark, 30, 0.0008));
    m.use(F.rubber);
    m.lathe([[0.0245, 0.166, 0], [0.027, 0.166], [0.0278, 0.152], [0.0262, 0.14], [0.02, 0.14, 0]], 24);
    m.use(F.black);
    m.at([0, 0, 0.15], null, () => m.cyl(0.02, 0.001, 22, 0));
    m.at([0, 0, -0.184], null, () => m.cyl(0.0284, 0.001, 24, 0));
    m.glass(() => m.at([0, 0, -0.185], null, () => m.cyl(0.0282, 0.0006, 24, 0)));
    // Its reticle in miniature: three thick posts and a chevron.
    m.glow('scope', () => m.at([0, 0, 0.1505], null, () => {
      m.prism(rect(-0.0155, -0.001, -0.005, 0.001, 0), 0.0002, { bevel: 0 });
      m.prism(rect(0.005, -0.001, 0.0155, 0.001, 0), 0.0002, { bevel: 0 });
      m.prism(rect(-0.001, -0.0155, 0.001, -0.005, 0), 0.0002, { bevel: 0 });
      for (const s of [-1, 1]) m.at([s * 0.0023, -0.0023, 0], [0, 0, s * 0.8], () => m.prism(rect(-0.0032, -0.00055, 0.0032, 0.00055, 0), 0.0002, { bevel: 0 }));
    }));
    // The saddle and its drums: elevation on top (the gun lobs, so range is what gets set), windage outboard.
    m.use(F.anodized);
    m.box(0.043, 0.043, 0.036, 0.004, 0.009);
    m.at([0, 0.03, 0], [Math.PI / 2, 0, 0], () => { knurl(m, 0.0145, 0.014, F.steelDark, 26, 0.0008); m.use(F.red); m.at([0, 0, -0.008], null, () => m.cyl(0.015, 0.002, 22)); });
    m.at([-0.03, 0, 0], [0, Math.PI / 2, 0], () => { knurl(m, 0.012, 0.012, F.steelDark, 24, 0.0007); m.use(F.steel); m.at([0, 0, -0.007], null, () => m.cyl(0.0125, 0.002, 20)); });
  });
}

function cannonClip(m: Mesher): void {
  m.part('clip', [0, C_TOP, CLIP_Z], () => {
    m.part('heRounds', [0, 0, 0], () => {
      for (let i = 0; i < CLIP_ROUNDS.length; i++) m.part(CLIP_ROUNDS[i]!, [0, i * C_PITCH, 0.012], () => m.scaled(CLIP_SCALE, () => shell(m)));
    });
    m.part('flakRounds', [0, 0, 0], () => {
      for (let i = 0; i < FLAK_ROUNDS.length; i++) m.part(FLAK_ROUNDS[i]!, [0, i * C_PITCH, 0.012], () => m.scaled(CLIP_SCALE, () => flakShell(m)));
    });
    // Charger: a spine behind the case heads, sprung cheeks with windows either side, a bar to lift it by.
    const top = (CLIP_ROUNDS.length - 1) * C_PITCH + 0.026;
    m.use(F.steelDark);
    m.at([0, top / 2 - 0.004, 0.142], null, () => m.box(0.036, top + 0.012, 0.006, 0.0014, 0.003));
    const cheek = rect(0.02, -0.004, 0.135, top - 0.006, 0.006);
    const windows = [rect(0.035, 0.012, 0.12, top - 0.02, 0.005)];
    m.mirror(() => m.at([0.0215, 0, 0], null, () => m.side(cheek, 0.0024, { bevel: 0.0008, holes: windows })));
    m.use(F.red);
    m.at([0, top + 0.004, 0.09], null, () => m.box(0.046, 0.009, 0.1, 0.002, 0.004));
    m.use(F.steelDark);
    m.mirror(() => m.at([0.0215, top - 0.002, 0.09], null, () => m.box(0.003, 0.012, 0.06, 0.0008)));
  });
}

function cannonCharge(m: Mesher): void {
  m.part('charge', [-C_HALF - 0.004, 0.07, -0.16], () => {
    m.use(F.steelDark);
    m.at([0.002, 0, 0], null, () => m.box(0.01, 0.01, 0.03, 0.0014));
    m.at([-0.016, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.026, 12));
    m.use(F.red);
    m.at([-0.034, 0, 0], null, () => m.box(0.014, 0.014, 0.05, 0.003, 0.005));
  });
}

function buildCannon(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0018;
  cannonReceiver(m);
  cannonBarrel(m);
  cannonSight(m);
  cannonClip(m);
  cannonCharge(m);
  const model = new Model(m, kit.mats, {
    glows: { scope: [0xff3a22, 2.4] },
    screens: { ammo: [176, 88] },
  });
  model.socket('muzzle', [0, C_BORE, C_FRONT + brakeMuzzle(Z_SPLIT, STD_PORTS)]);
  model.socket('muzzleLong', [0, C_BORE, C_FRONT + brakeMuzzle(Z_LONG, LONG_PORTS)]);
  model.socket('eject', [C_HALF, 0.1, 0.0]);
  model.hand('gripR', [0.018, -0.056, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.foregrip('gripL', [-0.02, -0.088, -0.24]);
  // Over the clip's bar from above, fingers down its far side.
  model.hand('clipHold', [-0.012, (CLIP_ROUNDS.length - 1) * C_PITCH + 0.04, 0.09], [-0.85, -0.33, -0.2], [0.35, -0.5, -0.8], 'clip');
  model.hand('chargeHold', [-0.04, 0, 0.012], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'charge');
  return model;
}

/**
 * Where the barrel is in its long recoil, 0 home to 1 right back, `t` seconds after the shot. It is driven back in 0.014 s
 * (inside the first frame), rebounds 9 % off the buffer, hangs there to 0.1 s, and the spring runs it home ever faster to
 * hit battery at 0.27 s, where it overshoots 6 % forward, bounces once and is still by 0.36 s; the gun fires every 0.45 s.
 */
export function cannonSlam(t: number): number {
  if (t < 0) return 0;
  if (t < 0.014) return outQuad(t / 0.014);
  if (t < 0.1) return 1 - 0.09 * bump(t, 0.014, 0.1);
  if (t < 0.27) return 1 - inCubic(seg(t, 0.1, 0.27));
  if (t < 0.36) {
    const u = seg(t, 0.27, 0.36);
    return -0.06 * Math.sin(u * Math.PI * 3) * (1 - u) ** 2;
  }
  return 0;
}

/**
 * The shot's blow through the whole gun, on top of the rig's recoil spring: `cannonHit` is the shove (full inside the first
 * frame, then gone by about 0.35 s), `cannonShudder` a hard 22 Hz judder that dies in about 0.2 s. Both are 0 by 0.4 s.
 */
export function cannonHit(t: number): number {
  if (t < 0 || t >= 0.4) return 0;
  return t < 0.012 ? outQuad(t / 0.012) : Math.exp(-(t - 0.012) * 16);
}
export function cannonShudder(t: number, hz = 22): number {
  if (t < 0 || t >= 0.24) return 0;
  return Math.exp(-t * 20) * Math.sin(t * Math.PI * 2 * hz) * (1 - seg(t, 0.18, 0.24));
}

/**
 * Long recoil, and a cannon going off at the shoulder: the barrel is back in the jacket within a frame of the shot, hangs on
 * the buffer, and the spring slams it home; the whole gun is shoved back and up, judders, and takes both of the barrel's
 * stops. Only shoves, climbs and up-down or side judder: no roll and no twist.
 */
function cannonAnim(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.08);
  const t = a.sinceFire;
  const kick = cannonSlam(t);
  P.barrel!.position.z += kick * SLAM;
  P.spring!.scale.z *= (SPRING - kick * SLAM) / SPRING;
  const k = a.strength;
  // The blow: 3 cm more into the shoulder and 0.05 rad of climb on the rig's spring, then a hard judder up-down and sideways.
  const hit = cannonHit(t) * k;
  const judder = cannonShudder(t) * k;
  a.gunP.z += hit * 0.03;
  a.gunP.y += hit * 0.01 + judder * 0.01;
  a.gunR.x += hit * 0.05 + judder * 0.018;
  a.gunP.x += cannonShudder(t, 27) * k * 0.005;
  // The gun takes the barrel's two stops: back onto the buffer, and forward into battery with a heavier thud and a last tremor.
  const home = bump(t, 0.27, 0.33);
  const tremor = t >= 0.27 && t < 0.4 ? Math.exp(-(t - 0.27) * 30) * Math.sin((t - 0.27) * Math.PI * 2 * 26) : 0;
  a.gunP.z += bump(t, 0.014, 0.1) * 0.018 - home * 0.014;
  a.gunR.x -= home * 0.012;
  a.gunP.y -= tremor * 0.004;
  P.charge!.position.z += (t < 0.16 ? bump(t, 0, 0.16) : 0) * 0.06;
  a.glow('scope', 1);

  // The clip strips from the bottom: the round that fed is gone at once and the ones above drop into its place.
  const p = a.reload;
  for (let i = 0; i < CLIP_ROUNDS.length; i++) P[CLIP_ROUNDS[i]!]!.visible = P[FLAK_ROUNDS[i]!]!.visible = p >= 0.34 || i < a.mag;
  const spent = a.magSize - a.mag;
  if (p < 0 && spent > 0 && a.mag > 0) P.clip!.position.y += (1 - outCubic(seg(t, 0.07, 0.16))) * C_PITCH * (t < 0.16 ? 1 : 0);

  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.06;
    a.gunR.z -= k * 0.14;
    P.charge!.position.z += bump(a.draw, 0.3, 1) * 0.1;
  }
  if (p >= 0) {
    // Old clip up and out, a fresh one down from above and slapped home.
    const out = inOut(seg(p, 0.12, 0.3));
    const into = 1 - outCubic(seg(p, 0.36, 0.56));
    const lift = p < 0.33 ? out : into;
    const slam = p >= 0.56 ? thud(seg(p, 0.56, 0.68)) : 0;
    // Up and away to the right, so the arm never sweeps across the eye.
    P.clip!.position.y += lift * 0.1 - slam * 0.006;
    P.clip!.position.x += lift * 0.13;
    P.clip!.rotation.z -= lift * 0.45;

    const rack = hold(p, 0.72, 0.8, 0.82, 0.88);
    P.charge!.position.z += rack * 0.12;
    P.barrel!.position.z += rack * 0.03;
    P.spring!.scale.z *= (SPRING - rack * 0.03) / SPRING;

    // The top of the gun is rolled toward the eye, so the clip is seen going in.
    const present = hold(p, 0.0, 0.12, 0.86, 1);
    a.gunR.z += present * 0.2;
    a.gunR.x += present * 0.06 + slam * 0.03;
    a.gunR.y += present * 0.04;
    a.gunP.x -= present * 0.03;
    a.gunP.y -= present * 0.02 + hold(p, 0.08, 0.2, 0.5, 0.62) * 0.035;
    a.gunP.z += present * 0.04 + rack * 0.016;

    const h = a.left;
    h.fingerRate = 36;
    h.to('clipHold', inOut(seg(p, 0.02, 0.12)));
    h.to('chargeHold', inOut(seg(p, 0.64, 0.72)));
    h.to('gripL', inOut(seg(p, 0.88, 1)));
    h.shape(HANDS.pinch, hold(p, 0.04, 0.12, 0.6, 0.66));
    h.shape(HANDS.foregrip, hold(p, 0.66, 0.72, 0.9, 0.95));
  }
}

// --- The Sabot ----------------------------------------------------------------------------------

const S_BORE = 0.05;
const S_TOP = 0.085;
const S_FRONT = -0.2;
const S_HALF = 0.028;
/** The open side magazine on the left: five darts stacked upright, the top one level with the feed. */
const MAG_X = -S_HALF - 0.017;
const MAG_Z = -0.085;
const MAG_TOP = 0.056;
const DART_SCALE = 0.74;
const S_PITCH = 0.027;
const DARTS = ['r0', 'r1', 'r2', 'r3', 'r4'] as const;

function sabotReceiver(m: Mesher): void {
  m.use(F.parkerized);
  m.side(poly([[0.15, 0.0], [0.152, 0.07, 0.008], [0.134, S_TOP, 0.008], [-0.18, S_TOP, 0.006], [S_FRONT, 0.07, 0.006], [S_FRONT, 0.014, 0.006], [-0.17, -0.002, 0.006]], 0.0025), S_HALF * 2, { bevel: 0.0028 });
  m.use({ color: 0x2a3442, rough: 0.44, metal: 0.35, wear: 0.85 });
  m.mirror(() => m.at([S_HALF + 0.0015, 0, 0], null, () => m.side(poly([[0.13, 0.014], [0.132, 0.068, 0.005], [0.118, 0.076, 0.005], [-0.17, 0.076, 0.005], [-0.185, 0.062, 0.004], [-0.185, 0.02, 0.004], [-0.165, 0.012, 0.004]], 0.002), 0.003, {
    bevel: 0.0009,
    holes: slotRow(0.11, 0.044, 0.04, 0.044, 3, 0.03, 0.006, Math.PI / 2),
  })));
  m.mirror(() => {
    for (const [y, z] of [[0.066, 0.12], [0.022, 0.12], [0.066, -0.17], [0.022, -0.17]] as const) hexX(m, S_HALF + 0.003, y, z, 1, 0.0032);
  });
  m.at([-S_HALF - 0.0032, 0.068, 0.045], [0, -Math.PI / 2, 0], () => m.decal('cal30ap', 0.09, 0.0105, 0xc4c8cc));
  // The count on the left flank, where the eye sees it past the scope.
  m.at([-S_HALF - 0.0032, 0.029, 0.115], [0, -Math.PI / 2, 0], () => {
    m.use(F.polymer);
    m.prism(rect(-0.031, -0.0145, 0.031, 0.0145, 0.003), 0.003, { bevel: 0.0009 });
    m.use(F.black);
    m.at([0, 0, 0.0012], null, () => m.prism(rect(-0.028, -0.012, 0.028, 0.012, 0.0014), 0.001, { bevel: 0 }));
    m.at([0, 0, 0.002], null, () => m.screen('ammo', 0.05, 0.025));
  });
  m.at([0, S_TOP, -0.03], null, () => rail(m, 0.13, -0.19, 0.0212, F.anodized));

  lower(m);

  // A slim skeleton stock back to the shoulder.
  m.use(F.anodized);
  m.side(poly([[0.15, 0.072], [0.36, 0.06, 0.01], [0.37, -0.07, 0.01], [0.33, -0.075, 0.008], [0.21, -0.02, 0.012], [0.15, -0.002]], 0.004), 0.026, {
    bevel: 0.002, holes: [poly([[0.2, 0.04], [0.32, 0.034, 0.01], [0.33, -0.04, 0.01], [0.24, 0.0, 0.01]], 0.006)],
  });
  m.use(F.rubber);
  m.at([0, -0.004, 0.375], null, () => m.front(rect(-0.016, -0.072, 0.016, 0.064, 0.01), 0.014, { bevel: 0.003 }));
  m.use(F.polymer);
  m.at([0, 0.07, 0.27], null, () => m.box(0.03, 0.014, 0.12, 0.003, 0.006));

  // Free-float handguard: a slim octagonal tube with slots down its flanks, and a folded bipod under its nose.
  const zh = S_FRONT - 0.2;
  m.use(F.anodized);
  m.at([0, S_BORE, zh], null, () => m.front(ngon(0, 0, 0.028, 8, Math.PI / 8), 0.4, { bevel: 0.0018, holes: [circle(0, 0, 0.018, 18)] }));
  m.use(F.black);
  for (let i = 0; i < 5; i++) {
    m.mirror(() => m.at([0.0262, S_BORE + 0.0005, zh + 0.13 - i * 0.065], [0, 0, 0], () => m.box(0.001, 0.008, 0.04, 0.0004)));
  }
  m.use(F.anodized);
  m.at([0, S_BORE + 0.026, zh], null, () => rail(m, -0.18, 0.16, 0.016, F.anodized));
  m.use(F.steelDark);
  m.at([0, S_BORE - 0.034, zh - 0.175], null, () => m.box(0.03, 0.012, 0.024, 0.002, 0.004));
  m.mirror(() => m.at([0.009, S_BORE - 0.036, zh - 0.105], null, () => m.box(0.006, 0.007, 0.1, 0.0016, 0.002)));
}

function sabotBarrel(m: Mesher): void {
  m.part('barrel', [0, S_BORE, S_FRONT], () => {
    const zEnd = -0.98;
    m.use(F.barrel);
    m.lathe([[0.017, 0.06, 0], [0.017, -0.4], [0.0165, -0.42, 0]], 22);
    // Fluted from the handguard to the brake.
    const flutes = 6;
    m.surface(flutes * 6, 24, (u, v, out) => {
      const a = u * Math.PI * 2;
      const r = 0.0138 + 0.0022 * Math.cos(a * flutes) ** 2 - v * 0.0012;
      out.set(Math.cos(a) * r, Math.sin(a) * r, -0.42 + v * (zEnd + 0.42));
    }, { wrapU: true, flip: true });
    // A slim slotted brake. Its own part, so the T brake (mod `sabotBrake`) takes its place.
    m.part('slimBrake', [0, 0, 0], () => {
      m.use(F.barrelBlack);
      m.lathe([[0.0145, zEnd + 0.006, 0], [0.019, zEnd], [0.019, zEnd - 0.07], [0.017, zEnd - 0.078], [0.009, zEnd - 0.078, 0]], 22, { chamfer: 0.001 });
      m.use(F.black);
      m.mirror(() => {
        for (let i = 0; i < 3; i++) m.at([0.0188, 0, zEnd - 0.016 - i * 0.02], null, () => m.box(0.0012, 0.009, 0.012, 0.0003));
      });
    });
    sabotBrake(m, zEnd);
    m.use(AP_BLUE);
    m.at([0, 0, -0.44], null, () => m.lathe([[0.0162, 0.008, 0], [0.0168, 0.007], [0.0168, -0.007], [0.0162, -0.008, 0]], 22, { chamfer: 0.0004 }));
  });
}

/** The mod `sabotBrake`: the autocannon's T brake cut down to the dart's barrel. Three wide baffles open to the sides. */
function sabotBrake(m: Mesher, zEnd: number): void {
  m.part('brake', [0, 0, 0], () => {
    // The collar it clamps on by, over the barrel's end.
    m.use(F.barrelBlack);
    m.lathe([[0.0145, zEnd + 0.018, 0], [0.0215, zEnd + 0.012], [0.0215, zEnd - 0.024], [0.0175, zEnd - 0.03, 0]], 24, { chamfer: 0.001 });
    m.use(F.steelDark);
    m.mirror(() => m.at([0.0213, 0, zEnd - 0.006], [0, Math.PI / 2, 0], () => rivet(m, 0.0026, F.steel)));
    const baffle = (w: number, h: number, depth: number) => {
      m.front(poly([[-w, -h * 0.55], [w, -h * 0.55], [w + 0.006, 0], [w, h * 0.55], [-w, h * 0.55], [-w - 0.006, 0]], 0.0024), depth, { bevel: 0.0018, holes: [circle(0, 0, 0.0115, 22)] });
    };
    m.use(F.barrelBlack);
    for (let i = 0; i < 3; i++) m.at([0, 0, zEnd - 0.042 - i * 0.034], null, () => baffle(0.05 - i * 0.002, 0.05, 0.012));
    // Top and bottom straps tie the baffles, so between them the gas goes out to the sides only.
    m.use(F.parkerized);
    for (const y of [-0.0258, 0.0258]) m.at([0, y, zEnd - 0.076], null, () => m.box(0.046, 0.0092, 0.11, 0.0016, 0.003));
    m.mirror(() => {
      for (let i = 0; i < 3; i++) m.at([0.016, 0.0305, zEnd - 0.042 - i * 0.034], [-Math.PI / 2, 0, 0], () => rivet(m, 0.0022));
    });
    m.use(F.black);
    m.at([0, 0, zEnd - 0.078], null, () => m.lathe([[0.0115, 0.06, 0], [0.0115, -0.06, 0]], 18));
    // A blue witness band on the collar, the Sabot's colour.
    m.use(AP_BLUE);
    m.at([0, 0, zEnd + 0.004], null, () => m.lathe([[0.0218, 0.004, 0], [0.0218, -0.004, 0]], 24, { chamfer: 0.0005 }));
    m.use(F.barrelBlack);
    m.lathe([[0.0115, zEnd - 0.128, 0], [0.019, zEnd - 0.132], [0.019, zEnd - 0.146], [0.016, zEnd - 0.15], [0.0115, zEnd - 0.15, 0]], 22);
  });
}

/** A long sniper scope on two rings over the rail. */
function sabotScope(m: Mesher): void {
  m.at([0, S_TOP + 0.046, -0.085], null, () => {
    m.use(F.anodized);
    for (const z of [-0.07, 0.07]) {
      m.at([0, 0, z], null, () => {
        m.at([0, -0.024, 0], null, () => m.box(0.026, 0.026, 0.02, 0.0016, 0.003));
        m.lathe([[0.0205, 0.0105, 0], [0.025, 0.0105], [0.025, -0.0105], [0.0205, -0.0105, 0]], 26);
      });
    }
    m.use(F.polymer);
    m.lathe([[0.019, 0.18, 0], [0.026, 0.174], [0.0265, 0.12], [0.021, 0.1], [0.021, -0.12], [0.034, -0.16], [0.0355, -0.22], [0.0335, -0.224], [0.028, -0.224, 0]], 32, { chamfer: 0.0015, smooth: 24 });
    m.use(F.rubber);
    m.lathe([[0.025, 0.22, 0], [0.0262, 0.22], [0.0275, 0.2], [0.026, 0.176], [0.021, 0.176, 0]], 26);
    m.use(F.black);
    m.at([0, 0, 0.2], null, () => m.cyl(0.0232, 0.001, 22, 0));
    m.at([0, 0, -0.22], null, () => m.cyl(0.03, 0.001, 24, 0));
    m.glass(() => m.at([0, 0, -0.221], null, () => m.cyl(0.0298, 0.0006, 24, 0)));
    // A hairline cross and a dot, in miniature.
    m.glow('scope', () => m.at([0, 0, 0.2005], null, () => {
      m.prism(rect(-0.0175, -0.00018, 0.0175, 0.00018, 0), 0.0002, { bevel: 0 });
      m.prism(rect(-0.00018, -0.0175, 0.00018, 0.0175, 0), 0.0002, { bevel: 0 });
      m.cyl(0.0009, 0.0002, 10, 0);
    }));
    m.at([0, 0.026, 0], [Math.PI / 2, 0, 0], () => { knurl(m, 0.011, 0.016, F.steelDark, 24, 0.0006); m.use(F.anodized); m.at([0, 0, -0.009], null, () => m.cyl(0.0115, 0.002, 20)); });
    m.at([0.026, 0, 0], [0, -Math.PI / 2, 0], () => { knurl(m, 0.011, 0.016, F.steelDark, 24, 0.0006); m.use(F.anodized); m.at([0, 0, -0.009], null, () => m.cyl(0.0115, 0.002, 20)); });
    m.at([-0.026, 0, 0.02], [0, Math.PI / 2, 0], () => { knurl(m, 0.012, 0.012, F.steelDark, 24, 0.0006); m.use(AP_BLUE); m.at([0, 0, -0.007], null, () => m.cyl(0.0125, 0.002, 20)); });
  });
}

/** Darts stacked in an open frame on the left flank, so each tip shows. The stack climbs one round a shot. */
function sabotMagazine(m: Mesher): void {
  m.part('belt', [MAG_X, MAG_TOP, MAG_Z], () => {
    for (let i = 0; i < DARTS.length; i++) m.part(DARTS[i]!, [0, -i * S_PITCH, 0], () => m.scaled(DART_SCALE, () => dart(m)));
  });
  // The frame: a spine behind the case heads, a bottom plate, a front post and a rail along the outside.
  const h = (DARTS.length - 1) * S_PITCH + 0.03;
  m.use(F.anodized);
  m.at([MAG_X, MAG_TOP - h / 2 + 0.01, MAG_Z + 0.08], null, () => m.box(0.03, h + 0.01, 0.006, 0.0014, 0.003));
  m.at([MAG_X, MAG_TOP - h + 0.004, MAG_Z - 0.0], null, () => m.box(0.03, 0.006, 0.16, 0.0014, 0.003));
  m.use(F.steelDark);
  m.at([MAG_X - 0.0145, MAG_TOP - h / 2 + 0.008, MAG_Z + 0.04], null, () => m.box(0.003, h, 0.006, 0.0008));
  m.at([MAG_X - 0.0145, MAG_TOP - h + 0.04, MAG_Z + 0.0], null, () => m.box(0.003, 0.006, 0.15, 0.0008));
  m.at([-S_HALF - 0.004, MAG_TOP - h / 2 + 0.008, MAG_Z + 0.08], null, () => m.box(0.008, h, 0.016, 0.0014));
}

/** The gate over the top of the stack, hinged on the receiver's top edge. It is the door a fresh stack goes in through. */
function sabotCover(m: Mesher): void {
  m.part('cover', [-S_HALF, S_TOP, MAG_Z], () => {
    m.use(F.anodized);
    m.at([-0.016, -0.014, 0], null, () => {
      m.front(poly([[-0.017, -0.012], [0.014, -0.012], [0.014, 0.014, 0.003], [-0.006, 0.014, 0.005], [-0.017, 0.005, 0.005]], 0.002), 0.13, { bevel: 0.0016 });
      screwX(m, -0.0172, 0.0, 0.0, -1, 0.0022);
      m.use(AP_BLUE);
      m.at([-0.0185, -0.004, 0.03], null, () => m.box(0.004, 0.009, 0.03, 0.0012, 0.002));
    });
    m.use(F.steel);
    m.cyl(0.003, 0.14, 12);
  });
}

function sabotCharge(m: Mesher): void {
  m.part('charge', [-S_HALF - 0.002, 0.05, 0.06], () => {
    m.use(F.steelDark);
    m.at([0.002, 0, 0], null, () => m.box(0.006, 0.006, 0.02, 0.001));
    m.at([-0.01, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0036, 0.018, 12));
    m.use(AP_BLUE);
    m.at([-0.02, 0, 0], null, () => m.lathe([[0, 0.009, 0], [0.006, 0.009], [0.0075, 0.0], [0.006, -0.009], [0, -0.009, 0]], 14));
  });
}

function buildSabot(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0014;
  sabotReceiver(m);
  sabotBarrel(m);
  sabotScope(m);
  sabotMagazine(m);
  sabotCover(m);
  sabotCharge(m);
  // The shop's laser sight (weapons/mods.ts LAM_GUNS), hidden until fitted. Right flank of the octagonal handguard.
  weaponLam(m, [0.0395, S_BORE, -0.52], Math.PI / 2);
  const model = new Model(m, kit.mats, {
    glows: { scope: [0x39b8ff, 2.4], laser: LASER_GLOW },
    screens: { ammo: [176, 88] },
  });
  lamSocket(model);
  model.socket('muzzle', [0, S_BORE, S_FRONT - 1.06]);
  model.socket('muzzleBrake', [0, S_BORE, S_FRONT - 1.14]);
  model.socket('eject', [S_HALF, 0.05, -0.02]);
  model.hand('gripR', [0.018, -0.056, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.002, S_BORE - 0.028, -0.36]);
  model.hand('coverHold', [-0.04, -0.02, 0], [-0.1, 0.1, -0.98], [0.75, 0.6, -0.1], 'cover');
  model.hand('beltHold', [-0.016, -0.06, 0.01], [-0.1, 0.1, -0.98], [0.9, 0.1, -0.2], 'belt');
  model.hand('chargeHold', [-0.024, 0, 0.006], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'charge');
  return model;
}

/** A short kick of the barrel and the charging handle thrown back; most of the shot is the body going into the shoulder. */
function sabotAnim(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.08);
  const t = a.sinceFire;
  P.barrel!.position.z += (t < 0.2 ? (1 - t / 0.2) ** 2 : 0) * 0.018;
  P.charge!.position.z += (t < 0.18 ? (1 - t / 0.18) ** 2 : 0) * 0.05;
  a.glow('scope', 1);

  const p = a.reload;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
  const spent = Math.max(0, a.magSize - a.mag);
  // The stack climbs one dart on each shot.
  const lag = 1 - outCubic(seg(t, 0.02, 0.1));
  let lift = (spent - lag * (spent > 0 ? 1 : 0)) * S_PITCH;
  const swapAt = fromEmpty ? 0.32 : 0.36;
  for (let i = 0; i < DARTS.length; i++) P[DARTS[i]!]!.visible = p >= swapAt || i >= spent;

  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.05;
    a.gunR.z -= k * 0.14;
    P.charge!.position.z += bump(a.draw, 0.3, 1) * 0.07;
  }
  if (p >= 0) {
    const h = a.left;
    h.fingerRate = 36;
    if (fromEmpty) {
      const coverUp = inOut(seg(p, 0.1, 0.2)) * (1 - inQuad(seg(p, 0.6, 0.66)));
      const slam = p >= 0.66 ? thud(seg(p, 0.66, 0.78)) : 0;
      P.cover!.rotation.z -= coverUp * 1.2 + slam * 0.05;
      if (p < 0.32) lift -= inQuad(seg(p, 0.14, 0.3)) * 0.35;
      else lift = -(1 - outCubic(seg(p, 0.32, 0.56))) * 0.35;

      const rack = hold(p, 0.74, 0.84, 0.86, 0.9);
      P.charge!.position.z += rack * 0.08;

      const present = hold(p, 0.0, 0.12, 0.84, 1);
      a.gunR.z -= present * 0.32;
      a.gunR.x += present * 0.14 + slam * 0.03;
      a.gunR.y += present * 0.06;
      a.gunP.x -= present * 0.06;
      a.gunP.y += present * 0.03;
      a.gunP.z += present * 0.08 + rack * 0.012;

      h.to('coverHold', inOut(seg(p, 0.01, 0.09)));
      h.to('beltHold', inOut(seg(p, 0.14, 0.34)));
      h.to('coverHold', inOut(seg(p, 0.52, 0.59)));
      h.to('chargeHold', inOut(seg(p, 0.67, 0.74)));
      h.to('gripL', inOut(seg(p, 0.9, 1)));
      h.shape(HANDS.pinch, hold(p, 0.02, 0.08, 0.12, 0.17));
      h.shape(HANDS.cup, hold(p, 0.26, 0.34, 0.5, 0.55));
      h.shape(HANDS.foregrip, hold(p, 0.68, 0.74, 0.9, 0.95));
    } else {
      // Tactical reload (dart already chambered): swap side stack and close cover, skip charging handle rack.
      // Foley: out at 0.06, in at 0.64.
      const coverUp = inOut(seg(p, 0.08, 0.18)) * (1 - inQuad(seg(p, 0.66, 0.74)));
      const slam = p >= 0.74 ? thud(seg(p, 0.74, 0.86)) : 0;
      P.cover!.rotation.z -= coverUp * 1.2 + slam * 0.05;
      if (p < 0.36) lift -= inQuad(seg(p, 0.14, 0.33)) * 0.35;
      else lift = -(1 - outCubic(seg(p, 0.36, 0.63))) * 0.35;

      const present = hold(p, 0.0, 0.14, 0.8, 0.98);
      a.gunR.z -= present * 0.3;
      a.gunR.x += present * 0.13 + slam * 0.03;
      a.gunR.y += present * 0.05;
      a.gunP.x -= present * 0.055;
      a.gunP.y += present * 0.028;
      a.gunP.z += present * 0.07;

      h.to('coverHold', inOut(seg(p, 0.01, 0.09)));
      h.to('beltHold', inOut(seg(p, 0.14, 0.36)));
      h.to('coverHold', inOut(seg(p, 0.58, 0.66)));
      h.to('gripL', inOut(seg(p, 0.78, 0.96)));
      h.shape(HANDS.pinch, hold(p, 0.02, 0.08, 0.12, 0.18));
      h.shape(HANDS.cup, hold(p, 0.28, 0.36, 0.56, 0.62));
    }
  }
  P.belt!.position.y += lift;
}

export function autocannonDef(kit: Kit): ViewDef {
  return {
    id: 'autocannon',
    model: buildCannon(kit),
    pos: [0.25, -0.31, -0.47],
    rot: [0.012, 0.05, 0],
    // The sight's eyepiece, so the scope comes up through it.
    scopeEye: [SIGHT_X, SIGHT_Y, SIGHT_EYE],
    // Back into the shoulder with a slight tip, not a muzzle flip (owner, 2026-11-13); harder still on 2026-11-15, and a cannon
    // at the shoulder on 2026-12-03 (more back and climb, a stiffer spring, less roll); the shove and judder are in cannonAnim.
    recoil: { back: 0.25, lift: 0.028, pitch: 0.1, yaw: 0.022, roll: 0.03, omega: 26, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.foregrip },
    heatPerShot: 0.22,
    animate: cannonAnim,
    readout: a => drawCount(a, 'ammo', 1, 3, '#ffb43a'),
    mods: {
      autocannonFlak: { part: 'flakRounds', hides: 'heRounds' },
      autocannonBarrel: { part: 'longBarrel', hides: 'stdBrake', muzzle: 'muzzleLong' },
    },
  };
}

/** Key 4's first member. */
export function sabotDef(kit: Kit): ViewDef {
  return {
    id: 'sabot',
    model: buildSabot(kit),
    pos: [0.2, -0.235, -0.44],
    rot: [0.014, 0.055, 0],
    // Back into the shoulder with a slight tip, not a muzzle flip (owner, 2026-11-13).
    recoil: { back: 0.15, lift: 0.01, pitch: 0.04, yaw: 0.012, roll: 0.04, omega: 30, zeta: 0.46 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.2,
    animate: sabotAnim,
    readout: a => drawCount(a, 'ammo', 1, 5, '#5ac8ff'),
    mods: {
      sabotBrake: { part: 'brake', hides: 'slimBrake', muzzle: 'muzzleBrake' },
      sabotLam: { part: 'lam', laser: 'lam', laserRange: SNIPER_LAM_RANGE },
    },
  };
}
