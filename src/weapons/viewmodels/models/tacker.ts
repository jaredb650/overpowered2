/**
 * The Tacker: a compact futuristic cyberpunk machine pistol on key 6 (original silhouette, zero real logos).
 * Raw metal-and-polymer aesthetic: flat brushed/polished silver upper receiver with stepped rear cheek armor,
 * facet-chamfered silver nose block with short exposed threaded barrel, sleek loop carry handle joined with
 * smooth fillets and a dark curved hook charging handle tucked cleanly inside its window (pulled straight back
 * on empty reloads, skipped on tactical reloads), matte-black polymer lower with 2x2 slotted handguard,
 * generously radiused trigger guard, and an organically lofted contoured pistol grip housing a grip-fed
 * magazine. Zero cyan/blue accents, zero emissives on the bare gun, and zero digital round counter.
 *
 * Arrives stockless with its compact front grip folded flush forward under the slotted handguard.
 * Built-in collapsed twin-rail stock + Extending stock mod (`tackerStock`, driven in both `clip` and `dress`):
 *   0. Base gun (no stock mod): the compact collapsed stock sits flush on the rear of the receiver (zero
 *      downward overhang or camera poke), front grip folded up, held in the standard pistol stance.
 *   1. Stock mod + other hand free: the twin brushed-steel rails telescope 22 cm rearward and the skeletal
 *      buttpad telescopes down to shoulder height, the front vertical grip swings down for the support hand
 *      (`foregripL`), and the gun shifts into a shouldered two-handed rifle-type stance.
 *   2. Akimbo or Riot Shield (with or without Stock mod): stock stays collapsed flush on every gun (including
 *      the left akimbo twin), front grip folded up, held one hand per gun.
 */
import * as THREE from 'three';
import type { ModId } from '../../../core/gameplay';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import { curve, poly, rect, slot, type V2 } from '../kit/shapes';
import { hexX, knurl, rail, screwX } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ModLook, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { TORCH, weaponLight } from './light';
import { OPTIC_GLOWS, openReflex } from './optics';
import { animateRiotShield, attachRiotShieldHand, buildRiotShield } from './shield';

// ---------------------------------------------------------------------------------------------
// Dimensions (metres; origin at upper-rear trigger/grip junction, muzzle toward -Z, up +Y)
// ---------------------------------------------------------------------------------------------
const BORE = 0.044;
const REC_REAR = 0.104;
const REC_NOSE = -0.152;
const REC_FRONT = -0.174;
const REC_HW = 0.0175;
const LOWER_TOP = 0.025;
const UPPER_TOP = 0.062;

// Carry handle sweeps gently upward toward the rear (matching hero-bare-left.jpg silhouette).
const CARRY_FRONT_Y = 0.105;
const CARRY_REAR_Y = 0.114;
const SIGHT_Y = 0.1155;
const FRONT_SIGHT_Z = -0.088;
const REAR_SIGHT_Z = 0.046;

const MUZZLE_BARREL = -0.205;
const COMP_END = -0.236;
const CAN_END = -0.326;

const CHARGE_TRAVEL = 0.056;
const BOLT_TRAVEL = 0.036;
const STOCK_EXTEND = 0.218;
const STOCK_MID_DROP = -0.032;
const STOCK_TOE_DROP = -0.060;
const FOREGRIP_FOLD_RAD = Math.PI * 0.49;

// Grip rake: negative X-rotation tilts -Y (grip/mag bottom) toward +Z (rearward), ~19.5 deg sweep matching concept.
const GRIP_RAKE = 0.34;
const GRIP_TOP_Y = -0.004;
const GRIP_TOP_Z = 0.044;

const LAM_POS: V3 = [0.0222, 0.011, -0.108];
const LAM_EMIT_LOCAL: V3 = [0.0028, 0.0, -0.028];

// ---------------------------------------------------------------------------------------------
// Finishes (raw gun: rich brushed/polished steel like Ultramag NITRIDE, matte polymer, dark steel)
// ---------------------------------------------------------------------------------------------
const SILVER: Finish = { color: 0x8e96a0, rough: 0.22, metal: 0.92, wear: 0.12, kind: Kind.brushed };
const SILVER_CHEEK: Finish = { color: 0x7a828c, rough: 0.26, metal: 0.90, wear: 0.15, kind: Kind.brushed };
const STEEL_MID: Finish = { color: 0x565e68, rough: 0.32, metal: 0.90, wear: 0.16, kind: Kind.brushed };
const STEEL_DARK: Finish = { color: 0x262b32, rough: 0.34, metal: 0.90, wear: 0.20, kind: Kind.brushed };
const POLYMER: Finish = { color: 0x15171b, rough: 0.56, metal: 0.04, wear: 0.22 };
const GRIP_STIPPLE: Finish = { color: 0x1f232a, rough: 0.78, metal: 0.03, wear: 0.14, kind: Kind.stipple };

// Subtle anodized collars for bought ammo-load mods only (hidden on the bare gun).
const AMMO_AP: Finish = { color: 0x4b93bf, rough: 0.28, metal: 0.92, wear: 0.10 };
const AMMO_HP: Finish = { color: 0xc2462d, rough: 0.30, metal: 0.85, wear: 0.12 };
const AMMO_PLUSP: Finish = { color: 0xcfaa46, rough: 0.24, metal: 0.96, wear: 0.08 };

/** Helper: true when the retracting stock should extend rearward and the front grip swing down. */
function stockExtended(mods: ReadonlySet<ModId> | null | undefined): boolean {
  return mods?.has('tackerStock') === true && !mods.has('tackerAkimbo') && !mods.has('tackerShield');
}

/** Builds a closed 2D ribbon polygon of half-width `hw` along an open polyline (for machined panel seams). */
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

/** Builds a plump ergonomic pistol-grip ring in XZ at height `y`, outward normals when lofted top-to-bottom. */
function gripRing(y: number, zFront: number, zBack: number, halfW: number, n = 22): V3[] {
  const cz = (zFront + zBack) * 0.5;
  const rz = Math.max(0.005, (zBack - zFront) * 0.5);
  const ring: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Round ergonomic flanks with subtle rear palm-swell fullness (never a flat slab).
    const palm = 1 + 0.06 * Math.max(0, sa);
    const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.84) * palm;
    const sz = Math.sign(sa) * Math.pow(Math.abs(sa), 0.92);
    ring.push([sx * halfW, y, cz + sz * rz]);
  }
  return ring;
}

// ---------------------------------------------------------------------------------------------
// Matte-Black Polymer Lower, 2x2 Slotted Handguard, Radiused Trigger Guard & Contoured Grip
// ---------------------------------------------------------------------------------------------
function lowerFrame(m: Mesher): void {
  // 1. Main sculpted matte-black polymer lower chassis (z = -0.056 to +0.098).
  m.use(POLYMER);
  const lowerProfile = poly([
    [-0.056, 0.026, 0.0015],
    [0.098, 0.026, 0.0015],
    [0.098, 0.013, 0.0030],
    [0.082, 0.006, 0.0055],
    [0.068, -0.003, 0.0065],
    [0.010, -0.003, 0.0035],
    [-0.048, -0.001, 0.0025],
    [-0.056, 0.004, 0.0020],
  ], 0.0015, 4);
  m.side(lowerProfile, 0.0315, { bevel: 0.0018, smooth: 50 });

  // Clean recessed dark mechanical panel accents on the mid-frame above the trigger guard (NO digital counter).
  m.mirror(() => {
    m.use(STEEL_DARK);
    m.at([0.0160, 0.0135, -0.046], [0, Math.PI / 2, 0], () => m.cyl(0.0034, 0.0022, 16, 0.0005));
    m.use(F.black);
    m.at([0.0168, 0.0135, -0.046], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.0014, 12, 0));

    m.use(F.black);
    m.at([0.0156, 0.0055, -0.025], null, () => m.side(slot(-0.010, 0, 0.009, 0, 0.0022, 6), 0.0014, { bevel: 0.0003 }));
    m.use(STEEL_DARK);
    m.at([0.0162, 0.0055, -0.025], null, () => m.box(0.0016, 0.0030, 0.015, 0.0004));
    screwX(m, 0.0158, -0.0095, 0.011, 1, 0.0020, STEEL_DARK);
  });

  // 2. Short matte-black slotted lower handguard wrapping under the forward silver receiver (z = -0.151 to -0.054).
  m.use(POLYMER);
  const hgSec = poly([
    [-REC_HW - 0.0004, 0.0255],
    [REC_HW + 0.0004, 0.0255],
    [REC_HW + 0.0004, 0.000, 0.0028],
    [REC_HW - 0.0050, -0.0115, 0.0022],
    [-REC_HW + 0.0050, -0.0115, 0.0022],
    [-REC_HW - 0.0004, 0.000, 0.0028],
  ], 0.0014, 4);
  m.at([0, 0, -0.1025], null, () => m.front(hgSec, 0.097, { bevel: 0.0018, smooth: 45 }));

  m.use(F.black);
  m.at([0, 0.0085, -0.104], null, () => m.box((REC_HW + 0.0002) * 2, 0.024, 0.082, 0.0004));

  // Beveled polymer flank plates with 2x2 real rounded-oblong ventilation cutouts (`slot()` holes).
  const hgPlate = poly([
    [-0.148, -0.0055, 0.0025],
    [-0.058, -0.0055, 0.0025],
    [-0.056, 0.0230, 0.0020],
    [-0.148, 0.0230, 0.0020],
  ], 0.0018, 4);
  const ventHoles: V2[][] = [
    slot(-0.139, 0.0145, -0.111, 0.0145, 0.0029, 7),
    slot(-0.097, 0.0145, -0.069, 0.0145, 0.0029, 7),
    slot(-0.139, 0.0030, -0.111, 0.0030, 0.0029, 7),
    slot(-0.097, 0.0030, -0.069, 0.0030, 0.0029, 7),
  ];
  m.mirror(() => {
    m.use(POLYMER);
    m.at([REC_HW + 0.0008, 0, 0], null, () => {
      m.side(hgPlate, 0.0028, { bevel: 0.0008, smooth: 55, holes: ventHoles });
    });
  });

  // Compact segmented black under-rail along the bottom of the slotted handguard.
  m.at([0, -0.0115, -0.103], [Math.PI, 0, 0], () => rail(m, -0.041, 0.041, 0.016, POLYMER));

  // 3. Generously radiused U-shaped polymer trigger guard (real rounded profile, NOT a square frame).
  m.use(POLYMER);
  const guardOuter = poly([
    [-0.049, 0.003, 0.002],
    [-0.046, -0.0285, 0.0090],
    [0.012, -0.0285, 0.0090],
    [0.020, -0.004, 0.0050],
    [0.015, 0.003, 0.002],
  ], 0.002, 5);
  const guardInner = poly([
    [-0.039, -0.001, 0.0030],
    [-0.038, -0.0220, 0.0068],
    [0.0045, -0.0220, 0.0068],
    [0.010, -0.001, 0.0035],
  ], 0.002, 5);
  m.side(guardOuter, 0.0155, { bevel: 0.0018, smooth: 55, holes: [guardInner] });

  // Slim curved dark-steel trigger blade pivoting inside the radiused guard.
  m.part('trigger', [0, -0.003, -0.013], () => {
    m.use(STEEL_DARK);
    const blade = poly([
      [-0.0032, 0.003],
      [0.0022, 0.003],
      [0.0038, -0.006, 0.0035],
      [0.0005, -0.0165, 0.0022],
      [-0.0032, -0.0160, 0.0018],
      [-0.0008, -0.006, 0.0030],
    ], 0.0008, 4);
    m.side(blade, 0.0050, { bevel: 0.0006, smooth: 50 });
  });

  // 4. Chunky, shorter, organically lofted contoured matte-black pistol grip matching hero-bare-left.jpg (~19.5 deg rake).
  // Thick front-to-back (~58 mm), pronounced front finger undercut & swell, deep concave rear beavertail,
  // genuine rounded palm swell, and raised side panels with real 3D tactile stipple studs that read at a glance.
  m.use(POLYMER);
  const tanRake = Math.tan(GRIP_RAKE);
  const cz = (y: number) => GRIP_TOP_Z + (GRIP_TOP_Y - y) * tanRake;
  // Each slice: [y, frontOffsetFromCenter, backOffsetFromCenter, halfWidth]
  const gripSlices: readonly (readonly [number, number, number, number])[] = [
    [ 0.014, -0.028,  0.058, 0.0160], // seamless receiver blend
    [ 0.005, -0.027,  0.048, 0.0162], // upper beavertail hood
    [-0.004, -0.028,  0.030, 0.0160], // deep concave rear beavertail scoop & guard web
    [-0.013, -0.0235, 0.0255, 0.0168], // pronounced front finger undercut & thumb tang waist
    [-0.024, -0.0305, 0.0305, 0.0186], // bold front finger swell & palm swell onset
    [-0.039, -0.0300, 0.0330, 0.0196], // chunky mid-grip palm swell (~63 mm deep)
    [-0.055, -0.0295, 0.0322, 0.0194], // full lower palm swell
    [-0.070, -0.0290, 0.0305, 0.0187], // gentle ergonomic taper toward heel
    [-0.084, -0.0282, 0.0288, 0.0180],
    [-0.092, -0.0295, 0.0298, 0.0185], // molded flared heel collar
    [-0.097, -0.0278, 0.0280, 0.0176], // crisp bottom chamfer lip
  ];
  const rings = gripSlices.map(([y, df, db, hw]) => gripRing(y, cz(y) + df, cz(y) + db, hw, 22));
  m.loft(rings, { capStart: true, capEnd: true });

  // Raised contoured side grip panels with molded polymer framing border + 3D square-pyramid stipple grid on BOTH flanks.
  const gripPanelRim = poly([
    [cz(-0.016) - 0.0215, -0.016, 0.0062],
    [cz(-0.015) + 0.0215, -0.015, 0.0072],
    [cz(-0.084) + 0.0205, -0.084, 0.0060],
    [cz(-0.088) - 0.0195, -0.088, 0.0060],
  ], 0.0052, 5);
  const gripPanelPad = poly([
    [cz(-0.020) - 0.0178, -0.020, 0.0048],
    [cz(-0.019) + 0.0178, -0.019, 0.0056],
    [cz(-0.081) + 0.0168, -0.081, 0.0048],
    [cz(-0.084) - 0.0160, -0.084, 0.0048],
  ], 0.0044, 5);
  m.mirror(() => {
    m.use(POLYMER);
    m.at([0.0172, 0, 0], null, () => m.side(gripPanelRim, 0.0030, { bevel: 0.0010, smooth: 55 }));
    m.use(GRIP_STIPPLE);
    m.at([0.0184, 0, 0], null, () => m.side(gripPanelPad, 0.0022, { bevel: 0.0007, smooth: 55 }));

    // Real 3D tactile stipple grid studs aligned along the grip rake & palm-swell contour (reads crisply at a glance).
    m.at([0, GRIP_TOP_Y, GRIP_TOP_Z], [-GRIP_RAKE, 0, 0], () => {
      m.use(POLYMER);
      for (let row = 0; row < 11; row++) {
        const ly = -0.0185 - row * 0.0059;
        const u = (ly + 0.048) / 0.036;
        const rowSwell = 0.0195 - 0.0006 * u * u;
        for (let col = 0; col < 6; col++) {
          const lz = -0.0135 + col * 0.0054;
          const edgeDrop = 0.0008 * Math.pow(lz / 0.015, 2);
          m.at([rowSwell - edgeDrop, ly, lz], null, () => m.box(0.0018, 0.0029, 0.0029, 0.0005));
        }
      }
      // Subtle molded scallop arch below the stipple panel at the grip heel, matching hero-bare-left.jpg.
      m.use(STEEL_DARK);
      m.at([0.0182, -0.0885, 0.000], null, () => m.box(0.0010, 0.0022, 0.024, 0.0004));

    });
  });

  // Ambidextrous dark-steel magazine release button nestled right at the grip/trigger-guard web.
  m.mirror(() => {
    m.use(STEEL_DARK);
    m.at([0.0168, -0.013, 0.020], null, () => m.side(slot(-0.0035, 0, 0.0035, 0, 0.0028, 6), 0.0024, { bevel: 0.0006 }));
  });
}

// ---------------------------------------------------------------------------------------------
// Brushed-Silver Stepped Upper Receiver, Rear Cheek Armor, Panel Seams & Chamfered Nose Block
// ---------------------------------------------------------------------------------------------
function upperReceiver(m: Mesher): void {
  // 1. Main flat brushed-silver chamfered upper receiver body (z = -0.152 to +0.104).
  m.use(SILVER);
  const bodySec = poly([
    [-REC_HW, LOWER_TOP],
    [REC_HW, LOWER_TOP],
    [REC_HW, 0.0525, 0.0020],
    [REC_HW - 0.0060, UPPER_TOP, 0.0018],
    [-REC_HW + 0.0060, UPPER_TOP, 0.0018],
    [-REC_HW, 0.0525, 0.0020],
  ], 0.0010, 4);
  m.at([0, 0, (REC_REAR + REC_NOSE) / 2], null, () => {
    m.front(bodySec, REC_REAR - REC_NOSE, { bevel: 0.0016, smooth: 42 });
  });

  // Clean recessed dark machined panel seam along the forward receiver flanks (NO blue/cyan glow!).
  const seamPts: V2[] = [
    [0.018, 0.0305],
    [-0.126, 0.0305],
    [-0.136, 0.0265],
    [-0.148, 0.0445],
    [-0.148, 0.0525],
  ];
  const seamGroove = ribbon(seamPts, 0.0013);
  m.mirror(() => {
    m.use(F.black);
    m.at([REC_HW + 0.0001, 0, 0], null, () => m.side(seamGroove, 0.0012, { bevel: 0.0002 }));
    m.use(STEEL_DARK);
    m.at([REC_HW - 0.0002, LOWER_TOP + 0.0005, -0.068], null, () => m.box(0.0014, 0.0020, 0.168, 0.0003));
  });

  // 2. Raised rear brushed-silver stepped cheek armor wrap (z = +0.012 to +0.104).
  const cheekOuter = poly([
    [0.013, 0.025, 0.0022],
    [0.021, 0.056, 0.0028],
    [REC_REAR, 0.056, 0.0016],
    [REC_REAR, 0.014, 0.0020],
    [0.088, 0.014, 0.0018],
    [0.075, 0.026, 0.0022],
    [0.033, 0.026, 0.0020],
    [0.024, 0.019, 0.0018],
    [0.014, 0.019, 0.0018],
  ], 0.0012, 4);
  m.mirror(() => {
    m.use(SILVER_CHEEK);
    m.at([REC_HW + 0.0012, 0, 0], null, () => m.side(cheekOuter, 0.0038, { bevel: 0.0012, smooth: 42 }));
    m.use(STEEL_DARK);
    m.at([REC_HW + 0.0027, 0.0385, 0.060], null, () => m.box(0.0009, 0.0012, 0.086, 0.0002));
    m.use(F.black);
    m.at([REC_HW + 0.0029, 0.0385, 0.040], null, () => m.side(slot(-0.0045, 0, 0.0045, 0, 0.0020, 5), 0.0012, { bevel: 0.0003 }));
    m.at([REC_HW + 0.0029, 0.0385, 0.072], null, () => m.side(slot(-0.0038, 0, 0.0038, 0, 0.0019, 5), 0.0012, { bevel: 0.0003 }));
    hexX(m, REC_HW + 0.0031, 0.0505, 0.094, 1, 0.0030, STEEL_DARK);
    hexX(m, REC_HW + 0.0031, 0.0215, 0.094, 1, 0.0030, STEEL_DARK);
  });

  // 3. Right-side beveled ejection port cutout & reciprocating dark-steel bolt carrier.
  m.use(STEEL_DARK);
  m.at([REC_HW + 0.0002, 0.047, -0.028], null, () => m.box(0.0018, 0.0135, 0.046, 0.0007));
  m.use(F.black);
  m.at([REC_HW + 0.0006, 0.047, -0.028], null, () => m.box(0.0016, 0.0105, 0.041, 0.0003));
  m.part('bolt', [REC_HW - 0.0010, 0.047, -0.028], () => {
    m.use(STEEL_MID);
    m.box(0.0038, 0.0096, 0.039, 0.0005);
    m.use(STEEL_DARK);
    m.at([0.0018, 0.001, -0.012], null, () => m.box(0.0012, 0.0038, 0.013, 0.0003));
  });

  // 4. Chunky facet-chamfered brushed-silver front nose collar block (z = -0.174 to -0.152) + angled chin lug.
  m.use(SILVER);
  const noseSec = poly([
    [-REC_HW - 0.0008, 0.007],
    [REC_HW + 0.0008, 0.007],
    [REC_HW + 0.0008, 0.049, 0.0022],
    [REC_HW - 0.0068, UPPER_TOP - 0.001, 0.0018],
    [-REC_HW + 0.0068, UPPER_TOP - 0.001, 0.0018],
    [-REC_HW - 0.0008, 0.049, 0.0022],
  ], 0.0012, 4);
  m.at([0, 0, -0.163], null, () => m.front(noseSec, 0.022, { bevel: 0.0020, smooth: 42 }));
  m.use(F.black);
  m.at([0, 0.035, REC_NOSE - 0.0002], null, () => m.box((REC_HW + 0.0005) * 2, 0.044, 0.0012, 0.0002));
  m.use(STEEL_DARK);
  m.at([0, BORE, REC_FRONT + 0.0008], null, () => {
    m.front(poly([
      [-0.013, -0.014], [0.013, -0.014], [0.014, 0.004], [0.008, 0.013],
      [-0.008, 0.013], [-0.014, 0.004],
    ], 0.0016, 4), 0.0035, { bevel: 0.0009 });
  });
  m.use(SILVER);
  m.side(poly([
    [-0.151, 0.009], [-0.173, 0.009], [-0.173, -0.008, 0.0018],
    [-0.165, -0.0155, 0.0018], [-0.158, -0.0155, 0.0015], [-0.151, -0.007],
  ], 0.0012, 4), 0.0235, { bevel: 0.0016, smooth: 42 });

  // 5. Short black front picatinny top rail strip nestled ahead of the carry handle (z = -0.150 to -0.112).
  m.at([0, UPPER_TOP, -0.131], null, () => rail(m, -0.019, 0.019, 0.0165, STEEL_DARK));
}

// ---------------------------------------------------------------------------------------------
// Sculpted Brushed-Silver Loop Carry Handle & Dark Curved HOOK Charging Handle (ZERO T-shape!)
// ---------------------------------------------------------------------------------------------
function carryHandleAndCharger(m: Mesher): void {
  // 1. One thick chamfered brushed-silver slab carry handle matching hero-bare-left.jpg proportions:
  // tall sweeping arch with large rounded outer corners, smooth concave fillets at front & rear feet,
  // gently upward-raking top bridge, and large smooth rounded window cutout.
  const frontFillet = curve([
    [-0.116, UPPER_TOP - 0.001],
    [-0.106, UPPER_TOP + 0.003],
    [-0.100, 0.074],
    [-0.098, 0.091],
  ], 6);
  const rearFillet = curve([
    [0.068, 0.091],
    [0.076, 0.073],
    [0.086, UPPER_TOP + 0.004],
    [0.098, UPPER_TOP + 0.004],
  ], 6);
  const archOuter = poly([
    ...frontFillet.map(([z, y]): readonly [number, number, number] => [z, y, 0.0014]),
    [-0.096, CARRY_FRONT_Y, 0.012],
    [0.060, CARRY_REAR_Y, 0.013],
    ...rearFillet.map(([z, y]): readonly [number, number, number] => [z, y, 0.0014]),
    [0.098, UPPER_TOP - 0.001, 0.0008],
  ], 0.0014, 5);

  const archWindow = poly([
    [-0.079, 0.0680, 0.0080],
    [-0.078, 0.0930, 0.0090],
    [0.043, 0.1005, 0.0090],
    [0.051, 0.0690, 0.0080],
  ], 0.0080, 6);

  m.use(SILVER);
  m.side(archOuter, 0.0185, { bevel: 0.0022, smooth: 55, holes: [archWindow] });

  // Small recessed dark socket screws near front & rear carry handle feet.
  m.mirror(() => {
    hexX(m, 0.0094, 0.0690, -0.090, 1, 0.0018, STEEL_DARK);
    hexX(m, 0.0094, 0.0745, 0.063, 1, 0.0018, STEEL_DARK);
  });

  // Dark milled charging track along the top deck inside the carry-handle window.
  m.use(STEEL_DARK);
  m.at([0, UPPER_TOP + 0.0010, -0.015], null, () => m.box(0.0125, 0.0028, 0.136, 0.0005));
  m.use(F.black);
  m.at([0, UPPER_TOP + 0.0022, -0.015], null, () => m.box(0.0064, 0.0016, 0.126, 0.0002));

  // Matte dark anti-glare sighting trough along top bridge & rear slope (prevents ADS specular glare!).
  const bridgeTilt = Math.atan2(CARRY_REAR_Y - CARRY_FRONT_Y, 0.060 - (-0.096));
  m.use(STEEL_DARK);
  m.at([0, (CARRY_FRONT_Y + CARRY_REAR_Y) * 0.5 + 0.0002, -0.018], [-bridgeTilt, 0, 0], () => {
    m.box(0.0092, 0.0014, 0.138, 0.0003);
  });
  // Flush matte anti-glare inlay along the carry handle's rear slope (invisible in side profile; eliminates ADS sky bloom).
  const rearSlopeTilt = Math.atan2(0.016, 0.041);
  m.use(POLYMER);
  m.at([0, 0.0925, 0.0686], [-rearSlopeTilt, 0, 0], () => {
    m.box(0.0148, 0.036, 0.0014, 0.0003);
  });

  // Sleek ultra-low-profile raw machined iron sights tucked flush along the top trough (ZERO emissive glow,
  // preserving the smooth carry-handle silhouette of hero-bare-left.jpg; hidden when `tackerDot` is fitted).
  m.part('irons', [0, 0, 0], () => {
    m.use(STEEL_DARK);
    m.at([0, CARRY_FRONT_Y + 0.0060, FRONT_SIGHT_Z], null, () => {
      m.side(poly([[-0.006, -0.003], [0.005, -0.003], [0.0022, 0.0042, 0.0010], [-0.0022, 0.0042, 0.0010]], 0.0006), 0.0020, { bevel: 0.0003 });
    });
    m.use(SILVER);
    m.at([0, SIGHT_Y - 0.0004, FRONT_SIGHT_Z + 0.0012], null, () => m.box(0.0015, 0.0016, 0.0010, 0.0002));

    m.use(STEEL_DARK);
    m.mirror(() => m.at([0.0044, CARRY_REAR_Y + 0.0008, REAR_SIGHT_Z], null, () => {
      m.side(poly([[-0.005, -0.0025], [0.005, -0.0025], [0.0030, 0.0026, 0.0008], [-0.0030, 0.0026, 0.0008]], 0.0006), 0.0024, { bevel: 0.0003 });
    }));
  });

  // 2. Dark curved HOOK-shaped charging lever tucked inside the carry-handle window (matching hero-bare-left.jpg).
  // NOTHING T-shaped! Tall, bold crescent hook reaching cleanly up toward the window ceiling; pulled straight back on empty reload.
  m.part('charge', [0, 0.066, -0.036], () => {
    m.use(STEEL_DARK);
    m.at([0, -0.0018, 0.002], null, () => m.box(0.0080, 0.0048, 0.034, 0.0007));

    const hookBack = curve([
      [0.012, 0.000],
      [0.0145, 0.009],
      [0.0115, 0.020],
      [0.0025, 0.0285],
      [-0.0085, 0.0305],
    ], 6);
    const hookInner = curve([
      [-0.0085, 0.0272],
      [0.000, 0.0235],
      [0.0062, 0.0155],
      [0.0072, 0.0065],
      [0.0028, 0.000],
    ], 6);
    const hookOutline = poly([
      ...hookBack.map(([z, y]): readonly [number, number, number] => [z, y, 0.0010]),
      ...hookInner.map(([z, y]): readonly [number, number, number] => [z, y, 0.0010]),
    ], 0.0008, 4);
    m.side(hookOutline, 0.0080, { bevel: 0.0011, smooth: 60 });

    m.use(STEEL_MID);
    m.at([0, 0.0028, 0.0072], null, () => m.box(0.0092, 0.0040, 0.013, 0.0007));
  });
}

// ---------------------------------------------------------------------------------------------
// Short Exposed Dark Threaded Barrel, Custom Chamfered Suppressor, and Compensator
// ---------------------------------------------------------------------------------------------
function barrelAndMuzzles(m: Mesher): void {
  m.use(F.barrel);
  m.at([0, BORE, REC_FRONT], null, () => m.cyl(0.0080, 0.012, 20, 0.0005));
  m.use(F.black);
  m.at([0, BORE, REC_FRONT - 0.004], null, () => m.cyl(0.0048, 0.006, 16, 0));

  // Default short exposed dark-steel threaded barrel tip protruding from the chamfered silver nose
  // (stepped shoulder + crisp machined thread ridges matching hero-bare-left.jpg).
  m.part('muzzleThread', [0, BORE, REC_FRONT], () => {
    m.use(STEEL_DARK);
    m.lathe([
      [0.0088, 0.002, 0.0004],
      [0.0088, -0.011, 0.0006],
      [0.0076, -0.012, 0.0003],
      [0.0076, -0.031, 0.0006],
      [0.0054, -0.031, 0.0004],
      [0.0048, -0.022, 0],
    ], 24);
    m.use(STEEL_MID);
    for (let i = 0; i < 7; i++) {
      m.at([0, 0, -0.0135 - i * 0.0024], null, () => m.cyl(0.0080, 0.0011, 20, 0.0002));
    }
    m.use(F.black);
    m.at([0, 0, -0.0305], null, () => m.cyl(0.0048, 0.005, 16, 0));
  });

  // Custom-modelled angular chamfered suppressor (`tackerCan`).
  m.part('can', [0, BORE, REC_FRONT], () => {
    m.use(STEEL_DARK);
    m.at([0, 0, -0.008], null, () => m.cyl(0.0105, 0.016, 20, 0.0008));

    m.use(SILVER);
    const canRearSec = poly([
      [-0.0145, -0.0135], [0.0145, -0.0135], [0.0165, -0.008, 0.0014],
      [0.0165, 0.009, 0.0014], [0.0125, 0.0145, 0.0014], [-0.0125, 0.0145, 0.0014],
      [-0.0165, 0.009, 0.0014], [-0.0165, -0.008, 0.0014],
    ], 0.001, 4);
    m.at([0, 0, -0.032], null, () => m.front(canRearSec, 0.032, { bevel: 0.0014 }));
    m.mirror(() => {
      for (let i = 0; i < 3; i++) {
        m.use(F.black);
        m.at([0.0164, 0.0005, -0.022 - i * 0.0095], null, () => m.box(0.0022, 0.0115, 0.0042, 0.0003));
      }
    });

    m.use(STEEL_DARK);
    const canMainSec = poly([
      [-0.0135, -0.0130], [0.0135, -0.0130], [0.0160, -0.007, 0.0014],
      [0.0160, 0.008, 0.0014], [0.0115, 0.0138, 0.0014], [-0.0115, 0.0138, 0.0014],
      [-0.0160, 0.008, 0.0014], [-0.0160, -0.007, 0.0014],
    ], 0.001, 4);
    m.at([0, 0, -0.096], null, () => m.front(canMainSec, 0.096, { bevel: 0.0014 }));

    m.use(SILVER);
    m.at([0, 0.0124, -0.096], null, () => m.box(0.021, 0.0038, 0.090, 0.0009));
    m.mirror(() => m.at([0.0158, 0.0005, -0.096], null, () => m.box(0.0024, 0.011, 0.088, 0.0007)));

    m.use(STEEL_MID);
    m.at([0, 0, -0.1475], null, () => m.cyl(0.0115, 0.009, 20, 0.0014));
    m.use(F.black);
    m.at([0, 0, -0.1518], null, () => m.cyl(0.0052, 0.004, 16, 0));
  });

  // Twin-chamber angular brushed-silver & dark-steel compensator (`tackerComp`).
  m.part('comp', [0, BORE, REC_FRONT], () => {
    m.use(STEEL_DARK);
    m.at([0, 0, -0.005], null, () => m.cyl(0.0095, 0.010, 18, 0.0006));
    m.use(SILVER);
    const compSec = poly([
      [-0.0152, -0.014], [0.0152, -0.014], [0.0152, 0.010, 0.0018],
      [0.0102, 0.0145, 0.0015], [-0.0102, 0.0145, 0.0015], [-0.0152, 0.010, 0.0018],
    ], 0.001, 4);
    m.at([0, 0, -0.036], null, () => m.front(compSec, 0.052, { bevel: 0.0016 }));
    for (let i = 0; i < 2; i++) {
      const z = -0.024 - i * 0.018;
      m.use(F.black);
      m.at([0, 0.0140, z], null, () => m.box(0.0135, 0.0028, 0.0085, 0.0003));
      m.mirror(() => m.at([0.0152, 0.0005, z], null, () => m.box(0.0022, 0.0115, 0.0085, 0.0003)));
    }
    m.use(STEEL_DARK);
    m.at([0, 0, -0.0605], null, () => m.cyl(0.0085, 0.004, 18, 0.0006));
    m.use(F.black);
    m.at([0, 0, -0.0622], null, () => m.cyl(0.0055, 0.003, 16, 0));
  });
}

// ---------------------------------------------------------------------------------------------
// Grip-Fed Magazine (inserted strictly inside contoured grip: near-flush 30-rd, long 45-rd)
// ---------------------------------------------------------------------------------------------
function magazine(m: Mesher): void {
  // Pivot centred at grip top; NEGATIVE X-rotation (`-GRIP_RAKE`) aligns -Y strictly down-and-back along grip centerline.
  m.part('mag', [0, GRIP_TOP_Y, GRIP_TOP_Z], () => m.at([0, 0, 0], [-GRIP_RAKE, 0, 0], () => {
    // Internal dark-steel magazine shaft enclosed 100% INSIDE the lofted contoured grip (never pokes through flanks).
    m.use(STEEL_DARK);
    m.at([0, -0.052, 0.000], null, () => m.box(0.0205, 0.092, 0.0360, 0.0012));

    // Standard 30-round magazine (`magStd`): ONLY its crisp beveled matte-black baseplate sits near-flush
    // (~8 mm) below the chunky grip heel, matching hero-bare-left.jpg.
    // Note: `m.part()` resets local transform, so reapply `[-GRIP_RAKE, 0, 0]` inside each magazine child part.
    m.part('magStd', [0, 0, 0], () => m.at([0, 0, 0], [-GRIP_RAKE, 0, 0], () => {
      m.use(POLYMER);
      m.at([0, -0.100, 0.000], null, () => m.box(0.0238, 0.006, 0.0410, 0.0012));
      // Compact chamfered black floorplate lip with subtle side thumb-pull ledges.
      m.at([0, -0.1055, 0.0006], null, () => {
        m.front(rect(-0.0144, -0.0040, 0.0144, 0.0040, 0.0018, 4), 0.0465, { bevel: 0.0014 });
      });
      m.use(STEEL_DARK);
      m.mirror(() => m.at([0.0142, -0.1055, 0.0006], null, () => m.box(0.0012, 0.0022, 0.029, 0.0003)));
    }));

    // Extended 45-round magazine (`tackerMag`, hides `magStd`): clearly longer protrusion along the exact grip rake.
    m.part('magExt', [0, 0, 0], () => m.at([0, 0, 0], [-GRIP_RAKE, 0, 0], () => {
      m.use(POLYMER);
      m.at([0, -0.135, 0.000], null, () => m.box(0.0236, 0.076, 0.0405, 0.0016));
      m.at([0, -0.174, 0.0012], null, () => {
        m.front(rect(-0.0156, -0.0062, 0.0156, 0.0062, 0.0022, 4), 0.0495, { bevel: 0.0016 });
      });
      m.mirror(() => {
        m.use(STEEL_DARK);
        m.at([0.0120, -0.139, 0.000], null, () => m.box(0.0014, 0.048, 0.010, 0.0004));
        m.use(F.brass);
        for (let i = 0; i < 5; i++) {
          m.at([0.0116, -0.121 - i * 0.0085, 0.000], null, () => m.cyl(0.0021, 0.0052, 10, 0.0002));
        }
        m.use(SILVER);
        m.at([0.0122, -0.107, 0.000], null, () => m.box(0.0018, 0.0065, 0.039, 0.0004));
      });
    }));

    // Colour-coded anodized ammo-load collar just below the grip exit (hidden on bare gun; visible for AP / HP / +P).
    const ammoBand = (name: string, fin: Finish) => {
      m.part(name, [0, 0, 0], () => m.at([0, 0, 0], [-GRIP_RAKE, 0, 0], () => {
        m.at([0, -0.1015, 0.000], null, () => {
          m.use(fin);
          m.front(rect(-0.0138, -0.0036, 0.0138, 0.0036, 0.0014, 4), 0.0430, { bevel: 0.0007 });
          m.use(F.black);
          m.mirror(() => m.at([0.0138, 0, 0], null, () => m.box(0.0008, 0.0018, 0.029, 0.0002)));
        });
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
  m.part('foregrip', [0, -0.010, -0.086], () => {
    m.use(STEEL_DARK);
    m.at([0, -0.002, -0.004], [0, 0, Math.PI / 2], () => m.cyl(0.0062, 0.019, 16, 0.0007));
    m.mirror(() => screwX(m, 0.0098, -0.002, -0.004, 1, 0.0018, SILVER));

    m.use(POLYMER);
    const stem = poly([
      [-0.016, -0.005], [0.004, -0.005],
      [0.005, -0.024, 0.0025], [0.004, -0.066, 0.0030],
      [0.000, -0.072, 0.0025], [-0.014, -0.072, 0.0025],
      [-0.017, -0.064, 0.0025], [-0.017, -0.020, 0.0025],
    ], 0.0014, 4);
    m.side(stem, 0.020, { bevel: 0.0022, smooth: 50 });

    m.use(GRIP_STIPPLE);
    m.mirror(() => m.at([0.0101, -0.042, -0.006], null, () => m.box(0.0016, 0.042, 0.012, 0.0005)));
    m.use(STEEL_DARK);
    for (let i = 0; i < 3; i++) {
      m.at([0, -0.026 - i * 0.0115, -0.0170], null, () => m.box(0.0145, 0.0028, 0.0022, 0.0005));
    }
    m.use(SILVER);
    m.at([0, -0.071, -0.007], null, () => m.box(0.0160, 0.0032, 0.0145, 0.0006));
  });
}

// ---------------------------------------------------------------------------------------------
// Permanent Sculpted Rear Receiver Face & Always-Fitted Dual-Axis Telescoping Twin-Rail Stock
// ---------------------------------------------------------------------------------------------
function rearEndcapAndStock(m: Mesher): void {
  // 1. Permanent sculpted rear receiver endcap & integrated rail guide channels (always visible).
  m.at([0, 0, REC_REAR], null, () => {
    m.use(SILVER);
    const capOuter = poly([
      [-REC_HW - 0.0010, 0.0135, 0.0018],
      [REC_HW + 0.0010, 0.0135, 0.0018],
      [REC_HW + 0.0010, 0.0525, 0.0024],
      [REC_HW - 0.0056, UPPER_TOP - 0.0005, 0.0022],
      [-REC_HW + 0.0056, UPPER_TOP - 0.0005, 0.0022],
      [-REC_HW - 0.0010, 0.0525, 0.0024],
    ], 0.0012, 4);
    m.at([0, 0, 0.0038], null, () => m.front(capOuter, 0.0076, { bevel: 0.0015, smooth: 42 }));

    m.use(F.black);
    m.at([0, 0.0385, 0.0076], null, () => m.box((REC_HW + 0.0004) * 2, 0.0016, 0.0012, 0.0002));

    m.use(STEEL_DARK);
    const upperBack = poly([
      [-REC_HW + 0.0042, 0.0405, 0.0012],
      [REC_HW - 0.0042, 0.0405, 0.0012],
      [REC_HW - 0.0042, 0.0505, 0.0016],
      [REC_HW - 0.0080, UPPER_TOP - 0.0048, 0.0016],
      [-REC_HW + 0.0080, UPPER_TOP - 0.0048, 0.0016],
      [-REC_HW + 0.0042, 0.0505, 0.0016],
    ], 0.0010, 4);
    m.at([0, 0, 0.0078], null, () => m.front(upperBack, 0.0020, { bevel: 0.0005 }));
    m.use(SILVER);
    m.at([0, 0.0475, 0.0088], null, () => m.box(0.0110, 0.0076, 0.0012, 0.0004));

    m.use(STEEL_DARK);
    const lowerBack = poly([
      [-REC_HW + 0.0038, 0.0175, 0.0016],
      [REC_HW - 0.0038, 0.0175, 0.0016],
      [REC_HW - 0.0038, 0.0365, 0.0012],
      [-REC_HW + 0.0038, 0.0365, 0.0012],
    ], 0.0012, 4);
    m.at([0, 0, 0.0078], null, () => m.front(lowerBack, 0.0018, { bevel: 0.0005 }));
    m.use(STEEL_MID);
    m.at([0, 0.0270, 0.0088], null, () => m.cyl(0.0058, 0.0022, 18, 0.0005));
    m.use(F.black);
    m.at([0, 0.0270, 0.0098], null, () => m.cyl(0.0024, 0.0010, 6, 0));

    // Integrated low-profile machined rail guide collars & release catch flush on the rear flanks.
    m.mirror(() => {
      m.use(STEEL_DARK);
      m.at([REC_HW + 0.0044, 0.0365, -0.003], null, () => m.box(0.0056, 0.0118, 0.018, 0.0009));
      m.at([REC_HW + 0.0070, 0.0268, 0.001], [0, 0, Math.PI / 2], () => knurl(m, 0.0025, 0.0024, SILVER, 12, 0.0003));
    });
  });

  // 2. Always-fitted telescoping twin-rail stock (`stock` is ALWAYS visible — collapsed by default,
  // extended 21.8 cm rearward + dual-stage drop buttpad when `tackerStock` is fitted with off hand free).
  // Collapsed height stays strictly within y = +0.015..+0.056 (ZERO downward overhang or camera poke!).
  m.part('stock', [0, 0, 0], () => {
    m.part('stockSlide', [0, 0, 0], () => {
      // Twin brushed-steel telescoping rails riding cleanly along the receiver's mid-beltline groove (y = 0.0365).
      // Spans z = -0.124 to +0.112 collapsed; z = +0.094 to +0.330 extended (still seated inside rear guides!).
      m.mirror(() => {
        m.at([REC_HW + 0.0046, 0.0365, -0.006], null, () => {
          m.use(SILVER);
          m.box(0.0038, 0.0078, 0.236, 0.0008);
          m.use(STEEL_DARK);
          m.at([0.0016, 0, 0.004], null, () => m.box(0.0011, 0.0030, 0.210, 0.0002));
          // Precision machined rail stop notches along the outer face.
          for (let i = 0; i < 4; i++) {
            m.at([0.0018, 0, -0.070 + i * 0.044], null, () => m.box(0.0010, 0.0056, 0.0032, 0.0002));
          }
        });
      });

      // Tidy compact upper buttcap sitting flush against the rear of the receiver (y = +0.0155..+0.0555).
      m.at([0, 0, REC_REAR + 0.0085], null, () => {
        // Horizontal brushed-steel yoke tying both rails together cleanly.
        m.use(SILVER);
        m.at([0, 0.0365, 0.0025], null, () => m.box((REC_HW + 0.0062) * 2, 0.0112, 0.0095, 0.0013));
        m.mirror(() => {
          m.use(STEEL_DARK);
          for (let i = 0; i < 3; i++) {
            m.at([REC_HW + 0.0062, 0.0365, -0.0005 + i * 0.0028], null, () => m.box(0.0009, 0.0064, 0.0014, 0.0002));
          }
        });

        // Contoured upper buttplate frame (strictly receiver height: y = +0.016..+0.055, zero downward overhang).
        m.use(SILVER);
        const capBack = poly([
          [-0.0135, 0.0165, 0.0022],
          [ 0.0135, 0.0165, 0.0022],
          [ 0.0145, 0.0485, 0.0024],
          [ 0.0095, 0.0555, 0.0020],
          [-0.0095, 0.0555, 0.0020],
          [-0.0145, 0.0485, 0.0024],
        ], 0.0012, 4);
        m.at([0, 0, 0.0050], null, () => m.front(capBack, 0.0082, { bevel: 0.0014, smooth: 45 }));

        // Flush sculpted upper rubber pad with horizontal grip ribs (gives crisp rear texture in hip view).
        m.use(F.rubber);
        m.at([0, 0.0360, 0.0102], null, () => {
          m.box(0.0235, 0.0355, 0.0038, 0.0011);
          for (let i = 0; i < 3; i++) {
            m.at([0, 0.0105 - i * 0.0105, 0.0018], null, () => m.box(0.0210, 0.0032, 0.0014, 0.0003));
          }
        });
        // Small brushed-steel sling slot inset in center of upper cap.
        m.use(STEEL_DARK);
        m.at([0, 0.0360, 0.0075], null, () => m.box(0.0065, 0.015, 0.0030, 0.0004));
      });

      // Stage 1 telescoping lower strut & mid buttpad (nested flush inside y = +0.017..+0.053 collapsed;
      // drops -32 mm when extended to bridge seamlessly into Stage 2 with zero gap).
      m.part('stockMid', [0, 0, 0], () => {
        m.at([0, 0, REC_REAR + 0.0135], null, () => {
          m.use(SILVER_CHEEK);
          const midFrame = poly([
            [-0.0035, 0.052, 0.0015], [0.0055, 0.052, 0.0015],
            [ 0.0072, 0.018, 0.0018], [-0.0025, 0.018, 0.0018],
          ], 0.0010, 4);
          const midHole = poly([
            [-0.0008, 0.043, 0.0012], [0.0034, 0.043, 0.0012],
            [ 0.0040, 0.025, 0.0012], [-0.0002, 0.025, 0.0012],
          ], 0.0008, 4);
          m.side(midFrame, 0.0205, { bevel: 0.0010, smooth: 45, holes: [midHole] });
          m.use(F.rubber);
          m.at([0, 0.035, 0.0056], null, () => {
            m.box(0.0205, 0.0335, 0.0034, 0.0009);
            for (let i = 0; i < 3; i++) {
              m.at([0, 0.010 - i * 0.010, 0.0016], null, () => m.box(0.0185, 0.0030, 0.0013, 0.0003));
            }
          });
        });
      });

      // Stage 2 telescoping lower shoulder toe (nested flush inside y = +0.018..+0.051 collapsed;
      // drops -60 mm when extended to complete a full 100 mm tall skeletal rifle buttstock!).
      m.part('stockToe', [0, 0, 0], () => {
        m.at([0, 0, REC_REAR + 0.0140], null, () => {
          m.use(SILVER);
          const toeFrame = poly([
            [-0.0030, 0.050, 0.0014], [0.0052, 0.050, 0.0014],
            [ 0.0078, 0.018, 0.0020], [-0.0015, 0.018, 0.0020],
          ], 0.0010, 4);
          const toeHole = poly([
            [-0.0005, 0.041, 0.0010], [0.0032, 0.041, 0.0010],
            [ 0.0042, 0.024, 0.0010], [0.0004, 0.024, 0.0010],
          ], 0.0008, 4);
          m.side(toeFrame, 0.0175, { bevel: 0.0010, smooth: 45, holes: [toeHole] });
          m.use(F.rubber);
          m.at([0, 0.034, 0.0052], null, () => {
            m.box(0.0182, 0.0325, 0.0034, 0.0009);
            for (let i = 0; i < 3; i++) {
              m.at([0, 0.010 - i * 0.010, 0.0015], null, () => m.box(0.0162, 0.0028, 0.0012, 0.0003));
            }
          });
        });
      });
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Flared Magwell & Side-Rail Laser Module
// ---------------------------------------------------------------------------------------------
function magwell(m: Mesher): void {
  m.part('magwell', [0, GRIP_TOP_Y, GRIP_TOP_Z], () => m.at([0, 0, 0], [-GRIP_RAKE, 0, 0], () => {
    m.at([0, -0.095, 0.000], null, () => {
      m.use(STEEL_DARK);
      m.mirror(() => m.at([0.0182, 0.0042, 0], null, () => m.side(poly([
        [-0.028, -0.003], [0.029, -0.003], [0.027, 0.006, 0.0015], [-0.026, 0.006, 0.0015],
      ], 0.001), 0.0032, { bevel: 0.0007 })));

      m.use(SILVER);
      m.mirror(() => m.at([0, 0, 0], null, () => {
        const wing = poly([
          [0.0158, 0.0022], [0.0196, 0.0022, 0.001], [0.0238, -0.0068, 0.0018],
          [0.0224, -0.0095, 0.0012], [0.0164, -0.0095, 0.001], [0.0152, -0.003, 0.001],
        ], 0.0008);
        m.front(wing, 0.056, { bevel: 0.001 });
      }));
      const frontLip = poly([
        [-0.025, 0.0022], [-0.0285, 0.0022, 0.001], [-0.0325, -0.007, 0.0018],
        [-0.0295, -0.0095, 0.0012], [-0.026, -0.0032],
      ], 0.0008);
      m.side(frontLip, 0.046, { bevel: 0.001 });
      const rearLip = poly([
        [0.025, 0.0022], [0.0285, 0.0022, 0.001], [0.0325, -0.007, 0.0018],
        [0.0295, -0.0095, 0.0012], [0.026, -0.0032],
      ], 0.0008);
      m.side(rearLip, 0.046, { bevel: 0.001 });
      m.mirror(() => hexX(m, 0.0202, 0.002, 0, 1, 0.0018, STEEL_DARK));
    });
  }));
}

function laserModule(m: Mesher): void {
  m.part('lam', LAM_POS, () => {
    m.use(STEEL_DARK);
    m.at([-0.0035, 0, 0], null, () => m.box(0.006, 0.012, 0.036, 0.0008));
    const sec = poly([
      [-0.006, -0.0075], [0.0065, -0.0075], [0.0095, -0.004, 0.0012],
      [0.0095, 0.0045, 0.0012], [0.0065, 0.008, 0.0012], [-0.006, 0.008],
    ], 0.0009, 4);
    m.at([0.0025, 0, 0], null, () => m.front(sec, 0.048, { bevel: 0.0011 }));
    m.use(SILVER);
    m.at([0.0112, 0.0005, 0], null, () => m.box(0.002, 0.010, 0.032, 0.0006));
    m.use(POLYMER);
    m.at([0.003, 0, 0.025], null, () => m.cyl(0.0038, 0.0035, 12, 0.0006));
    m.use(STEEL_MID);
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

  // Micro open reflex sight mounted cleanly atop the brushed-silver carry handle (hides `irons`).
  const dotLook = openReflex(m, [0, CARRY_REAR_Y + 0.0010, -0.008], {
    name: 'dot',
    relief: 0.25,
    scale: 0.78,
    riser: 0.0035,
    finish: STEEL_DARK,
    accent: SILVER,
  });

  // Compact side-mounted tactical weapon light on the left flank of the black slotted handguard (`tackerLight`).
  weaponLight(m, [-REC_HW - 0.010, 0.010, -0.106], -Math.PI / 2, 0.76);

  // Shared ballistic riot shield on the off-arm (`tackerShield`).
  const shieldLook = buildRiotShield(m);

  // Zero glows or screens on the bare gun: only bought optical/lamp mods (`tackerDot`, `tackerLam`, `tackerLight`).
  const model = new Model(m, kit.mats, {
    glows: {
      lamLed: [0xff3328, 4.2],
      ...OPTIC_GLOWS,
      torch: TORCH,
    },
  });

  // Muzzle, ejection & laser sockets.
  model.socket('muzzle', [0, BORE, MUZZLE_BARREL]);
  model.socket('muzzleComp', [0, BORE, COMP_END]);
  model.socket('muzzleCan', [0, BORE, CAN_END]);
  model.socket('eject', [REC_HW + 0.006, 0.047, -0.028]);
  model.socket('laser', [LAM_POS[0] + LAM_EMIT_LOCAL[0], LAM_POS[1] + LAM_EMIT_LOCAL[1], LAM_POS[2] + LAM_EMIT_LOCAL[2]]);

  // Firing hand wrapping the chunkier contoured raked pistol grip cleanly.
  model.hand('gripR', [0.0195, -0.050, 0.060], [0, -0.94, 0.33], [-0.28, -0.25, -0.92]);
  // Default off-hand pistol support (thumbs-forward wrap, matching slot-6 pistols & `hands.test.ts`).
  model.pistolSupport('gripL', [-0.0290, -0.052, 0.057]);
  // Two-handed stocked support hand gripping the deployed fold-down vertical foregrip.
  model.foregrip('foregripL', [-0.014, -0.048, -0.006], 'foregrip');
  // Magazine hand socket on the moving `mag` part (aligned to the rearward GRIP_RAKE).
  model.hand('magHold', [-0.014, -0.084, 0.029], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  // Under-carry-handle hook charging-handle grip socket (parented directly to `charge` hook lever).
  model.hand('chargeHold', [-0.015, 0.017, 0.006], [0, 0.72, -0.69], [0.92, -0.12, -0.37], 'charge');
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
  const mid = root.getObjectByName('stockMid');
  if (mid) {
    const restY = (mid.userData.restY ??= mid.position.y) as number;
    mid.position.y = restY + (extended ? STOCK_MID_DROP : 0);
  }
  const toe = root.getObjectByName('stockToe');
  if (toe) {
    const restY = (toe.userData.restY ??= toe.position.y) as number;
    toe.position.y = restY + (extended ? STOCK_TOE_DROP : 0);
  }
  const fg = root.getObjectByName('foregrip');
  if (fg) {
    fg.rotation.x = extended ? 0 : FOREGRIP_FOLD_RAD;
  }
}

// ---------------------------------------------------------------------------------------------
// Animation Clip (zero roll/twist; empty reload pulls under-handle hook charger; 3 stock holds)
// ---------------------------------------------------------------------------------------------
function clip(a: Anim): void {
  const P = a.parts;
  const mods = a.mods;
  const hasStock = mods?.has('tackerStock') === true;
  const hasAkimbo = mods?.has('tackerAkimbo') === true;
  const hasShield = mods?.has('tackerShield') === true;
  const twoHandedStock = hasStock && !hasAkimbo && !hasShield;

  pullTrigger(a, 0.036, 0.34);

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

  // Shouldered two-handed rifle-type stance when stock is extended (other hand free):
  // pushes the carbine forward & slightly canted inward at hip so the extended rails and both hands read cleanly,
  // and keeps a slight forward -Z relief along the exact sight line during ADS so both hands remain visible on target.
  const restHand = twoHandedStock ? 'foregripL' : 'gripL';
  if (twoHandedStock) {
    const shoulder = 1 - a.aim;
    a.gunP.x += shoulder * 0.022;
    a.gunP.y += shoulder * 0.018;
    a.gunP.z -= shoulder * 0.072 + a.aim * 0.145;
    a.gunR.x += shoulder * 0.014;
    a.gunR.y += shoulder * 0.085;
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
      // Empty reload: drop/swap grip mag along GRIP_RAKE, then reach inside carry handle to pull hook charger straight back.
      // Foley: out 0.05, in 0.48, charging handle rack 0.76.
      const out = seg(p, 0.05, 0.19);
      const inn = seg(p, 0.34, 0.48);
      const away = inQuad(out) * (1 - outCubic(inn));
      mag.position.y -= away * 0.27;
      mag.position.z += away * 0.0955;
      if (p > 0.21 && p < 0.32) mag.visible = false;
      const seat = p >= 0.48 ? thud(seg(p, 0.48, 0.59)) : 0;

      // Under-carry-handle hook charging lever pull straight back & release (coupled with bolt).
      const rack = bump(p, 0.70, 0.87);
      P.charge!.position.z += rack * CHARGE_TRAVEL;
      P.bolt!.position.z += rack * BOLT_TRAVEL;

      // Pitch up gently (zero roll/twist) so the grip magwell and under-carry-handle hook read unmistakably.
      const present = hold(p, 0.0, 0.12, 0.84, 0.96);
      const rackKick = bump(p, 0.72, 0.86);
      a.gunR.x += present * 0.20 + seat * 0.06 - rackKick * 0.05;
      a.gunP.x -= present * 0.032;
      a.gunP.y += present * 0.052 + seat * 0.010;
      a.gunP.z += present * 0.055 + rackKick * 0.015;

      h.to('pouchL', inOut(seg(p, 0.04, 0.18)));
      h.to('magHold', inOut(seg(p, 0.28, 0.42)));
      h.to('chargeHold', inOut(seg(p, 0.58, 0.70)));
      h.to(restHand, inOut(seg(p, 0.86, 0.98)));
      h.shape(HANDS.cup, hold(p, 0.22, 0.34, 0.52, 0.58));
      h.shape(HANDS.pinch, hold(p, 0.62, 0.70, 0.84, 0.90));
      if (twoHandedStock) h.shape(HANDS.foregrip, inOut(seg(p, 0.88, 0.98)));
    } else {
      // Tactical reload (round left in chamber): swap magazine cleanly along GRIP_RAKE and skip the charging handle.
      // Foley: out 0.06, in 0.60.
      const out = seg(p, 0.06, 0.22);
      const inn = seg(p, 0.42, 0.60);
      const away = inQuad(out) * (1 - outCubic(inn));
      mag.position.y -= away * 0.27;
      mag.position.z += away * 0.0955;
      if (p > 0.24 && p < 0.39) mag.visible = false;
      const seat = p >= 0.60 ? thud(seg(p, 0.60, 0.74)) : 0;

      const present = hold(p, 0.0, 0.14, 0.76, 0.96);
      a.gunR.x += present * 0.22 + seat * 0.06;
      a.gunP.x -= present * 0.028;
      a.gunP.y += present * 0.052 + seat * 0.010;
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
    pos: [0.130, -0.124, -0.402],
    rot: [0.02, 0.06, 0],
    // ADS: low-profile raw front blade centred cleanly inside the rear notched ears atop the loop carry handle.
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
      tackerAp: { part: 'ammoAp' },
      tackerHp: { part: 'ammoHp' },
      tackerPlusP: { part: 'ammoPlusP' },
    },
    dress: dressTacker,
    animate: clip,
  };
}
