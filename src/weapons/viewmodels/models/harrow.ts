/**
 * The Harrow 2.0 ("Spine v2"): a heavy battle rifle built around a welded, stamped blued-steel receiver, a one-window riveted
 * sheet-steel carry handle with an open optic channel on top and a rear aperture sight at its tail, a G3-style forward cocking
 * tube on the left, a hooded circular front sight, a Galil-style slab-sided walnut handguard, a steel-framed walnut stock, a
 * ribbed walnut pistol grip, a straight 24-round steel box magazine, and a Vietnam-era open three-prong flash hider.
 *
 * Non-wood handguards (long slotted barrel, MP5 Navy short barrel, MP5SD integral suppressed short barrel) are moulded in the
 * Awl's light sage green polymer (0x5a604e). Reloading from empty runs the full MP5/G3 lock-back + mag swap + HK slap sequence
 * on the left-side charging handle without rolling or twisting the rifle.
 *
 * Origin at the top of the pistol grip, -Z forward.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import { curve, ngon, poly, slot, type V2 } from '../kit/shapes';
import { hexX, knurl, rail, rivet, screwX, serrations } from '../kit/details';
import { hold, inOut, inQuad, outCubic, outQuart, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { fill, pullTrigger } from './common';
import { acog, acogShade, holoSight, OPTIC_GLOWS, redDot } from './optics';
import { TORCH, weaponLight } from './light';
import { LASER_GLOW, RIFLE_LAM_RANGE, lamSocket, weaponLam } from './laser';
import { bakeModAo } from './modAo';

// Key axes and attachment datums.
const BORE = 0.046;
const TUBE_Y = 0.074;
const SIGHT_Y = 0.1345;
const REAR_SIGHT_Z = 0.088;
const EYE_TO_REAR = 0.105;

const REC_FRONT = -0.145;
const REC_REAR = 0.130;

const FRONT_SIGHT_STD = -0.436;
const FRONT_SIGHT_SHORT = -0.398;
const FRONT_SIGHT_LONG = -0.576;

const RELIEF_STD = REAR_SIGHT_Z - FRONT_SIGHT_STD + EYE_TO_REAR;
const RELIEF_SHORT = REAR_SIGHT_Z - FRONT_SIGHT_SHORT + EYE_TO_REAR;
const RELIEF_LONG = REAR_SIGHT_Z - FRONT_SIGHT_LONG + EYE_TO_REAR;

const TIP_AT = -0.562;
const TIP_SHORT = -0.454;
const TIP_LONG = -0.734;
const SHORT_SHIFT = TIP_SHORT - TIP_AT;
const LONG_SHIFT = TIP_LONG - TIP_AT;

const PRONG_LEN = 0.062;
const BRAKE_LEN = 0.076;
const CAN_LEN = 0.190;
const MUZZLE = TIP_AT - PRONG_LEN;
const MUZZLE_SHORT = TIP_SHORT - PRONG_LEN;
const MUZZLE_LONG = TIP_LONG - PRONG_LEN;

const OPTIC_AT: V3 = [0, 0.128, -0.024];
const MAG_Z = -0.086;

const CHARGE_REST_Z = -0.290;
const CHARGE_TRAVEL = 0.078;
const BOLT_TRAVEL = 0.062;
const SHORT_CHARGE_SHIFT = 0.030;
const LONG_CHARGE_SHIFT = -0.075;

// Finishes: polished deep gun-blued steel, Awl light sage green polymer for every non-wood handguard, walnut wood.
const BLUED: Finish = { color: 0x202736, rough: 0.17, metal: 0.96, wear: 0.16 };
const BLUED_DARK: Finish = { color: 0x151a24, rough: 0.23, metal: 0.93, wear: 0.12 };
const BLUED_BARREL: Finish = { color: 0x1a202c, rough: 0.20, metal: 0.96, wear: 0.14, heat: 1, kind: Kind.brushed };
const WELD: Finish = { color: 0x2d3340, rough: 0.44, metal: 0.88, wear: 0.22 };
const STEEL_BRIGHT: Finish = { color: 0x9aa0aa, rough: 0.28, metal: 1, wear: 0.12, kind: Kind.brushed };
const CHROME_BOLT: Finish = { color: 0xd8dde4, rough: 0.11, metal: 1, wear: 0.04, kind: Kind.brushed };

const SAGE: Finish = { color: 0x5a604e, rough: 0.66, metal: 0.03, wear: 0.06 };
const SAGE_GRIP: Finish = { color: 0x5a604e, rough: 0.82, metal: 0.02, wear: 0, kind: Kind.stipple };
const SAGE_DARK: Finish = { color: 0x454a3c, rough: 0.70, metal: 0.04, wear: 0.08 };

/** Small stitched TIG/MIG weld bead along a 3D path, giving the stamped receiver its industrial Spine v2 seams. */
function weldBead(m: Mesher, pts: readonly V3[], r = 0.00145, pulses = 14): void {
  m.use(WELD);
  m.tube(pts, t => r * (0.82 + 0.22 * Math.sin(t * pulses * Math.PI * 2)), { seg: 6, samples: pulses * 3 });
}

/** Hooded circular ring front sight on a heavy stepped front sight base, centered on (0, SIGHT_Y, z). */
function frontSightAssembly(m: Mesher, z: number, withBarrelCollar = true): void {
  m.at([0, 0, z], null, () => {
    // Heavy blued steel clamp block uniting the barrel and the forward cocking tube.
    m.use(BLUED_DARK);
    if (withBarrelCollar) {
      m.at([0, BORE, 0], null, () => m.cyl(0.0148, 0.024, 20));
      // Lower bayonet/sling boss beneath the barrel collar.
      m.at([0, BORE - 0.0155, -0.001], null, () => m.box(0.012, 0.010, 0.020, 0.0012));
    }
    // Web between barrel collar and cocking tube sleeve.
    m.at([0, (BORE + TUBE_Y) * 0.5, 0], null, () => m.box(0.016, TUBE_Y - BORE + 0.004, 0.022, 0.0012));
    // Cocking tube front sleeve + forward end-cap plug.
    m.use(BLUED);
    m.at([0, TUBE_Y, 0], null, () => m.cyl(0.0138, 0.024, 20));
    m.use(BLUED_DARK);
    m.at([0, TUBE_Y, -0.014], null, () => m.cyl(0.0105, 0.010, 18));
    m.mirror(() => {
      hexX(m, 0.0086, (BORE + TUBE_Y) * 0.5 - 0.004, 0.004, 1, 0.0022, STEEL_BRIGHT);
      hexX(m, 0.0086, (BORE + TUBE_Y) * 0.5 - 0.004, -0.005, 1, 0.0022, STEEL_BRIGHT);
    });

    // Stepped vertical sight pedestal rising from the cocking tube up to the circular hood.
    m.use(BLUED);
    m.side(poly([
      [0.011, TUBE_Y + 0.010], [0.008, SIGHT_Y - 0.010], [-0.008, SIGHT_Y - 0.010], [-0.011, TUBE_Y + 0.010],
    ], 0.0015), 0.013, { bevel: 0.0012 });
    // Circular hooded sight ring centered on SIGHT_Y.
    m.at([0, SIGHT_Y, 0], null, () => {
      m.use(BLUED);
      m.pipe(0.0118, 0.0096, 0.015, 28);
      // Slight flanged lip at the rear of the hood to catch specular light cleanly.
      m.use(BLUED_DARK);
      m.at([0, 0, 0.007], null, () => m.pipe(0.0122, 0.0096, 0.0022, 28));
      // Tapered vertical front sight post, tip right on SIGHT_Y (y = 0 local).
      m.use(BLUED_DARK);
      m.front(poly([[-0.0016, -0.0102], [0.0016, -0.0102], [0.0010, -0.0003], [-0.0010, -0.0003]], 0.0003), 0.0036, { bevel: 0.0003 });
      // Tritium dot on the post's face (turns off under ACOG in `clip`).
      m.glow('sight', () => m.at([0, -0.0012, 0.0019], null, () => m.cyl(0.0009, 0.0005, 10, 0)));
    });
  });
}

/** G3-style forward cocking tube with a recessed left-side slot and upward L-shaped HK locking notch. */
function cockingTube(m: Mesher, zFront: number, notchZ: number): void {
  const zRear = REC_FRONT - 0.002;
  const len = zRear - zFront;
  const zMid = (zFront + zRear) * 0.5;
  m.use(BLUED_BARREL);
  m.at([0, TUBE_Y, zMid], null, () => m.cyl(0.0112, len, 22));
  // Left-side longitudinal cocking channel (recessed dark track).
  const slotFront = zFront + 0.022;
  const slotRear = notchZ + 0.008;
  const slotLen = Math.max(0.06, slotRear - slotFront);
  const slotMid = (slotFront + slotRear) * 0.5;
  m.use(F.black);
  m.at([-0.0104, TUBE_Y, slotMid], null, () => m.box(0.0032, 0.0052, slotLen, 0.0004));
  // Upward L-shaped HK locking notch cut at `notchZ`, matching where `chargePivot` flicks up.
  m.at([-0.0092, TUBE_Y + 0.0058, notchZ], [0, 0, -0.62], () => m.box(0.0034, 0.0105, 0.0068, 0.0004));
  // Crisp blued rim framing the lock notch.
  m.use(BLUED);
  m.at([-0.0098, TUBE_Y + 0.0065, notchZ + 0.0055], [0, 0, -0.55], () => m.box(0.0022, 0.0085, 0.0022, 0.0003));
}

/** Stamped blued-steel upper and lower receiver, welded seams, ejection port, controls, and trigger guard. */
function receiver(m: Mesher): void {
  const upperLen = REC_REAR - REC_FRONT;
  const upperMid = (REC_FRONT + REC_REAR) * 0.5;

  // Faceted stamped upper receiver: vertical flanks stepping inward across 45-deg shoulders to a flat top deck.
  const upperProf = poly([
    [-0.0218, 0.024], [0.0218, 0.024], [0.0218, 0.056, 0.0025], [0.0148, 0.0785, 0.0025],
    [-0.0148, 0.0785, 0.0025], [-0.0218, 0.056, 0.0025],
  ], 0.0018);
  m.use(BLUED);
  m.at([0, 0, upperMid], null, () => m.front(upperProf, upperLen, { bevel: 0.0016 }));

  // Stamped longitudinal reinforcement crease along both upper flanks.
  m.use(BLUED_DARK);
  m.mirror(() => {
    m.at([0.0215, 0.044, upperMid + 0.004], null, () => m.box(0.0022, 0.0075, upperLen - 0.024, 0.0008));
  });

  // Heavy forged front trunnion block and barrel collar at REC_FRONT.
  m.use(BLUED_DARK);
  m.at([0, 0.046, REC_FRONT - 0.006], null, () => m.front(poly([
    [-0.0228, -0.024], [0.0228, -0.024], [0.0228, 0.016], [0.0155, 0.036], [-0.0155, 0.036], [-0.0228, 0.016],
  ], 0.002), 0.016, { bevel: 0.0014 }));
  m.use(BLUED);
  m.at([0, BORE, REC_FRONT - 0.014], null, () => m.cyl(0.022, 0.012, 24));

  // Angled rear receiver cap transitioning smoothly into the stock, plus top retention lug behind the carry handle.
  m.use(BLUED);
  m.side(poly([
    [REC_REAR - 0.006, 0.0785], [REC_REAR + 0.012, 0.0775, 0.003], [REC_REAR + 0.028, 0.062, 0.004],
    [REC_REAR + 0.028, -0.004, 0.003], [REC_REAR - 0.006, -0.004],
  ], 0.0015), 0.041, { bevel: 0.0018 });
  // Small blocky rear receiver top lug (visible right behind the rear sight in spine-v2-rear & closeup).
  m.use(BLUED_DARK);
  m.at([0, 0.0805, REC_REAR - 0.002], null, () => m.box(0.016, 0.008, 0.014, 0.0012));
  m.use(F.black);
  m.at([0, 0.0846, REC_REAR - 0.002], [Math.PI / 2, 0, 0], () => m.cyl(0.0042, 0.001, 12, 0));

  // Signature Spine v2 TIG weld seams along front trunnion, lower-to-upper junction, and rear receiver cap.
  m.mirror(() => {
    weldBead(m, [[0.0224, 0.024, REC_FRONT + 0.004], [0.0224, 0.056, REC_FRONT + 0.004], [0.0154, 0.078, REC_FRONT + 0.004]], 0.0014, 12);
    weldBead(m, [[0.0224, 0.024, REC_FRONT + 0.005], [0.0224, 0.024, -0.032]], 0.0013, 14);
    weldBead(m, [[0.0218, -0.002, REC_REAR - 0.004], [0.0218, 0.056, REC_REAR - 0.004], [0.0152, 0.077, REC_REAR - 0.004]], 0.0014, 12);
  });

  // Right-side ejection port: recessed black chamber pocket + chamfered rim + brass deflector boss behind it.
  m.use(F.black);
  m.at([0.0206, 0.054, -0.056], null, () => m.box(0.0046, 0.0185, 0.078, 0.0005));
  m.use(BLUED_DARK);
  m.at([0.0222, 0.0642, -0.056], null, () => m.box(0.0024, 0.0024, 0.082, 0.0006));
  m.at([0.0222, 0.0438, -0.056], null, () => m.box(0.0024, 0.0024, 0.082, 0.0006));
  // Subtle stamped brass deflector bump behind port.
  m.at([0.0225, 0.053, -0.011], null, () => m.side(poly([
    [0.006, -0.007], [0.006, 0.007], [-0.005, 0.005], [-0.005, -0.005],
  ], 0.0012), 0.0048, { bevel: 0.001 }));

  // Lower receiver housing & raked battle-rifle magazine well.
  m.use(BLUED_DARK);
  m.side(poly([
    [REC_REAR - 0.008, 0.026], [REC_REAR - 0.008, -0.006, 0.003], [0.022, -0.008, 0.002],
    [-0.036, -0.008, 0.002], [-0.044, -0.042, 0.003], [-0.136, -0.036, 0.003],
    [-0.142, 0.026, 0.002],
  ], 0.0015), 0.0385, { bevel: 0.0016 });

  // Stamped side panels and flared rim on the magazine well.
  m.use(BLUED);
  m.mirror(() => {
    m.at([0.0198, -0.014, -0.090], null, () => m.side(poly([
      [0.038, -0.022], [0.038, 0.028], [-0.040, 0.028], [-0.036, -0.016],
    ], 0.002), 0.0026, { bevel: 0.0008 }));
  });
  m.use(BLUED_DARK);
  m.at([0, -0.040, MAG_Z], [-0.06, 0, 0], () => m.box(0.041, 0.007, 0.094, 0.0012));

  // Left-side receiver controls: bolt catch paddle, mag release bar, rotary fire selector, takedown pins.
  m.use(BLUED);
  // Bolt catch paddle + guard boss.
  m.at([-0.0218, 0.012, -0.056], null, () => m.box(0.0048, 0.022, 0.012, 0.0012));
  m.use(STEEL_BRIGHT);
  m.at([-0.0242, 0.018, -0.056], null, () => serrations(m, 5, 0.0018, 0.0006, 0.009, 0.009, BLUED_DARK));
  // Horizontal magazine release lever arm under bolt catch.
  m.use(BLUED_DARK);
  m.at([-0.0216, -0.004, -0.046], null, () => m.box(0.004, 0.007, 0.038, 0.001));
  // Fire selector hub and angled thumb lever above the pistol grip.
  m.at([-0.0205, 0.007, 0.036], [0, Math.PI / 2, 0], () => m.cyl(0.0068, 0.004, 14));
  m.use(BLUED);
  m.at([-0.0225, 0.007, 0.026], [0.18, 0, 0], () => m.box(0.0038, 0.0058, 0.022, 0.001));
  // Receiver cross-pins.
  m.mirror(() => {
    hexX(m, 0.0202, 0.014, -0.130, 1, 0.0032, BLUED);
    hexX(m, 0.0202, 0.006, 0.112, 1, 0.0032, BLUED);
    screwX(m, 0.0196, 0.006, 0.008, 1, 0.0024, STEEL_BRIGHT);
    screwX(m, 0.0196, 0.006, 0.068, 1, 0.0024, STEEL_BRIGHT);
  });

  // Stamped blued steel trigger guard.
  m.use(BLUED);
  m.side(poly([
    [-0.038, -0.007], [-0.036, -0.030, 0.006], [-0.024, -0.036, 0.005], [0.018, -0.035, 0.005],
    [0.026, -0.022, 0.004], [0.024, -0.007], [0.019, -0.007], [0.019, -0.021, 0.003],
    [0.014, -0.030, 0.003], [-0.022, -0.031, 0.003], [-0.031, -0.026, 0.003], [-0.033, -0.007],
  ], 0.0012), 0.0115, { bevel: 0.001 });
}

/** Spine v2 one-window riveted sheet-steel carry handle, top optic channel, and rear aperture sight with elevation & windage drums. */
function carryHandle(m: Mesher): void {
  // Riveted lower mounting skirt resting on the upper receiver's top bevels.
  m.use(BLUED);
  m.at([0, 0.0805, -0.015], null, () => m.box(0.030, 0.0065, 0.244, 0.0012));
  m.mirror(() => {
    for (const z of [-0.122, -0.062, -0.002, 0.058]) {
      m.at([0.0155, 0.0792, z], [0, Math.PI / 2, 0], () => rivet(m, 0.0028, BLUED_DARK));
    }
  });

  // Main one-window carry handle arch: angled front strut, top bridge, angled rear strut, single clean pass-through window.
  const arch = poly([
    [-0.132, 0.081], [-0.114, 0.1255, 0.004], [0.066, 0.1255, 0.003],
    [0.066, 0.100], [0.062, 0.081],
  ], 0.002);
  const windowHole = poly([
    [-0.109, 0.0875, 0.003], [-0.098, 0.1125, 0.003], [0.044, 0.1125, 0.003], [0.051, 0.0875, 0.003],
  ], 0.002);
  m.use(BLUED);
  m.side(arch, 0.026, { bevel: 0.0014, holes: [windowHole] });

  // Open U-channel along the top of the carry handle: twin crisp raised side walls framing the flat optic channel floor (y = 0.1235).
  m.use(BLUED_DARK);
  m.at([0, 0.1232, -0.024], null, () => m.box(0.0185, 0.0022, 0.172, 0.0005));
  m.use(BLUED);
  m.mirror(() => {
    m.at([0.0114, 0.1262, -0.024], null, () => m.box(0.0034, 0.0042, 0.174, 0.0007));
  });
  // Subtle recessed cross-slot grooves inside the optic channel for optics mounts to lock onto without obstructing iron sights.
  m.use(F.black);
  for (let i = 0; i < 9; i++) {
    const z = -0.086 + i * 0.0155;
    m.at([0, 0.1244, z], null, () => m.box(0.0175, 0.0008, 0.0034, 0.0001));
  }

  // Rear aperture sight tower (`z = +0.064..+0.108`), featuring the Spine v2 under-sight knurled elevation drum window.
  m.use(BLUED);
  const towerSide = poly([
    [0.062, 0.081], [0.066, 0.126], [0.072, 0.126], [0.072, 0.1415, 0.0025],
    [0.096, 0.1415, 0.0025], [0.100, 0.122], [0.110, 0.081],
  ], 0.0014);
  // Left & right sight guard walls with a clear 16 mm channel between them for the aperture and elevation drum.
  m.mirror(() => {
    m.at([0.0112, 0, 0], null, () => m.side(towerSide, 0.0052, { bevel: 0.0009 }));
  });
  // Solid lower bridge under the elevation drum & upper bridge between the drum and the peep aperture.
  m.use(BLUED_DARK);
  m.at([0, 0.092, 0.086], null, () => m.box(0.022, 0.016, 0.036, 0.001));
  m.at([0, 0.1225, 0.085], null, () => m.box(0.021, 0.0065, 0.026, 0.0008));

  // Horizontal knurled elevation drum tucked cleanly in the cutout window below the peep sight (spine-v2-handle-closeup.png).
  m.at([0, 0.110, 0.085], [Math.PI / 2, 0, 0], () => {
    knurl(m, 0.0112, 0.0105, BLUED_DARK, 26, 0.0006);
  });
  m.use(STEEL_BRIGHT);
  m.at([0, 0.110, 0.085], [Math.PI / 2, 0, 0], () => m.cyl(0.0036, 0.022, 12));

  // Slotted pivot cross-screw on the left ear & knurled windage knob on the right ear.
  screwX(m, -0.0142, 0.1325, REAR_SIGHT_Z - 0.002, -1, 0.0038, STEEL_BRIGHT);
  m.at([0.0165, 0.1325, REAR_SIGHT_Z - 0.002], [0, Math.PI / 2, 0], () => {
    knurl(m, 0.0064, 0.0065, BLUED_DARK, 22, 0.0005);
  });

  // Circular rear peep aperture centered on [0, SIGHT_Y = 0.1345, REAR_SIGHT_Z = 0.088].
  m.at([0, SIGHT_Y, REAR_SIGHT_Z], null, () => {
    m.use(BLUED_DARK);
    // Crisp peep ring: wide enough inside (r = 0.0054) for an unobstructed sight picture onto the hooded front ring.
    m.pipe(0.0076, 0.0054, 0.0042, 24);
    // Base stem anchoring the peep ring into the rear sight bridge.
    m.at([0, -0.0085, 0], null, () => m.box(0.0082, 0.006, 0.0055, 0.0005));
  });
}

/** Ribbed walnut pistol grip, plus swappable steel-framed walnut stock (`stockStd`) and Swedish AK5 folding skeleton stock (`stockFold`). */
function furniture(m: Mesher): void {
  // Ribbed walnut pistol grip: ergonomic swept curve with crisp horizontal grip grooves and steel base cap.
  m.use(F.walnut);
  const gripProf = curve([
    [0.027, -0.004], [0.065, -0.004], [0.069, -0.018], [0.079, -0.044],
    [0.092, -0.078], [0.097, -0.098], [0.084, -0.110], [0.054, -0.106],
    [0.046, -0.074], [0.036, -0.042], [0.028, -0.018],
  ], 3);
  m.side(gripProf, 0.0305, { bevel: 0.0048, smooth: 50 });

  // Eleven crisp horizontal grip ribs wrapping the walnut pistol grip (spine-v2-hero.png).
  m.use(F.walnutDark);
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const y = -0.026 - t * 0.070;
    const z = 0.050 + t * 0.023 + Math.sin(t * Math.PI) * 0.0025;
    m.at([0, y, z], [0.31, 0, 0], () => m.box(0.0322, 0.0024, 0.036, 0.0006));
  }
  // Steel grip tang & bottom pommel cap.
  m.use(BLUED_DARK);
  m.at([0, -0.108, 0.070], [0.12, 0, 0], () => m.box(0.026, 0.004, 0.032, 0.001));

  // Default stock: Spine v2 steel-framed walnut stock (`stockStd`, hidden when `harrowStock` is fitted).
  m.part('stockStd', [0, 0, 0], () => {
    const outerFrame = poly([
      [0.148, 0.066, 0.004], [0.386, 0.060, 0.005], [0.394, 0.050, 0.004],
      [0.390, -0.078, 0.006], [0.376, -0.084, 0.005], [0.184, -0.002, 0.010],
      [0.148, -0.002, 0.004],
    ], 0.003);
    const woodCutout = poly([
      [0.170, 0.052, 0.004], [0.372, 0.048, 0.004], [0.370, -0.066, 0.005],
      [0.188, 0.010, 0.006], [0.168, 0.018, 0.004],
    ], 0.003);

    // Stamped blued steel perimeter frame wrapping around the recessed walnut core.
    m.use(BLUED);
    m.side(outerFrame, 0.036, { bevel: 0.0032, holes: [woodCutout] });

    // Inset sculpted walnut stock panels filling the steel frame cleanly.
    m.use(F.walnut);
    m.side(woodCutout, 0.0315, { bevel: 0.0036, smooth: 45 });

    // Subtle dark walnut inlay border line along the seam where steel meets wood.
    m.use(BLUED_DARK);
    m.at([0, 0.032, 0.156], null, () => m.box(0.038, 0.068, 0.012, 0.0015));

    // Ribbed steel/rubber buttplate at the rear of the stock.
    m.use(F.rubber);
    m.side(poly([
      [0.386, 0.062], [0.402, 0.060, 0.003], [0.398, -0.082, 0.004], [0.384, -0.084],
    ], 0.002), 0.037, { bevel: 0.0024 });
    m.use(BLUED_DARK);
    for (let i = 0; i < 8; i++) {
      m.at([0, 0.046 - i * 0.016, 0.402], null, () => m.box(0.030, 0.0035, 0.0025, 0.0005));
    }

    // Hanging rear steel sling swivel loop beneath the stock toe.
    m.use(STEEL_BRIGHT);
    m.at([0, -0.072, 0.340], null, () => m.box(0.010, 0.010, 0.016, 0.0012));
    m.tube([
      [-0.006, -0.076, 0.340], [-0.006, -0.092, 0.344], [0, -0.095, 0.344],
      [0.006, -0.092, 0.344], [0.006, -0.076, 0.340],
    ], 0.0020, { seg: 6 });
  });

  // Mod stock (`harrowStock`): Swedish AK5 folding steel skeleton stock (shown unfolded).
  m.part('stockFold', [0, 0, 0], () => {
    // Heavy machined blued-steel folding hinge block bolted to the rear receiver cap.
    m.use(BLUED_DARK);
    m.at([0, 0.030, 0.158], null, () => m.box(0.041, 0.068, 0.028, 0.002));
    // Vertical folding knuckle cylinder on the right side (AK5 folds to the right) + release latch button on the left.
    m.use(BLUED);
    m.at([0.022, 0.030, 0.168], [Math.PI / 2, 0, 0], () => m.cyl(0.0072, 0.066, 16));
    m.use(STEEL_BRIGHT);
    m.at([0.022, 0.030, 0.168], [Math.PI / 2, 0, 0], () => m.cyl(0.0034, 0.074, 12));
    m.at([-0.0215, 0.026, 0.162], null, () => m.box(0.004, 0.020, 0.012, 0.001));

    // Classic Swedish AK5 open triangular/trapezoidal steel skeleton struts.
    m.use(BLUED);
    // Straight upper tubular cheek strut (with slight oval rib profile).
    m.tube([[0, 0.056, 0.170], [0, 0.054, 0.370]], 0.0102, { seg: 14 });
    // Swept lower diagonal tubular strut from hinge bottom to buttpad toe.
    m.tube([[0, 0.004, 0.170], [0, -0.024, 0.255], [0, -0.068, 0.370]], 0.0086, { seg: 12 });
    // Front angled gusset strut reinforcing the hinge triangle.
    m.use(BLUED_DARK);
    m.tube([[0, 0.052, 0.215], [0, -0.004, 0.195]], 0.0055, { seg: 10 });
    // Rear vertical steel butt frame bar connecting upper and lower struts.
    m.use(BLUED);
    m.side(poly([
      [0.362, 0.062], [0.378, 0.062, 0.003], [0.378, -0.076, 0.003], [0.362, -0.076],
    ], 0.002), 0.026, { bevel: 0.0022 });

    // Ribbed black rubber AK5 buttpad bolted to the steel skeleton rear bar.
    m.use(F.rubber);
    m.side(poly([
      [0.376, 0.064], [0.394, 0.060, 0.004], [0.392, -0.078, 0.004], [0.376, -0.078],
    ], 0.002), 0.032, { bevel: 0.0026 });
    m.use(BLUED_DARK);
    for (let i = 0; i < 7; i++) {
      m.at([0, 0.044 - i * 0.018, 0.394], null, () => m.box(0.024, 0.0032, 0.0022, 0.0004));
    }
    // Left-side recessed sling loop at rear of upper strut.
    m.use(STEEL_BRIGHT);
    m.at([-0.012, 0.036, 0.360], null, () => m.box(0.006, 0.022, 0.008, 0.001));
  });
}

/**
 * Standard, short (MP5 Navy & MP5SD), and long (sage-green slotted shroud) barrel/handguard assemblies,
 * plus the shared shifting muzzle mount holding the 3-prong flash hider, ported brake, and octagonal-collar suppressor.
 */
function barrels(m: Mesher): void {
  // 1. Default barrel (`barrelStd`, hidden by `harrowShort` and `harrowLong`):
  //    Galil-style flatter slab-sided walnut handguard + G3 cocking tube + hooded front sight + heavy barrel.
  m.part('barrelStd', [0, 0, 0], () => {
    // Flatter, slab-sided Galil-style walnut handguard (NOT round): crisp flat lower belly, straight slab flanks, chamfered top shoulder.
    const galilProf = poly([
      [-0.0175, 0.012], [0.0175, 0.012], [0.0222, 0.021, 0.0025], [0.0222, 0.056, 0.0025],
      [0.0150, 0.064, 0.0022], [-0.0150, 0.064, 0.0022], [-0.0222, 0.056, 0.0025], [-0.0222, 0.021, 0.0025],
    ], 0.0018);
    m.use(F.walnut);
    m.at([0, 0, -0.278], null, () => m.front(galilProf, 0.246, { bevel: 0.0022 }));

    // Subtle longitudinal finger relief groove carved into both flat walnut slab flanks.
    m.use(F.walnutDark);
    m.mirror(() => {
      m.at([0.0218, 0.034, -0.278], null, () => m.box(0.0014, 0.008, 0.210, 0.0005));
    });

    // Three crisp dark elongated cooling vent slots along the upper side of the walnut handguard (spine-v2-hero.png).
    m.use(F.black);
    m.mirror(() => {
      for (const z of [-0.245, -0.295, -0.345]) {
        m.at([0.0214, 0.050, z], null, () => m.box(0.0028, 0.0072, 0.034, 0.0012));
      }
      // Flush blued steel accessory rail pad at z = -0.335 for clean weapon light / laser clamping.
      m.use(BLUED_DARK);
      m.at([0.0224, 0.038, -0.335], null, () => m.box(0.0024, 0.011, 0.038, 0.0005));
      m.use(F.black);
    });

    // Heavy blued steel rear handguard ferrule collar and front retainer band.
    m.use(BLUED_DARK);
    m.at([0, 0.039, -0.152], null, () => m.front(poly([
      [-0.0232, -0.028], [0.0232, -0.028], [0.0232, 0.026], [0.0155, 0.038], [-0.0155, 0.038], [-0.0232, 0.026],
    ], 0.002), 0.014, { bevel: 0.0014 }));
    m.at([0, 0.039, -0.402], null, () => m.front(poly([
      [-0.0226, -0.028], [0.0226, -0.028], [0.0226, 0.026], [0.0148, 0.036], [-0.0148, 0.036], [-0.0226, 0.026],
    ], 0.002), 0.014, { bevel: 0.0014 }));

    // Forward G3 cocking tube + hooded ring front sight + heavy brushed blued barrel.
    cockingTube(m, FRONT_SIGHT_STD, CHARGE_REST_Z + CHARGE_TRAVEL);
    frontSightAssembly(m, FRONT_SIGHT_STD);

    m.use(BLUED_BARREL);
    const barStart = -0.436;
    m.at([0, BORE, (barStart + TIP_AT) * 0.5], null, () => m.cyl(0.0102, barStart - TIP_AT, 20));
    m.use(BLUED_DARK);
    m.at([0, BORE, TIP_AT + 0.004], null, () => m.cyl(0.0112, 0.008, 20));
  });

  // 2. Short barrel (`barrelShort`, `harrowShort`): contains BOTH `shortNavy` (MP5 Navy sage handguard)
  //    AND `shortSd` (MP5SD slim ribbed sage handguard + fat integral suppressor, shown only when `harrowCan` is also fitted).
  m.part('barrelShort', [0, 0, 0], () => {
    const shortNotchZ = CHARGE_REST_Z + SHORT_CHARGE_SHIFT + CHARGE_TRAVEL;

    // 2a. MP5 Navy wide rounded sage-green polymer handguard + chunky short battle-rifle barrel (`shortNavy`, hidden by `harrowCan`).
    m.part('shortNavy', [0, 0, 0], () => {
      // Iconic MP5 Navy "tropical" wide polymer forearm: plump rounded underside sweeping smoothly upward
      // toward the muzzle, upper longitudinal finger-rest shelf, flared front hand-stop lip, and front cross-pin boss.
      const navyProf = curve([
        [-0.0145, 0.061], [-0.0205, 0.055], [-0.0260, 0.040], [-0.0235, 0.021],
        [-0.0115, 0.0118], [0.0, 0.0110], [0.0115, 0.0118], [0.0235, 0.021],
        [0.0260, 0.040], [0.0205, 0.055], [0.0145, 0.061],
      ], 4);
      m.use(SAGE);
      // Slight upward nose pitch (-0.032 rad) gives the signature tapered MP5 Navy belly sweep toward the front sight!
      m.at([0, 0.001, -0.258], [0.032, 0, 0], () => m.front(navyProf, 0.208, { bevel: 0.0048, smooth: 58 }));

      // Sculpted upper longitudinal finger-rest shelf & subtly recessed dark grip groove along both flanks.
      m.use(SAGE_DARK);
      m.mirror(() => {
        m.at([0.0226, 0.0515, -0.258], [0.028, 0, 0], () => m.box(0.0042, 0.0052, 0.184, 0.0014));
      });
      // Wide stippled polymer palm swell along the lower curve + flared MP5 Navy front hand-stop chin.
      m.use(SAGE_GRIP);
      m.mirror(() => {
        m.at([0.0252, 0.034, -0.256], [0.030, 0, 0], () => m.box(0.0032, 0.019, 0.168, 0.0014));
      });
      m.use(SAGE);
      m.at([0, 0.017, -0.354], [0.42, 0, 0], () => m.box(0.039, 0.012, 0.018, 0.0032));
      // Front MP5 Navy retaining cross-pin boss on both flanks.
      m.mirror(() => {
        m.use(SAGE_DARK);
        m.at([0.0215, 0.056, -0.352], [0, Math.PI / 2, 0], () => m.cyl(0.0052, 0.004, 14, 0.0008));
        m.use(BLUED_DARK);
        m.at([0.0238, 0.056, -0.352], [0, Math.PI / 2, 0], () => m.cyl(0.0030, 0.002, 12, 0.0004));
      });

      // Heavy blued steel trunnion collar & front retainer ring (keeping battle-rifle heft).
      m.use(BLUED_DARK);
      m.at([0, 0.039, -0.152], null, () => m.front(poly([
        [-0.0245, -0.028], [0.0245, -0.028], [0.0245, 0.025], [0.0155, 0.038], [-0.0155, 0.038], [-0.0245, 0.025],
      ], 0.0025), 0.014, { bevel: 0.0016 }));
      m.at([0, 0.039, -0.366], null, () => m.front(poly([
        [-0.0238, -0.026], [0.0238, -0.026], [0.0238, 0.024], [0.0150, 0.035], [-0.0150, 0.035], [-0.0238, 0.024],
      ], 0.0025), 0.014, { bevel: 0.0016 }));

      // Short cocking tube, heavy front sight assembly, and chunky heavy battle-rifle stub barrel.
      cockingTube(m, FRONT_SIGHT_SHORT, shortNotchZ);
      frontSightAssembly(m, FRONT_SIGHT_SHORT);

      m.use(BLUED_BARREL);
      m.at([0, BORE, (FRONT_SIGHT_SHORT + TIP_SHORT) * 0.5], null, () => m.cyl(0.0112, FRONT_SIGHT_SHORT - TIP_SHORT, 22));
      m.use(BLUED_DARK);
      m.at([0, BORE, TIP_SHORT + 0.004], null, () => m.cyl(0.0124, 0.009, 22));
    });

    // 2b. MP5SD look (`shortSd`, visible ONLY when both `harrowShort` + `harrowCan` are fitted):
    //     Slim cylindrical ribbed sage-green SD shroud + fat integral-looking blued suppressor emerging out the front!
    m.part('shortSd', [0, 0, 0], () => {
      // Heavy blued steel rear trunnion adapter collar.
      m.use(BLUED_DARK);
      m.at([0, 0.044, -0.154], null, () => m.cyl(0.0268, 0.018, 24));
      // Slim cylindrical sage-green polymer SD handguard centered slightly under bore for clean grip height (y = 0.042, r = 0.0252).
      m.use(SAGE);
      m.at([0, 0.041, -0.262], null, () => m.cyl(0.0248, 0.204, 26));
      // Fourteen crisp circumferential MP5SD grip ribs in sage polymer + recessed dark grooves.
      for (let i = 0; i < 14; i++) {
        const z = -0.172 - i * 0.0138;
        m.use(SAGE_GRIP);
        m.at([0, 0.041, z], null, () => m.cyl(0.0268, 0.0076, 26, 0.0012));
        m.use(SAGE_DARK);
        m.at([0, 0.041, z - 0.0068], null, () => m.cyl(0.0242, 0.0036, 24, 0.0004));
      }
      // Front blued steel SD shroud bezel ring where the fat integral suppressor exits.
      m.use(BLUED_DARK);
      m.at([0, 0.042, -0.366], null, () => m.pipe(0.0256, 0.0196, 0.014, 26));

      // Shortened cocking tube & hooded ring front sight straddling the SD shroud.
      cockingTube(m, FRONT_SIGHT_SHORT, shortNotchZ);
      frontSightAssembly(m, FRONT_SIGHT_SHORT, false);
      // Heavy front sight bridge collar hugging the fat integral suppressor cleanly.
      m.use(BLUED_DARK);
      m.at([0, BORE, FRONT_SIGHT_SHORT], null, () => m.pipe(0.0226, 0.0195, 0.022, 24));

      // Fat integral-looking blued-steel MP5SD suppressor running from inside the SD shroud (-0.358) to the mouth (-0.644 = TIP_SHORT - CAN_LEN).
      const sdEnd = TIP_SHORT - CAN_LEN;
      const sdStart = -0.358;
      m.use(BLUED_BARREL);
      m.at([0, BORE, (sdStart + sdEnd) * 0.5], null, () => m.cyl(0.0195, sdStart - sdEnd, 28));
      // Subtle stepped welded baffle ring bands and recessed end-cap crown.
      m.use(BLUED_DARK);
      for (const z of [-0.435, -0.520, -0.605]) {
        m.at([0, BORE, z], null, () => m.cyl(0.0201, 0.0045, 28, 0.0008));
      }
      m.at([0, BORE, sdEnd + 0.004], null, () => m.pipe(0.0195, 0.0085, 0.009, 28));
      m.use(F.black);
      m.at([0, BORE, sdEnd + 0.003], null, () => m.cyl(0.0085, 0.006, 18, 0));
    });
  });

  // 3. Long barrel (`barrelLong`, `harrowLong`, hides `barrelStd`):
  //    Matches spine-v2-long-barrel.png & blueprint, rendered in Awl's light sage green polymer!
  m.part('barrelLong', [0, 0, 0], () => {
    const longNotchZ = CHARGE_REST_Z + LONG_CHARGE_SHIFT + CHARGE_TRAVEL;
    // Inner dark barrel liner visible behind the upper cooling slots & angled gills.
    m.use(F.black);
    m.at([0, BORE + 0.004, -0.350], null, () => m.cyl(0.0155, 0.390, 16));

    // Upper slotted sage-green polymer shroud (y = 0.041..0.066, z = -0.154..-0.542):
    // 4 elongated horizontal vents + 4 angled front cooling gills per side!
    const upperSide = poly([
      [-0.154, 0.041], [-0.542, 0.041], [-0.542, 0.065], [-0.154, 0.065],
    ], 0.0015);
    const upperHoles: V2[][] = [
      slot(-0.220, 0.055, -0.264, 0.055, 0.0038, 3),
      slot(-0.280, 0.055, -0.324, 0.055, 0.0038, 3),
      slot(-0.340, 0.055, -0.384, 0.055, 0.0038, 3),
      slot(-0.400, 0.055, -0.436, 0.055, 0.0038, 3),
      // Four iconic forward-slanted gill vents near the muzzle end (spine-v2-long-barrel.png).
      slot(-0.456, 0.047, -0.464, 0.060, 0.0032, 3),
      slot(-0.474, 0.047, -0.482, 0.060, 0.0032, 3),
      slot(-0.492, 0.047, -0.500, 0.060, 0.0032, 3),
      slot(-0.510, 0.047, -0.518, 0.060, 0.0032, 3),
    ];
    m.use(SAGE);
    m.mirror(() => {
      m.at([0.0195, 0, 0], null, () => m.side(upperSide, 0.0055, { bevel: 0.001, holes: upperHoles }));
    });
    // Beveled sage polymer top shoulder strips flanking the cocking tube.
    m.at([0, 0.0635, -0.348], null, () => m.box(0.036, 0.006, 0.388, 0.0014));

    // Lower ribbed sage-green polymer forearm (y = 0.012..0.042, z = -0.154..-0.542).
    const lowerProf = poly([
      [-0.0175, 0.012], [0.0175, 0.012], [0.0222, 0.022, 0.0025], [0.0222, 0.042],
      [-0.0222, 0.042], [-0.0222, 0.022, 0.0025],
    ], 0.0016);
    m.use(SAGE_DARK);
    m.at([0, 0, -0.348], null, () => m.front(lowerProf, 0.388, { bevel: 0.002 }));

    // Sixteen crisp transverse grip ribs running along the lower sage forearm.
    for (let i = 0; i < 16; i++) {
      const z = -0.174 - i * 0.0228;
      m.use(SAGE_GRIP);
      m.at([0, 0.026, z], null, () => m.box(0.0458, 0.025, 0.0115, 0.0014));
    }

    // Short forward Picatinny under-rail underneath the long forearm (spine-v2-long-barrel.png) + flush side accessory pads.
    m.at([0, 0.0125, 0], [0, 0, Math.PI], () => rail(m, -0.388, -0.532, 0.021, BLUED_DARK));
    m.mirror(() => {
      m.use(BLUED_DARK);
      m.at([0.0226, 0.038, -0.475], null, () => m.box(0.0024, 0.011, 0.044, 0.0005));
    });

    // Heavy blued steel rear trunnion ferrule and front retainer collar.
    m.use(BLUED_DARK);
    m.at([0, 0.039, -0.152], null, () => m.front(poly([
      [-0.0235, -0.028], [0.0235, -0.028], [0.0235, 0.026], [0.0155, 0.038], [-0.0155, 0.038], [-0.0235, 0.026],
    ], 0.002), 0.014, { bevel: 0.0014 }));
    m.at([0, 0.039, -0.545], null, () => m.front(poly([
      [-0.0230, -0.028], [0.0230, -0.028], [0.0230, 0.026], [0.0150, 0.036], [-0.0150, 0.036], [-0.0230, 0.026],
    ], 0.002), 0.015, { bevel: 0.0014 }));

    // Extended G3 cocking tube + forward hooded front sight + long heavy blued precision barrel.
    cockingTube(m, FRONT_SIGHT_LONG, longNotchZ);
    frontSightAssembly(m, FRONT_SIGHT_LONG);

    m.use(BLUED_BARREL);
    m.at([0, BORE, (FRONT_SIGHT_LONG + TIP_LONG) * 0.5], null, () => m.cyl(0.0104, FRONT_SIGHT_LONG - TIP_LONG, 22));
    // Subtle precision barrel flutes between front sight and muzzle collar.
    m.use(BLUED_DARK);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      m.at([Math.cos(a) * 0.0098, BORE + Math.sin(a) * 0.0098, (FRONT_SIGHT_LONG + TIP_LONG) * 0.5], null, () => {
        m.cyl(0.0015, FRONT_SIGHT_LONG - TIP_LONG - 0.036, 8, 0.0005);
      });
    }
    m.at([0, BORE, TIP_LONG + 0.005], null, () => m.cyl(0.0114, 0.010, 20));
  });

  // 4. Shared shifting muzzle mount: moves back by SHORT_SHIFT on `harrowShort`, forward by LONG_SHIFT on `harrowLong`.
  m.part('muzzleMount', [0, BORE, TIP_AT], () => {
    m.part('muzzleLongShift', [0, 0, 0], () => {
      // 4a. Default Vietnam-era M16A1 open three-prong flash hider (`muzzleStd`, hidden by `harrowBrake` and `harrowCan`).
      m.part('muzzleStd', [0, 0, 0], () => {
        // Knurled / hex wrench-flat blued steel base collar.
        m.use(BLUED_DARK);
        m.at([0, 0, -0.008], null, () => m.front(ngon(0, 0, 0.0118, 6, Math.PI / 6), 0.016, { bevel: 0.001 }));
        m.use(BLUED_BARREL);
        m.at([0, 0, -0.018], null, () => m.cyl(0.0108, 0.010, 18));
        // Dark recessed bore crown behind the prongs.
        m.use(F.black);
        m.at([0, 0, -0.022], null, () => m.cyl(0.0072, 0.004, 14, 0));

        // Three distinct open tapered longitudinal prongs spaced 120 deg apart (classic M16A1 orientation: bottom + upper-left + upper-right).
        m.use(BLUED_BARREL);
        for (let i = 0; i < 3; i++) {
          const ang = -Math.PI / 2 + (i * Math.PI * 2) / 3;
          m.at([0, 0, 0], [0, 0, ang], () => {
            m.at([0.0086, 0, -0.041], null, () => m.side(poly([
              [0.022, -0.0036], [-0.021, -0.0024], [-0.021, 0.0024], [0.022, 0.0036],
            ], 0.0007), 0.0042, { bevel: 0.0006 }));
          });
        }
      });

      // 4b. Spine v2 boxy twin-chamber ported muzzle brake (`brake`, `harrowBrake`).
      m.part('brake', [0, 0, 0], () => {
        m.use(BLUED_DARK);
        m.at([0, 0, -0.007], null, () => m.cyl(0.0116, 0.014, 18));
        // Chamfered rectangular blued-steel brake block with two twin side baffle windows.
        const bodyProf = poly([
          [-0.0124, -0.0088], [-0.0088, -0.0122], [0.0088, -0.0122], [0.0124, -0.0088],
          [0.0124, 0.0088], [0.0088, 0.0122], [-0.0088, 0.0122], [-0.0124, 0.0088],
        ], 0.0012);
        m.use(BLUED);
        m.at([0, 0, -0.044], null, () => m.front(bodyProf, 0.064, { bevel: 0.0016 }));
        // Dark baffle chambers carved into both flanks (2 crisp ports per side) + top gas bleed ports.
        m.use(F.black);
        for (const z of [-0.030, -0.056]) {
          m.at([0, 0, z], null, () => m.box(0.0258, 0.0142, 0.017, 0.0008));
          m.at([0, 0.0124, z], [Math.PI / 2, 0, 0], () => m.cyl(0.0034, 0.0016, 12, 0));
        }
        // Center baffle rib separating the twin chambers.
        m.use(BLUED_DARK);
        m.at([0, 0, -0.043], null, () => m.box(0.0238, 0.018, 0.006, 0.0008));
        // Bore exit crown on the flat front face.
        m.use(F.black);
        m.at([0, 0, -BRAKE_LEN + 0.0006], null, () => m.cyl(0.0072, 0.003, 16, 0));
      });

      // 4c. Heavy octagonal-collar suppressor (`can`, `harrowCan`). `canRegular` hides when `harrowShort` is fitted (MP5SD takes over).
      m.part('can', [0, 0, 0], () => {
        m.part('canRegular', [0, 0, 0], () => {
          // Machined blued-steel octagonal mounting collar (spine-v2-blueprint.png).
          m.use(BLUED);
          m.at([0, 0, -0.012], null, () => m.front(ngon(0, 0, 0.0188, 8, Math.PI / 8), 0.024, { bevel: 0.0014 }));
          // Stepped transition collar into the heavy brushed-blued suppressor cylinder.
          m.use(BLUED_DARK);
          m.at([0, 0, -0.027], null, () => m.cyl(0.0156, 0.008, 24));
          m.use(BLUED_BARREL);
          m.at([0, 0, -0.109], null, () => m.cyl(0.0166, 0.160, 28));
          // Subtle welded baffle seam rings & tapered end crown.
          m.use(BLUED_DARK);
          for (const z of [-0.072, -0.122, -0.168]) {
            m.at([0, 0, z], null, () => m.cyl(0.0170, 0.0032, 28, 0.0006));
          }
          m.at([0, 0, -CAN_LEN + 0.004], null, () => m.pipe(0.0164, 0.0078, 0.008, 28));
          m.use(F.black);
          m.at([0, 0, -CAN_LEN + 0.003], null, () => m.cyl(0.0078, 0.006, 18, 0));
        });
      });
    });
  });
}

/** Flared competition magwell funnel (`harrowMagwell`). */
function magwellMod(m: Mesher): void {
  m.part('magwell', [0, -0.042, MAG_Z], () => {
    m.use(BLUED_DARK);
    m.at([0, 0, 0], [-0.06, 0, 0], () => {
      // Flared outer collar stepping wider at the mouth for fast magazine insertion.
      m.side(poly([
        [0.052, 0.008], [0.058, -0.014, 0.003], [-0.058, -0.014, 0.003], [-0.052, 0.008],
      ], 0.0018), 0.052, { bevel: 0.002 });
      // Dark interior chute.
      m.use(F.black);
      m.at([0, -0.012, 0], null, () => m.box(0.036, 0.004, 0.088, 0.0005));
      m.mirror(() => {
        hexX(m, 0.0268, 0.001, 0.028, 1, 0.0024, STEEL_BRIGHT);
        hexX(m, 0.0268, 0.001, -0.028, 1, 0.0024, STEEL_BRIGHT);
      });
    });
  });
}

/** Straight 24-round battle rifle box mag (`magStd`) and curved 40-round extended mag (`magExt`), both animated inside `mag`. */
function magazine(m: Mesher): void {
  m.part('mag', [0, -0.012, MAG_Z], () => {
    // 24-round straight blued steel box magazine (`magStd`, hidden by `harrowMag`).
    m.part('magStd', [0, 0, 0], () => {
      m.use(BLUED_DARK);
      m.side(poly([
        [0.036, 0.034], [0.036, -0.118], [-0.036, -0.124], [-0.036, 0.034],
      ], 0.002), 0.0275, { bevel: 0.0016 });
      // Twin vertical stamped reinforcement ribs along both flanks (spine-v2-hero.png).
      m.use(BLUED);
      m.mirror(() => {
        for (const z of [-0.014, 0.014]) {
          m.at([0.0144, -0.048, z], null, () => m.box(0.0024, 0.132, 0.011, 0.0008));
        }
      });
      // Flanged steel floorplate.
      m.use(BLUED);
      m.at([0, -0.123, 0], [-0.08, 0, 0], () => m.box(0.031, 0.007, 0.078, 0.0012));
    });

    // 40-round extended curved steel box magazine (`magExt`, `harrowMag`): ~55% longer with a smooth gentle forward curve.
    m.part('magExt', [0, 0, 0], () => {
      const backWall = curve([[0.036, 0.034], [0.036, -0.060], [0.028, -0.140], [0.008, -0.214]], 6);
      const frontWall = curve([[-0.064, -0.222], [-0.044, -0.142], [-0.036, -0.060], [-0.036, 0.034]], 6);
      m.use(BLUED_DARK);
      m.side([...backWall, ...frontWall], 0.0275, { bevel: 0.0016, smooth: 30 });

      // Curved twin stamped side ribs following the extended magazine's gentle sweep.
      m.use(BLUED);
      m.mirror(() => {
        for (const dz of [-0.014, 0.014]) {
          m.tube([
            [0.0142, 0.020, dz],
            [0.0142, -0.062, dz],
            [0.0142, -0.138, dz - 0.008],
            [0.0142, -0.208, dz - 0.028],
          ], 0.0026, { seg: 8 });
        }
        // Round witness dots down the rear edge.
        m.use(F.brass);
        for (let i = 0; i < 4; i++) {
          const t = i / 3;
          m.at([0.0142, -0.065 - t * 0.120, 0.026 - t * t * 0.022], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.001, 8, 0));
        }
        m.use(BLUED);
      });
      // Reinforced floorplate pitched cleanly with the curve's end.
      m.use(BLUED);
      m.at([0, -0.220, -0.028], [-0.26, 0, 0], () => m.box(0.0315, 0.0085, 0.079, 0.0014));
    });

    // Feed lips, visible top brass 7.62 cartridge, and animated follower inside the mag mouth.
    m.use(F.black);
    m.at([0, 0.034, 0], null, () => m.box(0.023, 0.004, 0.066, 0.0004));
    m.use(F.brass);
    m.at([0, 0.032, 0.002], null, () => m.cyl(0.0048, 0.048, 12));
    m.use(F.copper);
    m.at([0, 0.032, -0.029], null, () => m.lathe([[0.0038, 0.001, 0], [0.0032, -0.006], [0.0012, -0.015], [0, -0.0165, 0]], 12, { chamfer: 0 }));
    m.part('follower', [0, 0.025, 0], () => {
      m.use(F.polymerGrey);
      m.box(0.020, 0.004, 0.060, 0.0008);
    });
  });
}

/** Cycling bolt carrier, left-side forward charging handle (on a barrel-shifting track), tuned bolt hardware, and trigger. */
function action(m: Mesher): void {
  // Bolt carrier inside the right-side ejection port (`boltStd` vs gleaming fluted chrome `boltTuned`).
  m.part('bolt', [0.0192, 0.054, -0.056], () => {
    m.part('boltStd', [0, 0, 0], () => {
      m.use(BLUED);
      m.box(0.0045, 0.0155, 0.072, 0.0009);
      m.at([0.0016, 0, 0.012], null, () => serrations(m, 5, 0.006, 0.0008, 0.011, 0.0014, BLUED_DARK));
    });

    // Tuned bolt (`harrowBolt`): gleaming fluted stainless/chrome match carrier catching the light in the port.
    m.part('boltTuned', [0, 0, 0], () => {
      m.use(CHROME_BOLT);
      m.box(0.0052, 0.0162, 0.074, 0.0009);
      // Four precision longitudinal lightening flutes along the bright carrier face.
      m.use(F.steelDark);
      for (const y of [-0.0050, -0.0017, 0.0017, 0.0050]) {
        m.at([0.0025, y, 0], null, () => m.box(0.0010, 0.0014, 0.056, 0.0002));
      }
      // Bright extractor claw notch at front.
      m.use(STEEL_BRIGHT);
      m.at([0.0022, 0.002, -0.028], null, () => m.box(0.0018, 0.005, 0.010, 0.0004));
    });
  });

  // Extra tuned-bolt receiver hardware (`boltHardware`, `harrowBolt`): machined stainless brass deflector & match pins.
  m.part('boltHardware', [0, 0, 0], () => {
    m.use(CHROME_BOLT);
    m.at([0.0235, 0.053, -0.009], null, () => m.side(poly([
      [0.008, -0.0085], [0.008, 0.0085], [-0.006, 0.0065], [-0.006, -0.0065],
    ], 0.0012), 0.0065, { bevel: 0.0012 }));
    // Bright stainless buffer plate collar on the rear receiver shoulder & upgraded stainless cross-pins.
    m.mirror(() => {
      hexX(m, 0.0208, 0.014, -0.130, 1, 0.0036, CHROME_BOLT);
      hexX(m, 0.0208, 0.006, 0.112, 1, 0.0036, CHROME_BOLT);
    });
  });

  // Forward left-side charging handle on `chargeTrack` (shifts with short/long barrels) -> `charge` (slides back) -> `chargePivot` (flicks UP into notch).
  m.part('chargeTrack', [0, TUBE_Y, CHARGE_REST_Z], () => {
    m.part('charge', [0, 0, 0], () => {
      m.part('chargePivot', [0, 0, 0], () => {
        // Default G3-style left-side charging handle (`chargeStd`, hidden by `harrowBolt`).
        m.part('chargeStd', [0, 0, 0], () => {
          m.use(BLUED_DARK);
          // Internal lug riding in the left-side cocking tube slot.
          m.at([-0.011, 0, 0], null, () => m.box(0.006, 0.0052, 0.014, 0.0006));
          // Angled folding handle arm sticking out to the left.
          m.use(BLUED);
          m.at([-0.019, 0.001, 0.002], [0, 0.25, 0], () => m.box(0.016, 0.0072, 0.010, 0.0012));
          // Ribbed cylindrical pull knob at the outer end.
          m.at([-0.027, 0.001, 0.004], [0, Math.PI / 2, 0], () => knurl(m, 0.0058, 0.0085, BLUED_DARK, 14, 0.0005));
        });

        // Tuned bolt oversized knurled stainless match charging handle (`chargeTuned`, `harrowBolt`).
        m.part('chargeTuned', [0, 0, 0], () => {
          m.use(STEEL_BRIGHT);
          m.at([-0.011, 0, 0], null, () => m.box(0.0065, 0.0058, 0.016, 0.0007));
          m.use(CHROME_BOLT);
          m.at([-0.021, 0.001, 0.002], [0, 0.22, 0], () => m.box(0.020, 0.0082, 0.0115, 0.0014));
          // Oversized gleaming knurled stainless slap-knob!
          m.at([-0.032, 0.001, 0.004], [0, Math.PI / 2, 0], () => knurl(m, 0.0074, 0.012, CHROME_BOLT, 18, 0.0006));
          m.use(BLUED_DARK);
          m.at([-0.0382, 0.001, 0.004], [0, Math.PI / 2, 0], () => m.cyl(0.0068, 0.0015, 16, 0.0004));
        });
      });
    });
  });

  // Curved stamped trigger.
  m.part('trigger', [0, -0.008, -0.002], () => {
    m.use(BLUED_DARK);
    m.side(poly([
      [-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002],
      [0.0038, -0.0225, 0.0015], [0.0005, -0.0235, 0.001], [-0.0035, -0.0095, 0.003],
    ], 0.001), 0.0068, { bevel: 0.0007 });
  });
}

function buildHarrow(kit: Kit): { model: Model; mods: ViewDef['mods'] } {
  const m = kit.mesher();
  m.bevel = 0.0014;
  receiver(m);
  carryHandle(m);
  furniture(m);
  barrels(m);
  magwellMod(m);
  magazine(m);
  action(m);

  // Optics mounted cleanly on top of the Spine v2 carry handle channel.
  const dot = redDot(m, OPTIC_AT);
  const holo = holoSight(m, OPTIC_AT);
  const scope = acog(m, OPTIC_AT);

  // Side-mounted weapon light (left) and laser aiming module (right), flushing onto every handguard (and shifting forward on `harrowLong`).
  weaponLight(m, [-0.0365, 0.038, -0.335], -Math.PI / 2);
  weaponLam(m, [0.0365, 0.038, -0.335], Math.PI / 2);

  // Multi-pass AO so mutually exclusive barrels, muzzles, stocks, mags, bolts, and optics never cast dark shadows onto each other.
  bakeModAo(m.tree, [
    {
      on: ['stockStd', 'barrelStd', 'muzzleStd', 'magStd', 'boltStd', 'chargeStd', 'trigger', 'follower'],
      shade: [
        [''], ['stockStd'], ['barrelStd'], ['muzzleStd'], ['magStd', 'follower'],
        ['boltStd'], ['chargeStd'], ['trigger'],
        ['brake'], ['canRegular'], ['magExt'], ['magwell'], ['stockFold'],
        ['boltTuned', 'boltHardware'], ['chargeTuned'],
        ['reddot'], ['holo'], ['acog', 'acogFront'], ['light'], ['lam'],
      ],
    },
    {
      on: ['stockStd', 'magStd', 'boltStd', 'chargeStd', 'trigger'],
      shade: [['shortNavy'], ['shortSd']],
    },
    {
      on: ['stockStd', 'magStd', 'boltStd', 'chargeStd', 'trigger'],
      shade: [['barrelLong']],
    },
  ]);

  const model = new Model(m, kit.mats, {
    ao: false,
    glows: { sight: [0x7dff5a, 6], torch: TORCH, laser: LASER_GLOW, ...OPTIC_GLOWS },
  });
  acogShade(model);
  lamSocket(model);

  // Muzzle sockets (base, short, long, plus parented brake & can sockets that shift automatically with short/long barrels).
  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  model.socket('muzzleShort', [0, BORE, MUZZLE_SHORT - 0.004]);
  model.socket('muzzleLong', [0, BORE, MUZZLE_LONG - 0.004]);
  model.socket('muzzleBrake', [0, 0, -BRAKE_LEN - 0.004], [0, 0, 0], 'brake');
  model.socket('muzzleCan', [0, 0, -CAN_LEN - 0.004], [0, 0, 0], 'can');
  model.socket('eject', [0.024, 0.055, -0.056]);

  // Hand sockets: right firing grip, left handguard support (shared flush height across all 4 handguards), mag swap, and HK slap sockets.
  model.hand('gripR', [0.017, -0.054, 0.068], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [0, 0.012, -0.275]);
  model.hand('magHold', [-0.020, -0.072, -0.004], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  // Follows the charging handle back AND rotates up with `chargePivot` as it flicks into the HK lock notch.
  model.grasp('chargeHold', [-0.029, 0.002, 0.005], [0.85, -0.32, -0.38], [0.32, 0.24, -0.91], 'chargePivot');
  // Open-palm HK slap sockets parented to `chargeTrack` so they automatically match short/base/long barrel handle positions.
  model.grasp('chargeSlapReady', [-0.050, 0.082, CHARGE_TRAVEL + 0.008], [0.42, -0.90, -0.10], [0.42, 0.12, -0.90], 'chargeTrack');
  model.grasp('chargeSlapHit', [-0.032, 0.018, CHARGE_TRAVEL + 0.004], [0.45, -0.88, -0.10], [0.45, 0.14, -0.88], 'chargeTrack');

  return {
    model,
    mods: {
      // Optics FIRST so any fitted optic overrides the barrel iron-sight overrides below.
      reddot: dot,
      harrowHolo: holo,
      harrowAcog: scope,
      harrowLight: { part: 'light' },
      harrowLam: { part: 'lam', laser: 'lam', laserRange: RIFLE_LAM_RANGE },
      // Muzzle devices BEFORE barrels so `muzzleBrake` / `muzzleCan` win when stacked with short or long barrels.
      harrowBrake: { part: 'brake', hides: 'muzzleStd', muzzle: 'muzzleBrake' },
      harrowCan: { part: 'can', also: 'shortSd', hides: ['muzzleStd', 'shortNavy'], muzzle: 'muzzleCan' },
      harrowShort: {
        part: 'barrelShort',
        hides: ['barrelStd', 'canRegular'],
        muzzle: 'muzzleShort',
        moves: { part: 'muzzleMount', z: SHORT_SHIFT },
        alsoMoves: [{ part: 'chargeTrack', z: SHORT_CHARGE_SHIFT }],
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
      harrowBolt: { part: 'boltTuned', also: ['chargeTuned', 'boltHardware'], hides: ['boltStd', 'chargeStd'] },
    },
  };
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
  P.follower!.position.y -= fill(a) * 0.1;

  // Under any carry-handle optic the front tritium dot goes dark so the reticle picture stays completely clean.
  const hasOptic = Boolean(a.mods?.has('reddot') || a.mods?.has('harrowHolo') || a.mods?.has('harrowAcog'));
  a.glow('sight', hasOptic ? 0 : 1);

  // Unsuppressed short barrel (`harrowShort` without `harrowCan`): extra concussive blast jolt straight back & up (no roll/yaw).
  if (a.mods?.has('harrowShort') && !a.mods?.has('harrowCan') && a.sinceFire < 0.095) {
    const k = 1 - outQuart(a.sinceFire / 0.095);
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
  if (p < 0) return;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
  const mag = P.mag!;
  const charge = P.charge!;
  const chargePivot = P.chargePivot!;
  const h = a.left;
  h.fingerRate = 40;

  if (fromEmpty) {
    // Empty reload (1.35 s, foley: mag_out 0.25, mag_in 0.64, rack_bolt 0.81):
    // 1. Pull forward charging handle back (0.05..0.14) and flick UP into the HK lock notch (0.13..0.18).
    // 2. Swap steel box mag cleanly (out 0.25..0.38, pouch 0.38..0.48, fresh mag seats at 0.64).
    // 3. Raise open left palm above locked handle (0.68..0.77) and HK SLAP DOWN (0.78..0.84) so the bolt slams home!
    const pullBack = inOut(seg(p, 0.055, 0.145));
    const flickUp = inOut(seg(p, 0.130, 0.180));
    const slapDrop = inQuad(seg(p, 0.795, 0.825));
    const slamHome = inQuad(seg(p, 0.810, 0.852));

    const handleBack = pullBack * (1 - slamHome);
    const handleUp = flickUp * (1 - slapDrop);

    charge.position.z += handleBack * CHARGE_TRAVEL;
    chargePivot.rotation.z -= handleUp * 0.72;
    P.bolt!.position.z += handleBack * BOLT_TRAVEL;

    // Magazine drop and insertion (rocks slightly forward on removal and seats cleanly at 0.64).
    const out = seg(p, 0.25, 0.38);
    const inn = seg(p, 0.48, 0.64);
    const away = inQuad(out) * (1 - outCubic(inn));
    mag.rotation.x -= Math.min(1, away * 2.8) * 0.28;
    mag.position.y -= away * 0.36;
    mag.position.z -= away * 0.045;
    if (p > 0.39 && p < 0.47) mag.visible = false;

    const seat = p >= 0.635 ? thud(seg(p, 0.635, 0.74)) : 0;
    const slapJolt = p >= 0.815 ? thud(seg(p, 0.815, 0.93)) : 0;
    const lockPull = inOut(seg(p, 0.055, 0.145)) * (1 - inOut(seg(p, 0.145, 0.22)));

    // Steady muzzle-up presentation: ZERO roll (`gunR.z === 0`) and ZERO yaw (`gunR.y === 0`).
    const present = hold(p, 0.0, 0.10, 0.89, 1.0);
    a.gunR.x += present * 0.13 + seat * 0.036 - slapJolt * 0.046 - lockPull * 0.022;
    a.gunP.x -= present * 0.022;
    a.gunP.y += present * 0.024 + seat * 0.012 - slapJolt * 0.014;
    a.gunP.z += present * 0.042 + lockPull * 0.012 - slapJolt * 0.015;

    // Left hand choreography: gripL -> chargeHold (pull + flick up) -> magHold -> pouchL -> magHold -> chargeSlapReady -> chargeSlapHit -> gripL.
    h.to('chargeHold', inOut(seg(p, 0.0, 0.055)));
    h.to('magHold', inOut(seg(p, 0.185, 0.25)));
    h.to('pouchL', inOut(seg(p, 0.35, 0.44)));
    h.to('magHold', inOut(seg(p, 0.46, 0.55)));
    h.to('chargeSlapReady', inOut(seg(p, 0.67, 0.765)));
    h.to('chargeSlapHit', inQuad(seg(p, 0.77, 0.815)));
    h.to('gripL', inOut(seg(p, 0.855, 0.98)));

    h.shape(HANDS.pinch, hold(p, 0.02, 0.06, 0.17, 0.21));
    h.shape(HANDS.cup, hold(p, 0.21, 0.26, 0.65, 0.70));
    h.shape(HANDS.open, hold(p, 0.69, 0.75, 0.835, 0.89));
  } else {
    // Tactical reload (1.053 s, round chambered; foley: mag_out 0.08, mag_in 0.60):
    // Clean, brisk magazine swap with zero gun roll or twist.
    const out = seg(p, 0.08, 0.27);
    const inn = seg(p, 0.43, 0.60);
    const away = inQuad(out) * (1 - outCubic(inn));
    mag.rotation.x -= Math.min(1, away * 2.8) * 0.28;
    mag.position.y -= away * 0.36;
    mag.position.z -= away * 0.045;
    if (p > 0.29 && p < 0.41) mag.visible = false;

    const seat = p >= 0.595 ? thud(seg(p, 0.595, 0.74)) : 0;

    // Steady muzzle-up presentation: ZERO roll (`gunR.z === 0`) and ZERO yaw (`gunR.y === 0`).
    const present = hold(p, 0.0, 0.12, 0.80, 1.0);
    a.gunR.x += present * 0.12 + seat * 0.038;
    a.gunP.x -= present * 0.020;
    a.gunP.y += present * 0.022 + seat * 0.012;
    a.gunP.z += present * 0.040;

    h.to('magHold', inOut(seg(p, 0.0, 0.08)));
    h.to('pouchL', inOut(seg(p, 0.24, 0.36)));
    h.to('magHold', inOut(seg(p, 0.41, 0.52)));
    h.to('gripL', inOut(seg(p, 0.70, 0.96)));
    h.shape(HANDS.cup, hold(p, 0.02, 0.08, 0.66, 0.74));
  }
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
    animate: clip,
  };
}
