/**
 * The Tacker: a compact futuristic cyberpunk machine pistol on key 6 (original silhouette, zero real logos).
 * Combines a flat chamfered brushed-silver upper receiver with a thin recessed glowing cyan accent line,
 * brushed-silver rear armor cheek wrap, front black top rail strip, short black slotted front handguard,
 * a low rounded slab-sided brushed-silver loop carry handle with an elongated oval window and a dark steel
 * T-shaped charging handle tucked cleanly underneath it (pulled straight back on empty reloads, skipped on
 * tactical reloads), and a matte-black polymer lower with a recessed cyan round counter and grip-fed magazine.
 *
 * Arrives stockless with its compact front grip folded flush forward under the slotted handguard.
 * Three stock holds (`tackerStock`, driven in both `clip` and `dress` so first-person and shop studio agree):
 *   1. Stock + other hand free: the skeletal brushed-silver twin-rail stock extends rearward, the compact front
 *      vertical grip swings down vertical for the support hand (`foregripL`), and the gun shoulders two-handed.
 *   2. Stock + Akimbo: both right and left guns keep the stock attached and retracted along the receiver flanks
 *      (clearly visible, zero camera poke), front grip folded up, held one-handed in standard akimbo stance.
 *   3. Stock + Riot Shield: right gun stays one-handed with stock attached and retracted, front grip folded up,
 *      while the off-arm carries the shield.
 */
import * as THREE from 'three';
import type { ModId } from '../../../core/gameplay';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import { circle, poly, rect, slot, type V2 } from '../kit/shapes';
import { hexX, knurl, rail, screwX, serrations } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ModLook, ViewDef } from '../def';
import { HANDS } from '../poses';
import { drawCount, pullTrigger } from './common';
import { TORCH, weaponLight } from './light';
import { OPTIC_GLOWS, openReflex } from './optics';
import { animateRiotShield, attachRiotShieldHand, buildRiotShield } from './shield';

// ---------------------------------------------------------------------------------------------
// Dimensions (metres; origin at upper-rear trigger/grip junction, muzzle toward -Z, up +Y)
// ---------------------------------------------------------------------------------------------
const BORE = 0.044;
const REC_REAR = 0.102;
const REC_NOSE = -0.154;
const REC_FRONT = -0.174;
const REC_HW = 0.018;
const LOWER_TOP = 0.024;
const UPPER_TOP = 0.062;

const CARRY_TOP = 0.097;
const SIGHT_Y = 0.1032;
const FRONT_SIGHT_Z = -0.094;
const REAR_SIGHT_Z = 0.046;

const MUZZLE_BARREL = -0.200;
const COMP_END = -0.236;
const CAN_END = -0.326;

const CHARGE_TRAVEL = 0.062;
const BOLT_TRAVEL = 0.036;
const STOCK_EXTEND = 0.165;
const FOREGRIP_FOLD_RAD = Math.PI * 0.49;
const GRIP_RAKE = 0.21;

const LAM_POS: V3 = [0.0228, 0.011, -0.110];
const LAM_EMIT_LOCAL: V3 = [0.0028, 0.0, -0.028];

// ---------------------------------------------------------------------------------------------
// Finishes (matte black polymer + shiny brushed silver steel + Ultramag-style nitride & titanium)
// ---------------------------------------------------------------------------------------------
const SILVER: Finish = { color: 0xc8ced6, rough: 0.24, metal: 1.0, wear: 0.06, kind: Kind.satin };
const NITRIDE: Finish = { color: 0x737b85, rough: 0.30, metal: 0.90, wear: 0.16, kind: Kind.brushed };
const TITANIUM: Finish = { color: 0x353a42, rough: 0.32, metal: 0.92, wear: 0.22, kind: Kind.brushed };
const POLYMER: Finish = { color: 0x1a1c20, rough: 0.56, metal: 0.04, wear: 0.26 };
const GRIP_STIPPLE: Finish = { color: 0x1f2228, rough: 0.82, metal: 0.02, wear: 0.14, kind: Kind.stipple };

const AMMO_AP: Finish = { color: 0x4ca8d8, rough: 0.26, metal: 0.92, wear: 0.1 };
const AMMO_HP: Finish = { color: 0xc8452c, rough: 0.30, metal: 0.85, wear: 0.12 };
const AMMO_PLUSP: Finish = { color: 0xd4ad48, rough: 0.22, metal: 0.96, wear: 0.08 };

/** Helper: true when the retracting stock should extend rearward and the front grip swing down. */
function stockExtended(mods: ReadonlySet<ModId> | null | undefined): boolean {
  return mods?.has('tackerStock') === true && !mods.has('tackerAkimbo') && !mods.has('tackerShield');
}

/** Builds a clean closed 2D ribbon polygon of half-width `hw` along an open polyline (for continuous recessed traces). */
function ribbon(pts: readonly V2[], hw: number): V2[] {
  const n = pts.length;
  const normals: V2[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0];
    const dy = pts[i + 1]![1] - pts[i]![1];
    const len = Math.hypot(dx, dy) || 1;
    normals.push([-dy / len, dx / len]);
  }
  const left: V2[] = [];
  const right: V2[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    let nx: number, ny: number, scale = 1;
    if (i === 0) {
      [nx, ny] = normals[0]!;
    } else if (i === n - 1) {
      [nx, ny] = normals[n - 2]!;
    } else {
      const a = normals[i - 1]!;
      const b = normals[i]!;
      const mx = a[0] + b[0];
      const my = a[1] + b[1];
      const ml = Math.hypot(mx, my) || 1;
      nx = mx / ml;
      ny = my / ml;
      const dot = nx * a[0] + ny * a[1];
      scale = 1 / Math.max(0.45, dot);
    }
    left.push([p[0] + nx * hw * scale, p[1] + ny * hw * scale]);
    right.push([p[0] - nx * hw * scale, p[1] - ny * hw * scale]);
  }
  return [...left, ...right.reverse()];
}

// ---------------------------------------------------------------------------------------------
// Matte-Black Polymer Lower, Short Slotted Front Handguard, Digital Counter & Pistol Grip
// ---------------------------------------------------------------------------------------------
function lowerFrame(m: Mesher): void {
  // Main matte-black polymer lower chassis: sleek and clean ahead of the trigger guard (no forward magwell).
  m.use(POLYMER);
  const lowerCore = poly([
    [REC_REAR - 0.002, LOWER_TOP + 0.002],
    [REC_REAR - 0.002, 0.004, 0.0025],
    [0.082, 0.002, 0.0025],
    [0.068, -0.005, 0.0025],
    [0.016, -0.005, 0.002],
    [-0.056, -0.005, 0.002],
    [-0.062, -0.008, 0.002],
    [REC_NOSE, -0.008, 0.0025],
    [REC_NOSE, LOWER_TOP + 0.002],
  ], 0.0014);
  m.side(lowerCore, REC_HW * 1.90, { bevel: 0.0014 });

  // Short matte-black slotted lower handguard wrapping under the forward receiver (z = -0.155 to -0.056).
  m.use(POLYMER);
  const hgSec = poly([
    [-REC_HW - 0.0012, LOWER_TOP + 0.001],
    [REC_HW + 0.0012, LOWER_TOP + 0.001],
    [REC_HW + 0.0012, -0.004, 0.002],
    [REC_HW - 0.0038, -0.010, 0.002],
    [-REC_HW + 0.0038, -0.010, 0.002],
    [-REC_HW - 0.0012, -0.004, 0.002],
  ], 0.001);
  m.at([0, 0, -0.1055], null, () => m.front(hgSec, 0.099, { bevel: 0.0013 }));

  // Two stacked pairs of horizontal recessed ventilation slots on both flanks of the short black handguard.
  m.mirror(() => {
    for (const sy of [0.0145, 0.0045]) {
      for (const sz of [-0.132, -0.088]) {
        m.use(TITANIUM);
        m.at([REC_HW + 0.0005, sy, sz], [0, Math.PI / 2, 0], () => {
          m.prism(slot(-0.015, 0, 0.015, 0, 0.0023), 0.0024, { bevel: 0.0005 });
        });
        m.use(F.black);
        m.at([REC_HW + 0.0010, sy, sz], [0, Math.PI / 2, 0], () => {
          m.prism(slot(-0.0138, 0, 0.0138, 0, 0.0015), 0.0018, { bevel: 0 });
        });
      }
    }
    // Lower handguard mounting fastener just behind the slots.
    hexX(m, REC_HW + 0.0002, 0.016, -0.058, 1, 0.0022, TITANIUM);
  });

  // Short matte-black under-rail beneath the slotted handguard (between muzzle nose and trigger guard).
  m.at([0, -0.010, -0.106], [0, 0, Math.PI], () => rail(m, -0.044, 0.044, 0.014, POLYMER));

  // Recessed cyan digital round counter on the left matte-black lower frame right above the trigger guard.
  m.at([-REC_HW + 0.0002, 0.0145, -0.025], [0, -Math.PI / 2, 0], () => {
    m.use(TITANIUM);
    m.prism(rect(-0.0135, -0.0066, 0.0135, 0.0066, 0.0012), 0.0022, {
      bevel: 0.0004,
      holes: [rect(-0.0112, -0.0048, 0.0112, 0.0048, 0.0005)],
    });
    m.use(F.black);
    m.at([0, 0, -0.0005], null, () => m.prism(rect(-0.0114, -0.0050, 0.0114, 0.0050, 0.0004), 0.001, { bevel: 0 }));
    m.at([0, 0, 0.0002], null, () => m.screen('ammo', 0.0218, 0.0094));
  });

  // Compact rounded-rectangular polymer trigger guard.
  m.use(POLYMER);
  const guardOuter = poly([
    [0.014, -0.004], [0.014, -0.032, 0.0045], [0.004, -0.039, 0.0045],
    [-0.044, -0.039, 0.0045], [-0.054, -0.026, 0.0045], [-0.054, -0.004],
  ], 0.0013);
  const guardHole = poly([
    [0.008, -0.007], [0.008, -0.029, 0.003], [0.001, -0.0335, 0.003],
    [-0.040, -0.0335, 0.003], [-0.047, -0.023, 0.003], [-0.047, -0.007],
  ], 0.001);
  m.side(guardOuter, 0.0155, { bevel: 0.0011, holes: [guardHole] });

  // Ergonomic matte-black pistol grip (magazine inserts strictly inside this grip).
  m.at([0, -0.004, 0.048], [GRIP_RAKE, 0, 0], () => {
    m.use(POLYMER);
    const gripBody = poly([
      [-0.022, 0.006], [0.027, 0.006],
      [0.031, -0.018, 0.004], [0.027, -0.062, 0.006], [0.024, -0.109, 0.003],
      [-0.021, -0.109, 0.003], [-0.024, -0.066, 0.005], [-0.020, -0.020, 0.005],
    ], 0.0016);
    m.side(gripBody, 0.0308, { bevel: 0.0028 });

    // Subtle contoured lower grip heel collar framing the magazine mouth.
    m.at([0, -0.108, 0.001], null, () => m.front(rect(-0.0168, -0.0042, 0.0168, 0.0042, 0.002), 0.049, { bevel: 0.001 }));
    m.use(F.black);
    m.at([0, -0.1105, 0.001], null, () => m.box(0.023, 0.004, 0.039, 0.0005));

    // Recessed micro-grid stippled grip side panels on both flanks.
    m.use(GRIP_STIPPLE);
    m.mirror(() => m.at([0.0156, -0.056, 0.002], null, () => {
      const panel = poly([
        [-0.0155, 0.040], [0.0165, 0.038], [0.0185, -0.006, 0.003],
        [0.0155, -0.041, 0.003], [-0.0155, -0.041, 0.003], [-0.0175, -0.008, 0.003],
      ], 0.0012);
      m.side(panel, 0.0020, { bevel: 0.0006 });
    }));
    // Front & backstrap subtle tactile ridges.
    for (let i = 0; i < 6; i++) {
      m.at([0, -0.030 - i * 0.0115, -0.0222], null, () => m.box(0.018, 0.0035, 0.002, 0.0006));
      m.at([0, -0.026 - i * 0.012, 0.0268 - i * 0.0004], null, () => m.box(0.018, 0.004, 0.002, 0.0006));
    }

    // Ambidextrous dark-titanium paddle magazine release right behind the trigger guard.
    m.use(TITANIUM);
    m.mirror(() => m.at([0.0164, -0.010, -0.016], null, () => m.box(0.0034, 0.010, 0.010, 0.0008)));
  });

  // Curved dark-titanium trigger pivoting inside the guard.
  m.part('trigger', [0, -0.007, -0.016], () => {
    m.use(TITANIUM);
    const blade = poly([
      [-0.0025, 0], [0.003, 0], [0.0035, -0.011, 0.002],
      [-0.001, -0.022, 0.002], [-0.005, -0.020, 0.0015], [-0.002, -0.011, 0.002],
    ], 0.0006);
    m.side(blade, 0.0046, { bevel: 0.0006 });
  });

  // Receiver cross-pins & subtle selector switch on the matte-black lower.
  m.mirror(() => {
    screwX(m, REC_HW - 0.0004, 0.013, 0.012, 1, 0.0024, TITANIUM);
    screwX(m, REC_HW - 0.0004, 0.015, -0.048, 1, 0.0022, TITANIUM);
  });
}

// ---------------------------------------------------------------------------------------------
// Brushed-Silver Flat Upper Receiver, Cyan Inset Line, Rear Wrap Armor & Chamfered Nose
// ---------------------------------------------------------------------------------------------
function upperReceiver(m: Mesher): void {
  // 1. Main flat brushed-silver chamfered upper receiver body (z = -0.154 to +0.102).
  // Octagonal cross-section matching the orthographic front/rear blueprint.
  const upperSec = poly([
    [-REC_HW, LOWER_TOP],
    [REC_HW, LOWER_TOP],
    [REC_HW, 0.052, 0.0018],
    [REC_HW - 0.0056, UPPER_TOP, 0.0016],
    [-REC_HW + 0.0056, UPPER_TOP, 0.0016],
    [-REC_HW, 0.052, 0.0018],
  ], 0.001);
  m.use(SILVER);
  m.at([0, 0, (REC_REAR + REC_NOSE) / 2], null, () => {
    m.front(upperSec, REC_REAR - REC_NOSE, { bevel: 0.0013 });
  });

  // Subtle dark-nitride lower bevel trim strip separating silver upper and black lower.
  m.use(NITRIDE);
  m.mirror(() => {
    m.at([REC_HW - 0.0004, LOWER_TOP + 0.0012, -0.065], null, () => m.box(0.0018, 0.0032, 0.174, 0.0004));
  });

  // 2. Signature rear brushed-silver wrap armor cheek plates (z = +0.020 to +0.102) with 45-deg forward step,
  // recessed dark hex socket bolts, and mid-height latch slot (matching v3 concepts).
  const cheekSide = poly([
    [REC_REAR, 0.0535, 0.0015],
    [0.032, 0.0535, 0.0018],
    [0.020, 0.038, 0.002],
    [0.020, 0.024, 0.0015],
    [0.044, 0.024, 0.002],
    [0.058, 0.015, 0.002],
    [0.088, 0.015, 0.002],
    [REC_REAR, 0.007, 0.0018],
  ], 0.001);
  m.mirror(() => {
    m.use(SILVER);
    m.at([REC_HW + 0.0006, 0, 0], null, () => m.side(cheekSide, 0.0034, { bevel: 0.0008 }));
    // Two crisp recessed dark hex socket screws at top-rear and bottom-rear of the cheek wrap.
    hexX(m, REC_HW + 0.0024, 0.045, 0.091, 1, 0.0028, TITANIUM);
    hexX(m, REC_HW + 0.0024, 0.014, 0.091, 1, 0.0028, TITANIUM);
    // Small dark rectangular latch slot mid-cheek.
    m.use(F.black);
    m.at([REC_HW + 0.0022, 0.042, 0.056], null, () => m.box(0.0012, 0.0032, 0.010, 0.0004));
  });

  // 3. Signature thin recessed glowing cyan inset line along BOTH flanks of the brushed-silver upper:
  // continuous stepped polyline from the cheek step (z = +0.020) forward to -0.128, crisp drop-and-turn
  // up the front nose chamfer (-0.148) to y = 0.053.
  const tracePts: V2[] = [
    [0.020, 0.0315],
    [-0.128, 0.0315],
    [-0.134, 0.0270],
    [-0.148, 0.0485],
    [-0.148, 0.0535],
  ];
  const traceGroove = ribbon(tracePts, 0.0016);
  const traceCore = ribbon(tracePts, 0.00075);
  m.mirror(() => {
    m.use(F.black);
    m.at([REC_HW + 0.0002, 0, 0], null, () => m.side(traceGroove, 0.0016, { bevel: 0.0002 }));
    m.glow('led', () => m.at([REC_HW + 0.0007, 0, 0], null, () => m.side(traceCore, 0.0012, { bevel: 0 })));
  });

  // 4. Right-side beveled ejection port cutout & reciprocating dark-nitride bolt carrier.
  m.use(TITANIUM);
  m.at([REC_HW + 0.0002, 0.049, -0.028], null, () => m.box(0.0018, 0.0135, 0.046, 0.0007));
  m.use(F.black);
  m.at([REC_HW + 0.0006, 0.049, -0.028], null, () => m.box(0.0016, 0.0105, 0.041, 0.0003));
  m.part('bolt', [REC_HW - 0.0010, 0.049, -0.028], () => {
    m.use(NITRIDE);
    m.box(0.0038, 0.0096, 0.039, 0.0005);
    m.use(TITANIUM);
    m.at([0.0018, 0.001, -0.012], null, () => m.box(0.0012, 0.0038, 0.013, 0.0003));
  });

  // 5. Angular chamfered brushed-silver front nose collar block (z = -0.174 to -0.153) + subtle angled chin lug.
  m.use(SILVER);
  const noseSec = poly([
    [-REC_HW - 0.0006, 0.008],
    [REC_HW + 0.0006, 0.008],
    [REC_HW + 0.0006, 0.050, 0.0018],
    [REC_HW - 0.0062, UPPER_TOP - 0.001, 0.0015],
    [-REC_HW + 0.0062, UPPER_TOP - 0.001, 0.0015],
    [-REC_HW - 0.0006, 0.050, 0.0018],
  ], 0.001);
  m.at([0, 0, -0.1635], null, () => m.front(noseSec, 0.021, { bevel: 0.0016 }));
  // Tapered front nose cap bevel around the bore.
  m.use(NITRIDE);
  m.at([0, BORE, REC_FRONT + 0.001], null, () => {
    m.front(poly([
      [-0.013, -0.014], [0.013, -0.014], [0.014, 0.004], [0.008, 0.013],
      [-0.008, 0.013], [-0.014, 0.004],
    ], 0.0012), 0.004, { bevel: 0.001 });
  });
  // Subtle brushed-silver angled lower muzzle chin lug just ahead of the black handguard.
  m.use(SILVER);
  m.side(poly([
    [-0.153, 0.009], [-0.172, 0.009], [-0.172, -0.010, 0.0015],
    [-0.164, -0.015, 0.0015], [-0.153, -0.008],
  ], 0.001), 0.022, { bevel: 0.0012 });

  // 6. Short matte-black front picatinny top rail strip ahead of the carry handle (z = -0.152 to -0.114).
  m.at([0, UPPER_TOP, -0.133], null, () => rail(m, -0.019, 0.019, 0.016, TITANIUM));
}

// ---------------------------------------------------------------------------------------------
// Low Rounded Slab-Sided Brushed-Silver Loop Carry Handle & Tucked T-Shaped Charging Handle
// ---------------------------------------------------------------------------------------------
function carryHandleAndCharger(m: Mesher): void {
  // Low, rounded, slab-sided brushed-silver loop carry handle with long oval cutout window.
  // Gentle upward rake toward rear matching the v3 concept silhouette.
  const archOuter = poly([
    [-0.114, UPPER_TOP - 0.001],
    [-0.102, 0.072, 0.002],
    [-0.092, CARRY_TOP, 0.007],
    [0.048, CARRY_TOP + 0.0015, 0.007],
    [0.062, 0.072, 0.0025],
    [0.074, UPPER_TOP - 0.001],
  ], 0.0015);
  const archWindow = poly([
    [-0.084, 0.066, 0.005],
    [-0.078, 0.0865, 0.0065],
    [0.036, 0.088, 0.0065],
    [0.044, 0.066, 0.005],
  ], 0.0015);
  m.use(SILVER);
  m.side(archOuter, 0.0162, { bevel: 0.0015, holes: [archWindow] });

  // Recessed machined screws on front & rear carry handle feet + subtle inner window bevel trim.
  m.mirror(() => {
    screwX(m, 0.0082, UPPER_TOP + 0.0045, -0.100, 1, 0.0018, TITANIUM);
    screwX(m, 0.0082, UPPER_TOP + 0.0045, 0.056, 1, 0.0018, TITANIUM);
  });

  // Dark recessed top rail / charging slot milled along the upper deck inside the carry handle tunnel.
  m.use(TITANIUM);
  m.at([0, UPPER_TOP + 0.0010, -0.022], null, () => m.box(0.012, 0.0028, 0.136, 0.0005));
  m.use(F.black);
  m.at([0, UPPER_TOP + 0.0022, -0.022], null, () => m.box(0.0064, 0.0016, 0.124, 0.0002));

  // Recessed central sighting trough along the top bridge of the carry handle.
  m.use(TITANIUM);
  m.at([0, CARRY_TOP + 0.0006, -0.022], null, () => m.box(0.0066, 0.0018, 0.138, 0.0003));

  // Low-profile integrated open iron sights on top of the carry handle (hidden when `tackerDot` is fitted).
  m.part('irons', [0, 0, 0], () => {
    m.use(TITANIUM);
    m.mirror(() => m.at([0.0054, CARRY_TOP + 0.0038, FRONT_SIGHT_Z], null, () => {
      m.side(poly([[-0.005, -0.004], [0.006, -0.004], [0.003, 0.0052, 0.0014], [-0.004, 0.0052, 0.0014]], 0.0006), 0.0022, { bevel: 0.0004 });
    }));
    m.at([0, CARRY_TOP + 0.0028, FRONT_SIGHT_Z], null, () => m.box(0.0020, 0.0062, 0.0024, 0.0003));
    m.glow('sight', () => m.at([0, SIGHT_Y, FRONT_SIGHT_Z + 0.0012], null, () => m.box(0.0017, 0.0018, 0.0012, 0.0002)));

    m.use(TITANIUM);
    m.mirror(() => m.at([0.0050, CARRY_TOP + 0.0044, REAR_SIGHT_Z], null, () => {
      m.side(poly([[-0.005, -0.0042], [0.005, -0.0042], [0.0038, 0.0048, 0.0012], [-0.0038, 0.0048, 0.0012]], 0.0006), 0.0030, { bevel: 0.0004 });
    }));
    m.glow('rear', () => m.mirror(() => m.at([0.0048, SIGHT_Y, REAR_SIGHT_Z + 0.0040], null, () => m.box(0.0014, 0.0016, 0.0008, 0.0002))));
  });

  // T-shaped charging handle tucked cleanly underneath the loop carry handle window.
  // Slides straight back along the milled top track during empty reloads.
  m.part('charge', [0, 0.0725, -0.052], () => {
    // Dark guide sled riding in the top channel.
    m.use(NITRIDE);
    m.at([0, -0.0055, 0.004], null, () => m.box(0.0092, 0.0052, 0.032, 0.0007));
    // Curved arched finger-hook stem rising cleanly inside the oval carry handle window.
    m.use(TITANIUM);
    const hook = poly([
      [-0.004, -0.004], [0.011, -0.004], [0.013, 0.008, 0.003],
      [0.005, 0.013, 0.0025], [-0.001, 0.011, 0.002], [0.005, 0.007, 0.002],
      [0.002, 0.002], [-0.005, 0.002],
    ], 0.0008);
    m.side(hook, 0.0068, { bevel: 0.0006 });
    // Ambidextrous serrated dark-titanium T-bar wings straddling both sides of the loop window.
    m.mirror(() => m.at([0.0098, 0.0020, 0.000], null, () => {
      m.use(TITANIUM);
      m.box(0.0118, 0.0058, 0.0155, 0.001);
      m.at([0.002, -0.0045, 0.0], null, () => m.box(0.0058, 0.0115, 0.0072, 0.0008));
      // Tactile serrations on the vertical paddle face.
      m.at([0.0052, -0.0035, 0.0], null, () => serrations(m, 4, 0.0024, 0.0008, 0.0012, 0.0062, NITRIDE));
    }));
  });
}

// ---------------------------------------------------------------------------------------------
// Short Exposed Threaded Barrel, Custom Chamfered Suppressor, and Compensator
// ---------------------------------------------------------------------------------------------
function barrelAndMuzzles(m: Mesher): void {
  // Inner dark steel barrel seat flush inside the chamfered nose collar.
  m.use(F.barrel);
  m.at([0, BORE, REC_FRONT], null, () => m.cyl(0.0076, 0.012, 20, 0.0005));
  m.use(F.black);
  m.at([0, BORE, REC_FRONT - 0.004], null, () => m.cyl(0.0048, 0.006, 16, 0));

  // Default short exposed dark-gunmetal threaded barrel tip (hidden when suppressor or compensator is fitted).
  m.part('muzzleThread', [0, BORE, REC_FRONT], () => {
    m.use(TITANIUM);
    m.lathe([
      [0.0080, 0.002, 0.0004], [0.0080, -0.008, 0.0004],
      [0.0072, -0.009, 0.0003], [0.0072, -0.025, 0.0005],
      [0.0052, -0.025, 0.0004], [0.0046, -0.018, 0],
    ], 22);
    // Fine concentric machined muzzle thread rings.
    m.use(NITRIDE);
    for (let i = 0; i < 5; i++) {
      m.at([0, 0, -0.0115 - i * 0.0026], null, () => m.cyl(0.0076, 0.0012, 18, 0.0002));
    }
    m.use(F.black);
    m.at([0, 0, -0.0245], null, () => m.cyl(0.0048, 0.005, 16, 0));
  });

  // Custom-modelled angular chamfered suppressor (`tackerCan`, matching v3 kitted concept):
  // Dark-titanium thread collar -> vented brushed-silver rear block with 3 deep dark cooling slots ->
  // chamfered octagonal/rectangular brushed-silver & nitride monolith housing -> tapered muzzle crown.
  m.part('can', [0, BORE, REC_FRONT], () => {
    const octSec = (hw: number, hh: number, c: number) => poly([
      [-hw + c, hh], [hw - c, hh], [hw, hh - c],
      [hw, -hh + c], [hw - c, -hh], [-hw + c, -hh],
      [-hw, -hh + c], [-hw, hh - c],
    ], 0.0008);

    // 1. Dark-titanium cylindrical thread mount collar bridging nose to suppressor body (0 to -0.016).
    m.use(TITANIUM);
    m.at([0, 0, -0.008], null, () => m.cyl(0.0112, 0.018, 20, 0.0008));

    // 2. Stepped rear vent collar (-0.016 to -0.056) with three deep horizontal dark baffle vent slots.
    m.use(NITRIDE);
    m.at([0, 0, -0.036], null, () => m.front(octSec(0.0156, 0.0182, 0.0042), 0.040, { bevel: 0.0011 }));
    m.use(F.black);
    for (let i = 0; i < 3; i++) {
      const vz = -0.024 - i * 0.0095;
      m.mirror(() => m.at([0.0154, 0, vz], null, () => m.box(0.0024, 0.025, 0.0044, 0.0004)));
      m.at([0, 0.0180, vz], null, () => m.box(0.020, 0.0022, 0.0044, 0.0004));
      m.at([0, -0.0180, vz], null, () => m.box(0.020, 0.0022, 0.0044, 0.0004));
    }

    // 3. Forward chamfered brushed-silver & nitride octagonal monolith body (-0.056 to -0.144).
    m.use(SILVER);
    m.at([0, 0, -0.100], null, () => m.front(octSec(0.0164, 0.0192, 0.0048), 0.088, { bevel: 0.0014 }));
    // Subtle dark-nitride lower bevel contrast panel & machined side relief flute.
    m.use(NITRIDE);
    m.mirror(() => {
      m.at([0.0162, 0, -0.102], null, () => m.box(0.0016, 0.012, 0.064, 0.0005));
    });
    m.at([0, -0.0155, -0.100], null, () => m.box(0.021, 0.0072, 0.082, 0.0008));

    // 4. Tapered chamfered front endcap (-0.144 to -0.152) with recessed bore.
    m.use(TITANIUM);
    m.at([0, 0, -0.148], null, () => m.front(octSec(0.0138, 0.0162, 0.0042), 0.009, { bevel: 0.0016 }));
    m.use(F.black);
    m.at([0, 0, -0.1518], null, () => m.cyl(0.0062, 0.004, 16, 0));
  });

  // Twin-chamber angular brushed-silver & titanium compensator (`tackerComp`, hides `muzzleThread`).
  m.part('comp', [0, BORE, REC_FRONT], () => {
    const compSec = poly([
      [-0.0150, -0.016], [0.0150, -0.016],
      [0.0150, 0.010, 0.0016], [0.0100, 0.016, 0.0016],
      [-0.0100, 0.016, 0.0016], [-0.0150, 0.010, 0.0016],
    ], 0.001);
    m.use(SILVER);
    m.at([0, 0, -0.030], null, () => m.front(compSec, 0.060, { bevel: 0.0012 }));
    // Dark titanium clamping collar & deep top upward gas vents.
    m.use(TITANIUM);
    m.at([0, 0, -0.006], null, () => m.front(compSec, 0.013, { bevel: 0.0008 }));
    m.use(F.black);
    for (const pz of [-0.022, -0.044]) {
      m.at([0, 0.0156, pz], null, () => m.box(0.014, 0.0032, 0.011, 0.0004));
      m.mirror(() => m.at([0.0148, 0.001, pz], null, () => m.box(0.0024, 0.012, 0.010, 0.0004)));
    }
    m.at([0, 0, -0.0598], null, () => m.cyl(0.0065, 0.005, 16, 0));
  });
}

// ---------------------------------------------------------------------------------------------
// Grip-Fed Magazine (30-rd standard, 45-rd extended, and AP / HP / +P load collars)
// ---------------------------------------------------------------------------------------------
function magazine(m: Mesher): void {
  // Moves along the pistol grip rake axis during reload so the magazine pulls cleanly out of the grip!
  m.part('mag', [0, -0.004, 0.048], () => m.at([0, 0, 0], [GRIP_RAKE, 0, 0], () => {
    // Upper magazine tower seated inside the pistol grip (visible as the mag slides out during reload).
    m.use(TITANIUM);
    m.at([0, -0.062, 0.001], null, () => m.box(0.0202, 0.112, 0.0355, 0.0012));

    // Standard 30-round magazine heel & beveled black baseplate extending slightly below the grip.
    // Note: `m.part()` resets local transform, so reapply `[GRIP_RAKE, 0, 0]` inside each magazine child part.
    m.part('magStd', [0, 0, 0], () => m.at([0, 0, 0], [GRIP_RAKE, 0, 0], () => {
      m.use(POLYMER);
      m.at([0, -0.119, 0.001], null, () => m.box(0.0216, 0.018, 0.0375, 0.0014));
      m.at([0, -0.129, 0.0015], null, () => {
        m.front(rect(-0.0132, -0.0046, 0.0132, 0.0046, 0.0018), 0.0435, { bevel: 0.0012 });
      });
      m.use(NITRIDE);
      m.mirror(() => m.at([0.0128, -0.129, 0.0015], null, () => m.box(0.0014, 0.0028, 0.028, 0.0003)));
    }));

    // Extended 45-round magazine (`tackerMag`, hides `magStd`): protrudes cleanly along the grip rake.
    m.part('magExt', [0, 0, 0], () => m.at([0, 0, 0], [GRIP_RAKE, 0, 0], () => {
      m.use(POLYMER);
      m.at([0, -0.160, 0.001], null, () => m.box(0.0216, 0.100, 0.0375, 0.0015));
      // Extended angled polymer bumper pad at the bottom.
      m.at([0, -0.212, 0.002], null, () => {
        m.front(rect(-0.0144, -0.0068, 0.0144, 0.0068, 0.0022), 0.046, { bevel: 0.0015 });
      });
      // Witness ports & brushed-silver reinforcement collar near grip exit.
      m.mirror(() => {
        m.use(TITANIUM);
        m.at([0.0110, -0.162, 0.001], null, () => m.box(0.0014, 0.056, 0.010, 0.0004));
        m.use(F.brass);
        for (let i = 0; i < 6; i++) {
          m.at([0.0106, -0.140 - i * 0.0085, 0.001], null, () => m.cyl(0.0023, 0.0055, 10, 0.0002));
        }
        m.use(SILVER);
        m.at([0.0112, -0.128, 0.001], null, () => m.box(0.0018, 0.0075, 0.036, 0.0004));
      });
    }));

    // Colour-coded anodized ammo-load collar just below the grip exit (visible on 30-rd and 45-rd mags,
    // and clear of the flared magwell, so AP / HP / +P all read clearly on viewmodel & shop studio).
    const ammoBand = (name: string, fin: Finish) => {
      m.part(name, [0, -0.122, 0.001], () => m.at([0, 0, 0], [GRIP_RAKE, 0, 0], () => {
        m.use(fin);
        m.front(rect(-0.0124, -0.0046, 0.0124, 0.0046, 0.0014), 0.0388, { bevel: 0.0007 });
        m.use(F.black);
        m.mirror(() => m.at([0.0124, 0, 0], null, () => m.box(0.0008, 0.0020, 0.028, 0.0002)));
      }));
    };
    ammoBand('ammoAp', AMMO_AP);
    ammoBand('ammoHp', AMMO_HP);
    ammoBand('ammoPlusP', AMMO_PLUSP);
  }));
}

// ---------------------------------------------------------------------------------------------
// Compact Fold-Down Front Grip (folded flush forward under handguard by default; swings down with stock alone)
// ---------------------------------------------------------------------------------------------
function foldDownForegrip(m: Mesher): void {
  // Hinged at rear of slotted handguard [0, -0.010, -0.086].
  // Authored vertical (rotation.x = 0 = deployed down under mid-handguard, z = -0.094, y = -0.016..-0.078).
  // Folded forward (`rotation.x = +FOREGRIP_FOLD_RAD`): tucks snugly along z = -0.086..-0.152 inside the handguard span!
  m.part('foregrip', [0, -0.010, -0.086], () => {
    // Compact dark-titanium rail clamp & hinge knuckle.
    m.use(TITANIUM);
    m.at([0, -0.002, -0.004], [0, 0, Math.PI / 2], () => m.cyl(0.0064, 0.020, 16, 0.0007));
    m.mirror(() => screwX(m, 0.0102, -0.002, -0.004, 1, 0.0020, SILVER));

    // Compact matte-black ergonomic vertical foregrip stem (extends downward 7.2 cm from pivot).
    m.use(POLYMER);
    const stem = poly([
      [-0.016, -0.005], [0.004, -0.005],
      [0.005, -0.024, 0.002], [0.004, -0.066, 0.0025],
      [0.000, -0.072, 0.002], [-0.014, -0.072, 0.002],
      [-0.017, -0.064, 0.002], [-0.017, -0.020, 0.002],
    ], 0.0012);
    m.side(stem, 0.0205, { bevel: 0.0020 });

    // Micro-stippled side grip panels & front finger ridges.
    m.use(GRIP_STIPPLE);
    m.mirror(() => m.at([0.0104, -0.042, -0.006], null, () => m.box(0.0016, 0.042, 0.013, 0.0005)));
    m.use(TITANIUM);
    for (let i = 0; i < 3; i++) {
      m.at([0, -0.026 - i * 0.0115, -0.0172], null, () => m.box(0.015, 0.0028, 0.0022, 0.0005));
    }
    // Chamfered brushed-silver heel cap.
    m.use(SILVER);
    m.at([0, -0.071, -0.007], null, () => m.box(0.0165, 0.0034, 0.015, 0.0006));
  });
}

// ---------------------------------------------------------------------------------------------
// Base Rear Endcap & Skeletal Brushed-Silver Twin-Rail Retracting Stock (matching v3 kitted concept)
// ---------------------------------------------------------------------------------------------
function rearEndcapAndStock(m: Mesher): void {
  // Base stockless flat rear receiver endcap (hidden when `tackerStock` is fitted).
  // Matches the orthographic rear blueprint: chamfered silver frame around recessed textured polymer plate.
  m.part('endcap', [0, 0, REC_REAR], () => {
    m.use(SILVER);
    const capOuter = poly([
      [-REC_HW + 0.0004, 0.006], [REC_HW - 0.0004, 0.006],
      [REC_HW - 0.0004, 0.052, 0.002], [REC_HW - 0.0056, UPPER_TOP - 0.001, 0.002],
      [-REC_HW + 0.0056, UPPER_TOP - 0.001, 0.002], [-REC_HW + 0.0004, 0.052, 0.002],
    ], 0.001);
    m.at([0, 0, 0.0045], null, () => m.front(capOuter, 0.009, { bevel: 0.0012 }));
    m.use(GRIP_STIPPLE);
    const capInlay = poly([
      [-REC_HW + 0.0048, 0.011], [REC_HW - 0.0048, 0.011],
      [REC_HW - 0.0048, 0.049, 0.0016], [REC_HW - 0.0085, UPPER_TOP - 0.005, 0.0016],
      [-REC_HW + 0.0085, UPPER_TOP - 0.005, 0.0016], [-REC_HW + 0.0048, 0.049, 0.0016],
    ], 0.0008);
    m.at([0, 0, 0.0096], null, () => m.front(capInlay, 0.0024, { bevel: 0.0006 }));
  });

  // Skeletal brushed-silver twin-rail retracting stock (`tackerStock`, hides `endcap`).
  // `stockMount` stays bolted to the rear receiver; `stockSlide` translates +STOCK_EXTEND along +Z when
  // extended (other hand free), and sits at z = 0 (collapsed snugly behind the receiver) in akimbo / shield.
  m.part('stock', [0, 0, 0], () => {
    // 1. Fixed rear receiver collar & twin brushed-silver guide sleeves.
    m.part('stockMount', [0, 0, REC_REAR], () => {
      m.use(SILVER);
      const collar = poly([
        [-REC_HW - 0.001, 0.007], [REC_HW + 0.001, 0.007],
        [REC_HW + 0.001, 0.052, 0.002], [REC_HW - 0.0048, UPPER_TOP - 0.001, 0.002],
        [-REC_HW + 0.0048, UPPER_TOP - 0.001, 0.002], [-REC_HW - 0.001, 0.052, 0.002],
      ], 0.001);
      m.at([0, 0, 0.008], null, () => m.front(collar, 0.016, { bevel: 0.0012 }));
      // Central cylindrical recoil buffer boss protruding cleanly from rear collar.
      m.use(NITRIDE);
      m.at([0, 0.036, 0.017], null, () => m.cyl(0.0115, 0.010, 20, 0.001));
      m.use(F.black);
      m.at([0, 0.036, 0.0222], null, () => m.cyl(0.0082, 0.002, 16, 0));
      // Twin side rail guide blocks & knurled spring-lock latch buttons.
      m.mirror(() => {
        m.use(TITANIUM);
        m.at([REC_HW + 0.0038, 0.036, 0.009], null, () => m.box(0.0076, 0.018, 0.020, 0.001));
        m.at([REC_HW + 0.0078, 0.022, 0.009], [0, 0, Math.PI / 2], () => knurl(m, 0.0038, 0.0036, SILVER, 14, 0.0004));
      });
    });

    // 2. Sliding twin-rail assembly + angled skeletal brushed-silver buttstock (z = 0 retracted, +STOCK_EXTEND extended).
    m.part('stockSlide', [0, 0, 0], () => {
      // Twin parallel brushed-silver flat machined rails with recessed central lightening channels.
      // Length 0.195 m (z = -0.055 to +0.140 retracted; +0.110 to +0.305 extended, staying anchored in stockMount).
      m.mirror(() => {
        m.at([REC_HW + 0.0038, 0.036, 0.0425], null, () => {
          m.use(SILVER);
          m.box(0.0046, 0.0104, 0.195, 0.0009);
          // Recessed dark-titanium central lightening groove milled down the outer face of each rail.
          m.use(TITANIUM);
          m.at([0.0020, 0, 0.004], null, () => m.box(0.0014, 0.0042, 0.168, 0.0003));
        });
      });

      // Angled skeletal brushed-silver buttstock head joining the twin rails at the rear (z = REC_REAR + 0.024).
      m.at([0, 0, REC_REAR + 0.024], null, () => {
        // Upper brushed-silver cheek bridge beam joining both rails.
        m.use(SILVER);
        m.at([0, 0.036, 0.008], null, () => m.box((REC_HW + 0.0056) * 2, 0.0165, 0.022, 0.0014));
        m.mirror(() => {
          // Row of fine machined dark cooling/grip slots along the upper cheek beam flanks.
          m.use(TITANIUM);
          for (let i = 0; i < 6; i++) {
            m.at([REC_HW + 0.0056, 0.036, -0.001 + i * 0.0036], null, () => m.box(0.0012, 0.0092, 0.0018, 0.0002));
          }
        });
        // Compact matte-black top cheek-rail strip on top of the stock bridge.
        m.at([0, 0.0448, 0.006], null, () => rail(m, -0.010, 0.012, 0.013, TITANIUM));

        // Swept skeletal brushed-silver butt-leg with triangular cutout strut (exact v3 kitted silhouette!).
        m.use(SILVER);
        const legOuter = poly([
          [-0.006, 0.044, 0.002], [0.022, 0.044, 0.002],
          [0.034, -0.048, 0.003], [0.020, -0.052, 0.003],
          [0.012, -0.008, 0.0025], [-0.008, 0.022, 0.002],
        ], 0.0012);
        const legCutout = poly([
          [0.002, 0.026, 0.0015], [0.016, 0.026, 0.0015],
          [0.020, -0.010, 0.0015], [0.011, 0.004, 0.0015],
        ], 0.001);
        m.side(legOuter, 0.024, { bevel: 0.0016, holes: [legCutout] });

        // Slim ribbed black rubber buttpad lining the swept rear shoulder edge.
        m.use(F.rubber);
        m.at([0, -0.003, 0.0295], [-0.13, 0, 0], () => {
          m.box(0.0235, 0.094, 0.0058, 0.0014);
          for (let i = 0; i < 7; i++) {
            m.at([0, 0.037 - i * 0.0124, 0.0028], null, () => m.box(0.0215, 0.0040, 0.0022, 0.0005));
          }
        });
      });
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Flared Magwell, Side-Rail Laser Module, Micro Reflex Sight, and Weapon Light
// ---------------------------------------------------------------------------------------------
function magwell(m: Mesher): void {
  m.part('magwell', [0, -0.004, 0.048], () => m.at([0, 0, 0], [GRIP_RAKE, 0, 0], () => {
    m.at([0, -0.108, 0.001], null, () => {
      // Dark-titanium clamping band hugging the grip base.
      m.use(TITANIUM);
      m.mirror(() => m.at([0.0168, 0.0045, 0], null, () => m.side(poly([
        [-0.026, -0.003], [0.027, -0.003], [0.025, 0.006, 0.0015], [-0.024, 0.006, 0.0015],
      ], 0.001), 0.0036, { bevel: 0.0007 })));

      // Four sloped brushed-silver flared funnel walls framing a real hollow throat.
      m.use(SILVER);
      m.mirror(() => m.at([0, 0, 0], null, () => {
        const wing = poly([
          [0.014, 0.0025], [0.0178, 0.0025, 0.001], [0.0220, -0.007, 0.0018],
          [0.0206, -0.010, 0.0012], [0.0146, -0.010, 0.001], [0.0134, -0.003, 0.001],
        ], 0.0008);
        m.front(wing, 0.053, { bevel: 0.001 });
      }));
      const frontLip = poly([
        [-0.025, 0.0025], [-0.0215, 0.0025], [-0.0225, -0.0035], [-0.0255, -0.010, 0.0012],
        [-0.0305, -0.009, 0.0016], [-0.0275, -0.002, 0.0012],
      ], 0.0008);
      m.side(frontLip, 0.043, { bevel: 0.001 });
      const rearLip = poly([
        [0.022, 0.0025], [0.0255, 0.0025], [0.0285, -0.0025, 0.0012], [0.0315, -0.009, 0.0016],
        [0.0265, -0.010, 0.0012], [0.023, -0.0035],
      ], 0.0008);
      m.side(rearLip, 0.043, { bevel: 0.001 });
      m.mirror(() => hexX(m, 0.0188, 0.002, 0, 1, 0.002, TITANIUM));
    });
  }));
}

function laserModule(m: Mesher): void {
  // Compact angular dark-titanium & silver side-rail laser module on the right flank of the black slotted handguard.
  m.part('lam', LAM_POS, () => {
    m.use(TITANIUM);
    m.at([-0.0035, 0, 0], null, () => m.box(0.006, 0.012, 0.036, 0.0008));
    const sec = poly([
      [-0.006, -0.0075], [0.0065, -0.0075], [0.0095, -0.004, 0.0012],
      [0.0095, 0.0045, 0.0012], [0.0065, 0.008, 0.0012], [-0.006, 0.008],
    ], 0.0009);
    m.at([0.0025, 0, 0], null, () => m.front(sec, 0.048, { bevel: 0.0011 }));
    // Brushed-silver side cover plate & rear tactile mode button.
    m.use(SILVER);
    m.at([0.0112, 0.0005, 0], null, () => m.box(0.002, 0.010, 0.032, 0.0006));
    m.use(POLYMER);
    m.at([0.003, 0, 0.025], null, () => m.cyl(0.0038, 0.0035, 12, 0.0006));
    // Forward recessed emitter bezel with red glass lens.
    m.use(NITRIDE);
    m.at([0.0028, 0, -0.0255], null, () => m.cyl(0.0052, 0.006, 16, 0.0006));
    m.use(F.black);
    m.at([0.0028, 0, -0.0282], null, () => m.cyl(0.0034, 0.002, 14, 0));
    m.glow('lamLed', () => m.at([0.0028, 0, -0.0288], null, () => m.cyl(0.0016, 0.001, 10, 0)));
  });
}

// ---------------------------------------------------------------------------------------------
// Model Builder
// ---------------------------------------------------------------------------------------------
function buildTacker(kit: Kit): { model: Model; dotLook: ModLook; shieldLook: ModLook } {
  const m = kit.mesher();
  lowerFrame(m);
  upperReceiver(m);
  carryHandleAndCharger(m);
  barrelAndMuzzles(m);
  magazine(m);
  foldDownForegrip(m);
  rearEndcapAndStock(m);
  magwell(m);
  laserModule(m);

  // Micro open reflex sight mounted cleanly atop the low brushed-silver carry handle (hides `irons`).
  const dotLook = openReflex(m, [0, CARRY_TOP + 0.0045, -0.006], {
    name: 'dot',
    relief: 0.25,
    scale: 0.78,
    riser: 0.0035,
    finish: TITANIUM,
    accent: SILVER,
  });

  // Compact side-mounted tactical weapon light on the left flank of the black slotted handguard (`tackerLight`).
  weaponLight(m, [-REC_HW - 0.010, 0.010, -0.106], -Math.PI / 2, 0.76);

  // Shared ballistic riot shield on the off-arm (`tackerShield`).
  const shieldLook = buildRiotShield(m);

  const model = new Model(m, kit.mats, {
    glows: {
      sight: [0xffa83c, 4.6],
      rear: [0xdff4ff, 3.0],
      led: [0x5cd8ff, 3.6],
      lamLed: [0xff3328, 4.2],
      ...OPTIC_GLOWS,
      torch: TORCH,
    },
    screens: { ammo: [128, 56] },
  });

  // Muzzle, ejection & laser sockets.
  model.socket('muzzle', [0, BORE, MUZZLE_BARREL]);
  model.socket('muzzleComp', [0, BORE, COMP_END]);
  model.socket('muzzleCan', [0, BORE, CAN_END]);
  model.socket('eject', [REC_HW + 0.006, 0.049, -0.028]);
  model.socket('laser', [LAM_POS[0] + LAM_EMIT_LOCAL[0], LAM_POS[1] + LAM_EMIT_LOCAL[1], LAM_POS[2] + LAM_EMIT_LOCAL[2]]);

  // Firing hand wrapping the raked pistol grip cleanly.
  model.hand('gripR', [0.0175, -0.062, 0.059], [0, -0.97, 0.22], [-0.28, -0.22, -0.93]);
  // Default off-hand pistol support (thumbs-forward wrap, matching slot-6 pistols & `hands.test.ts`).
  model.pistolSupport('gripL', [-0.0275, -0.064, 0.055]);
  // Two-handed stocked support hand gripping the deployed fold-down vertical foregrip.
  model.foregrip('foregripL', [-0.014, -0.048, -0.006], 'foregrip');
  // Magazine hand socket on the moving `mag` part (tracking GRIP_RAKE).
  model.hand('magHold', [-0.013, -0.102, 0.021], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  // Under-carry-handle charging-handle grip socket (parented to `charge` so the hand pulls it straight back).
  model.hand('chargeHold', [-0.018, 0.002, 0.002], [0, 0.72, -0.69], [0.92, -0.12, -0.37], 'charge');
  attachRiotShieldHand(model);

  return { model, dotLook, shieldLook };
}

// ---------------------------------------------------------------------------------------------
// Multi-Mod Dressing (runs on first-person viewmodel, akimbo twin, shop turntable & dropped gun)
// ---------------------------------------------------------------------------------------------
function dressTacker(root: THREE.Object3D, mods: ReadonlySet<ModId> | null | undefined): void {
  const extended = stockExtended(mods);
  const slide = root.getObjectByName('stockSlide');
  if (slide) {
    const restZ = (slide.userData.restZ ??= slide.position.z) as number;
    slide.position.z = restZ + (extended ? STOCK_EXTEND : 0);
  }
  const fg = root.getObjectByName('foregrip');
  if (fg) {
    fg.rotation.x = extended ? 0 : FOREGRIP_FOLD_RAD;
  }
}

// ---------------------------------------------------------------------------------------------
// Animation Clip (zero roll/twist; empty reload pulls under-handle charger; 3 stock holds)
// ---------------------------------------------------------------------------------------------
function clip(a: Anim): void {
  const P = a.parts;
  const mods = a.mods;
  const hasStock = mods?.has('tackerStock') === true;
  const hasAkimbo = mods?.has('tackerAkimbo') === true;
  const hasShield = mods?.has('tackerShield') === true;
  const twoHandedStock = hasStock && !hasAkimbo && !hasShield;

  pullTrigger(a, 0.036, 0.34);

  // Dim iron sight glows when the micro reflex sight is fitted.
  const irons = mods?.has('tackerDot') ? 0 : 1;
  a.glow('sight', irons);
  a.glow('rear', irons);
  // Subtle pulse on the thin cold-cyan upper receiver inset line; dims when magazine is empty.
  a.glow('led', a.mag > 0 ? 0.90 + 0.10 * Math.sin(a.time * 6) : 0.25);

  const t = a.sinceFire;
  const p = a.reload;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;

  // Fast 42 ms bolt blowback matching 1,250 rpm cadence.
  const cycle = t < 0.042 ? Math.sin((t / 0.042) * Math.PI) : 0;
  P.bolt!.position.z += cycle * BOLT_TRAVEL;

  // Crisp straight-up muzzle snap (zero roll/twist), damped by compensator and stock.
  if (a.shots > 0 && t < 0.10 && p < 0) {
    const compScale = mods?.has('tackerComp') ? 0.65 : 1;
    const stockScale = hasStock ? 0.60 : 1;
    const flip = (t < 0.014 ? outQuad(t / 0.014) : Math.exp(-(t - 0.014) / 0.034))
      * (1 - a.aim * 0.45) * compScale * stockScale;
    a.gunR.x += flip * 0.046;
    a.gunP.z += flip * 0.008;
  }

  // Shouldered two-handed stance when stock is extended (other hand free); zeroed out as ADS rises so sights stay dead-on.
  const restHand = twoHandedStock ? 'foregripL' : 'gripL';
  if (twoHandedStock) {
    const shoulder = 1 - a.aim;
    a.gunP.x -= shoulder * 0.006;
    a.gunP.y += shoulder * 0.007;
    a.gunP.z += shoulder * 0.036;
    a.gunR.y += shoulder * 0.020;
    a.left.base = 'foregripL';
    if (p < 0) a.left.shape(HANDS.foregrip, 1);
  }

  // Clean draw straight up out of holster (no rolling/twisting).
  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.085;
    a.gunP.z += k * 0.065;
    a.gunR.x += k * 0.48;
  }

  if (p >= 0) {
    const mag = P.mag!;
    const h = a.left;
    h.fingerRate = 44;
    if (fromEmpty) {
      // Empty reload: drop/swap grip mag, then reach up under the carry handle to pull the T-shaped charging handle.
      // Foley: out 0.05, in 0.48, charging handle rack 0.76.
      const out = seg(p, 0.05, 0.19);
      const inn = seg(p, 0.34, 0.48);
      const away = inQuad(out) * (1 - outCubic(inn));
      mag.position.y -= away * 0.30;
      mag.position.z += away * 0.064;
      if (p > 0.21 && p < 0.32) mag.visible = false;
      const seat = p >= 0.48 ? thud(seg(p, 0.48, 0.59)) : 0;

      // Under-carry-handle charging handle pull straight back & release (coupled with bolt).
      const rack = bump(p, 0.70, 0.87);
      P.charge!.position.z += rack * CHARGE_TRAVEL;
      P.bolt!.position.z += rack * BOLT_TRAVEL;

      // Pitch up gently (zero roll/twist) so the grip magwell and under-carry-handle charger read unmistakably.
      const present = hold(p, 0.0, 0.12, 0.84, 0.96);
      const rackKick = bump(p, 0.72, 0.86);
      a.gunR.x += present * 0.20 + seat * 0.06 - rackKick * 0.05;
      a.gunP.x -= present * 0.032;
      a.gunP.y += present * 0.055 + seat * 0.010;
      a.gunP.z += present * 0.055 + rackKick * 0.015;

      h.to('pouchL', inOut(seg(p, 0.04, 0.18)));
      h.to('magHold', inOut(seg(p, 0.28, 0.42)));
      h.to('chargeHold', inOut(seg(p, 0.58, 0.70)));
      h.to(restHand, inOut(seg(p, 0.86, 0.98)));
      h.shape(HANDS.cup, hold(p, 0.22, 0.34, 0.52, 0.58));
      h.shape(HANDS.pinch, hold(p, 0.62, 0.70, 0.84, 0.90));
      if (twoHandedStock) h.shape(HANDS.foregrip, inOut(seg(p, 0.88, 0.98)));
    } else {
      // Tactical reload (round left in chamber): swap magazine cleanly and skip the charging handle.
      // Foley: out 0.06, in 0.60.
      const out = seg(p, 0.06, 0.22);
      const inn = seg(p, 0.42, 0.60);
      const away = inQuad(out) * (1 - outCubic(inn));
      mag.position.y -= away * 0.30;
      mag.position.z += away * 0.064;
      if (p > 0.24 && p < 0.39) mag.visible = false;
      const seat = p >= 0.60 ? thud(seg(p, 0.60, 0.74)) : 0;

      const present = hold(p, 0.0, 0.14, 0.76, 0.96);
      a.gunR.x += present * 0.22 + seat * 0.06;
      a.gunP.x -= present * 0.028;
      a.gunP.y += present * 0.055 + seat * 0.010;
      a.gunP.z += present * 0.050;

      h.to('pouchL', inOut(seg(p, 0.04, 0.20)));
      h.to('magHold', inOut(seg(p, 0.34, 0.48)));
      h.to(restHand, inOut(seg(p, 0.70, 0.96)));
      h.shape(HANDS.cup, hold(p, 0.28, 0.42, 0.65, 0.73));
      if (twoHandedStock) h.shape(HANDS.foregrip, inOut(seg(p, 0.74, 0.96)));
    }
  }

  animateRiotShield(a, 'tackerShield');
}

export function tackerDef(kit: Kit): ViewDef {
  const { model, dotLook, shieldLook } = buildTacker(kit);
  return {
    id: 'tacker',
    model,
    pos: [0.132, -0.142, -0.415],
    rot: [0.02, 0.06, 0],
    // ADS: glowing amber front post centred cleanly inside the rear notched ears atop the loop carry handle.
    sight: [0, SIGHT_Y, FRONT_SIGHT_Z],
    rear: [0, SIGHT_Y, REAR_SIGHT_Z],
    relief: 0.28,
    recoil: { back: 0.018, lift: 0.0065, pitch: 0.055, yaw: 0.010, roll: 0, omega: 48, zeta: 0.56 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.pistolSupport },
    heatPerShot: 0.014,
    irons: 'irons',
    mods: {
      tackerShield: shieldLook,
      tackerMag: { part: 'magExt', hides: 'magStd' },
      tackerCan: { part: 'can', hides: 'muzzleThread', muzzle: 'muzzleCan' },
      tackerComp: { part: 'comp', hides: 'muzzleThread', muzzle: 'muzzleComp', flip: 0.65 },
      tackerDot: dotLook,
      tackerLam: { part: 'lam', laser: 'laser' },
      tackerLight: { part: 'light' },
      tackerMagwell: { part: 'magwell' },
      tackerStock: { part: 'stock', hides: 'endcap' },
      tackerAp: { part: 'ammoAp' },
      tackerHp: { part: 'ammoHp' },
      tackerPlusP: { part: 'ammoPlusP' },
    },
    dress: dressTacker,
    animate: clip,
    readout: a => drawCount(a, 'ammo', 2, 5, '#5cd8ff'),
  };
}
