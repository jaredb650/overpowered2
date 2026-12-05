/**
 * The Furrow: a long bolt-action infantry rifle of the world-war era, built from scratch in oiled walnut, blued steel and
 * bright brushed steel, with no glow, no markings and no numerals.
 *
 * Frame: origin at the top of the wrist where the right hand closes, -Z forward, metres. Bore line `BORE = 0.042` above the
 * origin. Overall lengths: 1,110 mm plain (butt plate +0.330 to muzzle -0.780), 1,270 mm with the long barrel (-0.940),
 * 470 mm cut-down (+0.110 to -0.360), and a 400 mm fullered bayonet blade (-0.775 to -1.175; 1,505 mm fitted).
 *
 * All animations (bolt cycle, five-round strip reload, single-round top-up reload, draw, and the four bayonet moves read from
 * `BAYONET`) move the rifle in position and pitch only: `gunR.y` and `gunR.z` remain strictly zero, and at least one hand
 * stays on the rifle in every frame.
 */
import * as THREE from 'three';
import { BAYONET } from '../../bayonetData';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import { circle, curve, poly, rect, type V2 } from '../kit/shapes';
import { knurl, screwX, screwY } from '../kit/details';
import { hold, inOut, outCubic, seg, thud } from '../curves';
import type { Anim, ModLook, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { eyepieceShade } from './optics';

/** Bore centre above the wrist origin, metres. */
export const BORE = 0.042;
export const BUTT_Z = 0.33;
export const MUZZLE_Z = -0.78;
export const LONG_MUZZLE_Z = -0.94;
export const SAWN_MUZZLE_Z = -0.36;
export const SAWN_BUTT_Z = 0.11;
export const FRONT_SIGHT_Z = -0.755;
export const LONG_FRONT_SIGHT_Z = -0.915;
export const SAWN_FRONT_SIGHT_Z = -0.345;
export const REAR_SIGHT_Z = -0.235;
/** Rear notch's top (the sight line) and the front post's tip above the bore: compact battle-zero height. */
export const SIGHT_H = 0.025;
export const POST_H = 0.026;
/** Where the eye sits when aimed, along the rifle (cheek weld on the comb): every barrel's relief keeps it here. */
export const EYE_Z = 0.22;
export const BAYONET_BLADE_START = -0.775;
export const BAYONET_BLADE_END = -1.175;
/** How far the rifle travels in the stab and the lunge, and the lunge's wrench back (the plan's 22 / 30 / 12 cm were start
 *  values: at those the stock's end came into the middle of the view). */
export const STAB_REACH = 0.12;
export const LUNGE_REACH = 0.16;
export const LUNGE_WRENCH = 0.07;
/** Muzzle lift through a thrust: stands the blade up into the view so its length reads, and drops the stock's end. */
export const THRUST_LIFT = 0.14;
/** Where both reloads carry the rifle: toward the middle, low and near, the muzzle tipped down (position and pitch only). */
const LOAD_X = 0.10;
const LOAD_Y = 0.045;
const LOAD_Z = 0.05;
const LOAD_PITCH = 0.22;

/** Left-mounted 3x trench scope axis: 24 mm left of bore, 52 mm above bore. */
const SCOPE_X = -0.024;
const SCOPE_Y = BORE + 0.052;
const SCOPE_EYE_R = 0.017;
const SCOPE_EYE_BACK = 0.046;
const SCOPE_EYE_END = 0.062;
const SCOPE_RETICLE_Z = -0.03;
const SCOPE_EYE_RELIEF = 0.058;

/** Warm oiled service walnut: grain runs along Z (the stock), matte-satin with no plastic shine, readable in shadow and studio. */
const WALNUT: Finish = { color: 0x85522f, rough: 0.6, metal: 0, wear: 0.14, kind: Kind.wood };
/** Deeper walnut for finger grooves, barrel channel, under bands and bayonet grip scales. */
const WALNUT_DARK: Finish = { color: 0x4b2c18, rough: 0.62, metal: 0, wear: 0.1, kind: Kind.wood };
/** Pale, unvarnished raw wood on the cut-down's rough sawn ends. */
const WOOD_RAW: Finish = { color: 0xd4b68c, rough: 0.92, metal: 0, wear: 0, kind: Kind.wood };
/** Deep blued service steel for receiver, barrel, bands, guard, floor plate, sights and scope tube. */
const BLUED: Finish = { ...F.blued, color: 0x1e242e, rough: 0.32, metal: 0.92, wear: 0.22 };
const BARREL_BLUED: Finish = { ...BLUED, heat: 1 };
/** Bright brushed steel for bolt, blade, worn butt plate rim, charger strip and bare sawn barrel face. */
const BRIGHT_STEEL: Finish = { color: 0xbac0c8, rough: 0.24, metal: 1, wear: 0.1, kind: Kind.brushed };
/** Darker forged steel for screws, swivels, extractor and hardware contrast. */
const STEEL_DARK: Finish = { ...F.steelDark, rough: 0.44, metal: 0.95, wear: 0.22 };
/** Brass: cartridges and the scope's elevation drum only. */
const BRASS: Finish = { ...F.brass, rough: 0.28, metal: 1, wear: 0.05 };
/** Cloth tape wrapped around the cut-down's stub grip. */
const TAPE: Finish = { ...F.fabricDark, color: 0x2e312c, rough: 0.9, metal: 0, wear: 0 };
/** Eyepiece & objective dark lens coating (paired with transparent glass). */
const LENS: Finish = { color: 0x070a0f, rough: 0.12, metal: 0.2, wear: 0 };

/**
 * The bolt cycle after a shot (docs/proposals/furrow-rifle.md section 2, 0.80 s):
 * lift 0.085–0.20, pull 0.20–0.34 (case out at 0.255), push 0.47–0.62, lock 0.66–0.76, hand back on wrist at 0.80.
 */
export function boltPose(seconds: number): { lift: number; back: number; hand: number } {
  const lift = inOut(seg(seconds, 0.085, 0.2)) * (1 - inOut(seg(seconds, 0.66, 0.76)));
  const back = inOut(seg(seconds, 0.2, 0.34)) * (1 - inOut(seg(seconds, 0.47, 0.62)));
  return { lift, back, hand: hold(seconds, 0.02, 0.085, 0.76, 0.8) };
}

/**
 * Builds one rounded-belly cross-section ring for lofting the wooden stock.
 * `z`: station along stock, `hw`: half-width, `yTop`: top edge, `yBot`: underside,
 * `flatTop`: 0 = full oval (wrist/butt), 1 = flat upper shoulder (fore-end / action bedding),
 * `groove`: side finger-groove indentation depth (metres).
 */
function stockRing(
  z: number,
  hw: number,
  yTop: number,
  yBot: number,
  flatTop = 0,
  groove = 0,
  n = 20,
): V3[] {
  const cy = (yTop + yBot) * 0.5;
  const ry = (yTop - yBot) * 0.5;
  const pts: V3[] = [];
  for (let i = 0; i < n; i++) {
    // Counter-clockwise in XY when viewed from +Z so loft normals face outward.
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let x = c * hw;
    let y = cy + s * ry;
    // Broaden upper shoulders slightly when flatTop > 0 so the barrel/receiver channel sits cleanly in wood.
    if (flatTop > 0 && s > 0) {
      const shoulder = Math.sin(Math.min(1, s) * Math.PI * 0.5);
      x *= 1 + flatTop * 0.08 * (1 - s * s);
      y = Math.min(yTop, cy + Math.pow(s, 1 - flatTop * 0.38) * ry * (1 + flatTop * 0.04 * (1 - shoulder)));
    }
    // Slight narrowing toward the comb on the buttstock so the cheek rest is rounded, not slab-sided.
    if (flatTop < 0 && s > 0.2) {
      x *= 1 - (-flatTop) * 0.28 * ((s - 0.2) / 0.8);
    }
    // Shallow finger groove along each side of the fore-end.
    if (groove > 0 && Math.abs(c) > 0.75) {
      const gBand = Math.exp(-Math.pow((y - (yTop - 0.011)) / 0.0065, 2));
      x -= Math.sign(c) * groove * gBand;
    }
    pts.push([x, y, z]);
  }
  return pts;
}

/** Evaluates the fore-end cross-section at any station z in [-0.660, -0.330]. */
function foreStation(z: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, (-0.33 - z) / (0.66 - 0.33)));
  const hw = 0.019 - t * 0.0038;       // 38 mm wide at -0.33 tapering to 30.4 mm at nose cap
  const yTop = 0.0435 - t * 0.0015;    // barrel channel top line
  const yBot = 0.003 + t * 0.011;      // gentle upward sweep toward nose cap
  return [hw, yTop, yBot];
}

/**
 * Core wooden stock (always visible: z -0.330 to +0.082): action bedding, internal magazine swell, finger grooves on both
 * flanks (z -0.33 to -0.18), and the slim straight-ish wrist with a slight semi-pistol swell where the right hand closes.
 */
function coreStock(m: Mesher): void {
  const stations: [number, number, number, number, number, number][] = [
    // [z, hw, yTop, yBot, flatTop, groove]
    [-0.330, 0.0190, 0.0435,  0.0030, 0.75, 0.0012],
    [-0.315, 0.0192, 0.0435,  0.0020, 0.75, 0.0024],
    [-0.255, 0.0195, 0.0432, -0.0020, 0.75, 0.0026],
    [-0.195, 0.0198, 0.0415, -0.0095, 0.75, 0.0020],
    [-0.175, 0.0200, 0.0395, -0.0140, 0.72, 0.0004],
    [-0.120, 0.0202, 0.0365, -0.0170, 0.65, 0],
    [-0.045, 0.0196, 0.0355, -0.0165, 0.55, 0],
    [-0.005, 0.0185, 0.0315, -0.0155, 0.35, 0],
    [ 0.024, 0.0180, 0.0210, -0.0240, 0.10, 0],
    [ 0.048, 0.0180, 0.0090, -0.0360, 0.00, 0],
    [ 0.068, 0.0180, 0.0065, -0.0390, 0.00, 0],
    [ 0.082, 0.0182, 0.0095, -0.0370, 0.00, 0],
  ];
  m.use(WALNUT);
  m.loft(stations.map(([z, hw, yt, yb, ft, gr]) => stockRing(z, hw, yt, yb, ft, gr)));

  // Darker oiled walnut lining inside the two side finger grooves (z -0.33 to -0.18).
  m.use(WALNUT_DARK);
  const grooveStrip = poly([
    [-0.324, 0.027, 0.004], [-0.184, 0.025, 0.004], [-0.184, 0.035, 0.004], [-0.324, 0.036, 0.004],
  ], 0.003);
  m.mirror(() => m.at([0.0176, 0, 0], null, () => m.side(grooveStrip, 0.0014, { bevel: 0.0005 })));

  // Recoil crossbolt through the stock under the receiver front ring (classic steel reinforcement lug).
  m.mirror(() => {
    m.use(STEEL_DARK);
    m.at([0.0201, 0.015, -0.155], [0, Math.PI / 2, 0], () => m.cyl(0.0046, 0.0022, 14, 0.0005));
    m.use(F.black);
    m.at([0.0213, 0.015, -0.155], null, () => m.box(0.0006, 0.0014, 0.0065, 0.0002));
  });
}

/**
 * Forward stock (`foreStd`, hidden by `furrowSawn`): fore-end from -0.330 to nose cap at -0.660, walnut upper handguard
 * (-0.260 to -0.560), lower band with sling swivel at -0.420, steel nose cap (-0.645 to -0.660) with bayonet lug (-0.660 to -0.700).
 */
function foreStdPart(m: Mesher): void {
  m.part('foreStd', [0, 0, 0], () => {
    // Seamless continuation of the fore-end from z -0.330 to the nose cap at z -0.648.
    const zs = [-0.648, -0.60, -0.54, -0.48, -0.42, -0.37, -0.330];
    m.use(WALNUT);
    m.loft(zs.map(z => {
      const [hw, yt, yb] = foreStation(z);
      return stockRing(z, hw, yt, yb, 0.72, z > -0.35 ? 0.0008 : 0);
    }), { capStart: true });

    // Walnut upper handguard (z -0.260 to -0.560), arched cleanly over the barrel between the rear sight and front band.
    const hgRings: V3[][] = [];
    const hgZs = [-0.560, -0.50, -0.42, -0.34, -0.275, -0.260];
    const hgN = 14;
    for (const z of hgZs) {
      const t = (-0.26 - z) / (0.56 - 0.26);
      const rOut = 0.0168 - t * 0.0022;
      const rIn = 0.0112 - t * 0.0012;
      const ring: V3[] = [];
      for (let i = 0; i <= hgN; i++) {
        const a = -0.18 + (i / hgN) * (Math.PI + 0.36);
        ring.push([Math.cos(a) * rOut, BORE + Math.sin(a) * rOut, z]);
      }
      for (let i = hgN; i >= 0; i--) {
        const a = -0.18 + (i / hgN) * (Math.PI + 0.36);
        ring.push([Math.cos(a) * rIn, BORE + Math.sin(a) * rIn, z]);
      }
      hgRings.push(ring);
    }
    m.use(WALNUT);
    m.loft(hgRings, { capStart: true, capEnd: true });
    // Dark seam line along both sides where the upper handguard meets the fore-end wood.
    m.use(WALNUT_DARK);
    m.mirror(() => m.at([0.0166, 0.0415, -0.41], null, () => m.box(0.0014, 0.0022, 0.295, 0.0003)));

    // Lower steel barrel band at z -0.420 (wraps both fore-end and handguard) + band spring + lower sling swivel.
    m.use(BLUED);
    const bandProfile = poly([
      [-0.0198, 0.015, 0.006], [-0.016, 0.002, 0.006], [0.016, 0.002, 0.006], [0.0198, 0.015, 0.006],
      [0.0185, 0.044, 0.006], [0.0125, 0.059, 0.008], [-0.0125, 0.059, 0.008], [-0.0185, 0.044, 0.006],
    ], 0.004, 3);
    const bandHole = poly([
      [-0.0155, 0.018, 0.004], [0.0155, 0.018, 0.004], [0.013, 0.052, 0.005], [-0.013, 0.052, 0.005],
    ], 0.003);
    m.at([0, 0, -0.42], null, () => {
      m.front(bandProfile, 0.016, { bevel: 0.0016, holes: [bandHole] });
      // Clamping lug and bolt beneath the lower band.
      m.at([0, -0.0015, 0], null, () => m.box(0.012, 0.008, 0.014, 0.0014));
      screwX(m, 0.0064, -0.0025, 0, 1, 0.0022, STEEL_DARK);
      // Lower sling swivel loop suspended below the lug.
      m.use(STEEL_DARK);
      m.at([0, -0.011, 0], [0.18, 0, 0], () => {
        const swOut = poly([[-0.012, -0.009, 0.004], [0.012, -0.009, 0.004], [0.009, 0.007, 0.003], [-0.009, 0.007, 0.003]], 0.003);
        const swIn = poly([[-0.0085, -0.0055, 0.002], [0.0085, -0.0055, 0.002], [0.006, 0.0035, 0.002], [-0.006, 0.0035, 0.002]], 0.002);
        m.front(swOut, 0.0036, { bevel: 0.0008, holes: [swIn] });
      });
    });
    // Flat blued band-retaining spring inset into the right side of the fore-end ahead of the lower band.
    m.use(STEEL_DARK);
    m.at([0.0176, 0.025, -0.452], null, () => m.box(0.0018, 0.005, 0.048, 0.0005));

    // Upper handguard retaining band at z -0.562 (thin blued collar locking the handguard's nose).
    m.use(BLUED);
    const midBand = poly([
      [-0.0174, 0.020, 0.005], [-0.0135, 0.009, 0.005], [0.0135, 0.009, 0.005], [0.0174, 0.020, 0.005],
      [0.0162, 0.044, 0.005], [0.0115, 0.057, 0.007], [-0.0115, 0.057, 0.007], [-0.0162, 0.044, 0.005],
    ], 0.0035, 3);
    m.at([0, 0, -0.562], null, () => {
      m.front(midBand, 0.013, { bevel: 0.0014, holes: [circle(0, BORE, 0.0102, 18)] });
      screwX(m, 0.016, 0.024, 0, 1, 0.002, STEEL_DARK);
    });

    // Steel nose cap (z -0.645 to -0.660) wrapping the fore-end tip and barrel, with the bayonet lug underneath (z -0.660 to -0.700).
    const capOuter = poly([
      [-0.0156, 0.024, 0.005], [-0.012, 0.013, 0.005], [0.012, 0.013, 0.005], [0.0156, 0.024, 0.005],
      [0.0145, 0.044, 0.005], [0.0105, 0.054, 0.006], [-0.0105, 0.054, 0.006], [-0.0145, 0.044, 0.005],
    ], 0.003, 3);
    m.use(BLUED);
    m.at([0, 0, -0.6525], null, () => {
      m.front(capOuter, 0.016, { bevel: 0.0015, holes: [circle(0, BORE, 0.0091, 20)] });
      m.mirror(() => screwX(m, 0.0154, 0.026, 0, 1, 0.0019, STEEL_DARK));
    });
    // Cleaning rod head tucked into the nose cap face.
    m.use(STEEL_DARK);
    m.at([0, 0.0205, -0.663], null, () => m.cyl(0.0032, 0.007, 12, 0.0006));
    // Bayonet T-bar lug extending under the nose cap from z -0.660 to -0.700.
    bayonetLug(m, -0.660, -0.700, 0.018);
  });
}

/** Milled T-section bayonet mounting lug under the nose cap (or on the long barrel's collar). */
function bayonetLug(m: Mesher, zBack: number, zFront: number, yTop: number): void {
  const len = zBack - zFront;
  const mid = (zBack + zFront) * 0.5;
  m.use(BLUED);
  // T-rail cross-section: narrow vertical stem + wider lower dovetail bar for the bayonet pommel's slot.
  const tLug = poly([
    [-0.0042, yTop], [0.0042, yTop],
    [0.0042, yTop - 0.0055], [0.0068, yTop - 0.0058],
    [0.0068, yTop - 0.0105], [-0.0068, yTop - 0.0105],
    [-0.0068, yTop - 0.0058], [-0.0042, yTop - 0.0055],
  ], 0.0007, 1);
  m.at([0, 0, mid], null, () => m.front(tLug, len, { bevel: 0.0008 }));
  // Cross-pin stop notch near the rear of the lug.
  m.use(STEEL_DARK);
  m.at([0, yTop - 0.008, zBack - 0.01], [0, Math.PI / 2, 0], () => m.cyl(0.0018, 0.014, 10, 0.0003));
}

/**
 * Wooden buttstock (`buttStd`, hidden by `furrowSawn`): z +0.082 to +0.327, swelling to 125 mm tall x 42 mm thick at the
 * steel butt plate (z +0.327 to +0.330, 3 mm thick with bright worn rim), plus the rear sling swivel at z +0.24.
 */
function buttStdPart(m: Mesher): void {
  m.part('buttStd', [0, 0, 0], () => {
    const buttStations: [number, number, number, number][] = [
      // [z, hw, yTop, yBot]
      [0.082, 0.0182, 0.0095, -0.0370],
      [0.105, 0.0188, 0.0145, -0.0420],
      [0.140, 0.0194, 0.0185, -0.0520],
      [0.190, 0.0200, 0.0205, -0.0680],
      [0.245, 0.0206, 0.0220, -0.0840],
      [0.295, 0.0210, 0.0228, -0.0975],
      [0.326, 0.0210, 0.0230, -0.1020], // 125 mm tall, 42 mm thick at the plate
    ];
    m.use(WALNUT);
    m.loft(buttStations.map(([z, hw, yt, yb]) => stockRing(z, hw, yt, yb, -0.35, 0)), { capEnd: true });

    // Steel butt plate (3 mm thick, z +0.327 to +0.330): blued face with bright brushed steel worn rim and heel tang.
    const plateSide = poly([
      [0.324, 0.0235, 0.002], [0.330, 0.0225, 0.0025],
      [0.329, -0.038, 0.008],
      [0.330, -0.1015, 0.0025], [0.324, -0.1025, 0.002],
      [0.3225, -0.038, 0.008],
    ], 0.0018, 2);
    m.use(BLUED);
    m.side(plateSide, 0.040, { bevel: 0.0024, smooth: 44 });
    // Bright brushed steel wear on the butt plate's outer edge and heel return.
    m.use(BRIGHT_STEEL);
    m.side(poly([
      [0.3265, 0.0238, 0.0015], [0.330, 0.0226, 0.0018],
      [0.330, 0.008, 0.002], [0.327, 0.008, 0.002],
    ], 0.0012), 0.0415, { bevel: 0.0016 });
    m.side(poly([
      [0.3265, -0.088, 0.0015], [0.330, -0.088, 0.0015],
      [0.330, -0.1018, 0.0018], [0.3265, -0.1025, 0.0015],
    ], 0.0012), 0.0415, { bevel: 0.0016 });
    // Heel tang curving onto the top of the comb with a slotted screw.
    m.use(BLUED);
    m.side(poly([
      [0.296, 0.0232, 0.001], [0.329, 0.0234, 0.0015], [0.329, 0.0205, 0.001], [0.298, 0.0212, 0.001],
    ], 0.0008), 0.020, { bevel: 0.0012 });
    screwY(m, 0, 0.0236, 0.312, 0.0026, BRIGHT_STEEL);

    // Rear sling swivel under the buttstock at z +0.24.
    m.use(STEEL_DARK);
    m.at([0, -0.084, 0.24], [0.28, 0, 0], () => {
      m.box(0.011, 0.004, 0.024, 0.001);
      m.at([0, -0.009, 0], null, () => {
        const swOut = poly([[-0.011, -0.0085, 0.0035], [0.011, -0.0085, 0.0035], [0.0085, 0.0065, 0.003], [-0.0085, 0.0065, 0.003]], 0.003);
        const swIn = poly([[-0.0078, -0.0052, 0.002], [0.0078, -0.0052, 0.002], [0.0055, 0.0032, 0.002], [-0.0055, 0.0032, 0.002]], 0.002);
        m.front(swOut, 0.0034, { bevel: 0.0007, holes: [swIn] });
      });
    });
  });
}

/**
 * Blued steel receiver (z -0.190 to +0.030, 30 mm wide), open on top with a thumb cut on the left wall, slotted charger
 * clip guide at the rear bridge (z -0.020 to +0.010), flush magazine floor plate (z -0.110 to -0.040), steel trigger guard
 * (z -0.045 to +0.020) and rear tang.
 */
function receiver(m: Mesher): void {
  const recW = 0.015; // 30 mm wide
  const recLow = 0.022;
  const ringR = 0.0158;

  // Front receiver ring (z -0.190 to -0.118): smooth turned cylindrical ring (no prism arc wear splotch) over flat flanks.
  const boltHole = [circle(0, BORE, 0.0102, 22)];
  m.use(BLUED);
  m.at([0, BORE, 0], null, () => {
    m.lathe([
      [0.0102, -0.118, 0], [ringR, -0.118], [ringR, -0.190], [0.0102, -0.190, 0],
    ], 28, { chamfer: 0.0012 });
  });
  m.mirror(() => {
    m.at([recW - 0.0032, 0, 0], null, () => {
      m.side(poly([
        [-0.190, recLow, 0.0018], [-0.118, recLow, 0.0018],
        [-0.118, BORE + 0.002, 0.0015], [-0.190, BORE + 0.002, 0.0015],
      ], 0.0012), 0.0064, { bevel: 0.001 });
    });
  });

  // Open-top action section (z -0.118 to -0.020): separate left wall (with thumb-loading scallop) and lower right wall so
  // the top is genuinely open into the internal magazine well and the bolt rides visibly through it.
  const leftWall = poly([
    [-0.120, recLow, 0.002], [-0.018, recLow, 0.002],
    [-0.018, 0.052, 0.002], [-0.048, 0.052, 0.004],
    [-0.068, 0.047, 0.006], [-0.094, 0.052, 0.004],
    [-0.120, 0.052, 0.002],
  ], 0.0015);
  m.at([-0.0124, 0, 0], null, () => m.side(leftWall, 0.0052, { bevel: 0.001 }));
  // Right receiver wall (cut lower for ejection port and bolt handle clearance).
  const rightWall = poly([
    [-0.120, recLow, 0.002], [-0.018, recLow, 0.002],
    [-0.018, 0.042, 0.002], [-0.120, 0.042, 0.002],
  ], 0.0015);
  m.at([0.0124, 0, 0], null, () => m.side(rightWall, 0.0052, { bevel: 0.001 }));

  // Dark internal magazine well floor and bright steel follower plate sitting inside the open receiver.
  m.use(F.black);
  m.at([0, 0.026, -0.068], null, () => m.box(0.019, 0.004, 0.092, 0.0005));
  m.use(BRIGHT_STEEL);
  m.at([0, 0.0292, -0.068], null, () => m.box(0.014, 0.0024, 0.074, 0.0006));

  // Rear receiver bridge (z -0.020 to +0.026) kept low (top 0.0558) so the iron sightline at 0.063 clears it cleanly.
  m.use(BLUED);
  const bridgeOuter: V2[] = [[-recW, recLow], [recW, recLow], [recW, 0.036], [0.0135, 0.054], [0, 0.0555], [-0.0135, 0.054], [-recW, 0.044]];
  m.at([0, 0, -0.005], null, () => {
    m.front(poly(bridgeOuter.map(p => [p[0], p[1], 0.0022] as const), 0.0015), 0.030, {
      bevel: 0.0012, holes: boltHole, smooth: 42,
    });
  });

  // Slotted charger clip guide on top of the rear bridge (z -0.020 to +0.010): real vertical U-slot (15.4 mm wide) whose
  // ears top out at y = 0.0596, far under the raised sight line (BORE + SIGHT_H = 0.078) so ADS is never cluttered.
  const guideEar = poly([
    [-0.020, 0.0515, 0.001], [0.010, 0.0515, 0.001],
    [0.010, 0.0590, 0.0014], [0.002, 0.0596, 0.0014],
    [-0.014, 0.0594, 0.0014], [-0.020, 0.0572, 0.0012],
  ], 0.0009);
  m.mirror(() => {
    m.at([0.0096, 0, 0], null, () => m.side(guideEar, 0.0038, { bevel: 0.0007 }));
  });
  // Dark machined clip-guide rails inside the ears so the slot reads crisply from above (S5).
  m.use(F.black);
  m.mirror(() => m.at([0.0079, 0.0555, -0.005], null, () => m.box(0.0008, 0.0072, 0.0046, 0.0002)));
  // Rear receiver tang sloping gently onto the top of the wrist (z +0.010 to +0.044) with tang screw.
  m.use(BLUED);
  const tang = poly([
    [0.008, 0.036, 0.002], [0.030, 0.026, 0.003], [0.046, 0.013, 0.003],
    [0.044, 0.009, 0.002], [0.008, 0.024, 0.002],
  ], 0.0014);
  m.side(tang, 0.018, { bevel: 0.0014 });
  screwY(m, 0, 0.020, 0.034, 0.0028, STEEL_DARK);

  // Bolt stop / release housing on the left rear flank of the receiver.
  m.use(STEEL_DARK);
  m.at([-0.0168, 0.042, 0.002], null, () => m.box(0.0042, 0.012, 0.026, 0.001));
  m.use(BLUED);
  m.at([-0.0192, 0.043, 0.011], null, () => m.box(0.0026, 0.0085, 0.009, 0.0006));

  // Flush magazine floor plate underneath the stock (z -0.110 to -0.040).
  m.use(BLUED);
  const floorPlate = poly([
    [-0.114, -0.0175, 0.002], [-0.038, -0.0172, 0.002],
    [-0.038, -0.0135, 0.001], [-0.114, -0.0138, 0.001],
  ], 0.001);
  m.side(floorPlate, 0.025, { bevel: 0.0012 });
  // Recessed floor plate release button and front action screw.
  m.use(STEEL_DARK);
  m.at([0, -0.0178, -0.098], [Math.PI / 2, 0, 0], () => m.cyl(0.003, 0.0014, 12, 0.0003));
  m.at([0, -0.0178, -0.046], [Math.PI / 2, 0, 0], () => m.cyl(0.0032, 0.0014, 12, 0.0003));

  // Steel trigger guard bow (z -0.045 to +0.020) with real cut-out opening for the trigger and gloved index finger.
  m.use(BLUED);
  const guardOut = poly([
    [-0.046, -0.014, 0.002], [-0.045, -0.034, 0.009], [-0.026, -0.047, 0.011],
    [0.012, -0.046, 0.009], [0.024, -0.031, 0.006], [0.024, -0.015, 0.002],
  ], 0.002, 3);
  const guardIn = poly([
    [-0.038, -0.016, 0.002], [-0.037, -0.031, 0.007], [-0.022, -0.041, 0.007],
    [0.009, -0.040, 0.006], [0.017, -0.029, 0.004], [0.017, -0.016, 0.002],
  ], 0.002, 3);
  m.side(guardOut, 0.014, { bevel: 0.0016, holes: [guardIn], smooth: 40 });
  // Lower trigger tang extending behind the guard along the wrist underside.
  m.side(poly([
    [0.016, -0.018, 0.001], [0.042, -0.029, 0.002], [0.040, -0.033, 0.002], [0.016, -0.023, 0.001],
  ], 0.001), 0.012, { bevel: 0.001 });
}

/**
 * Rear barrel (chamber to z -0.360, always visible) and tangent leaf rear sight at z -0.235 (folded flat at battle zero
 * on its curved ramp, range slider near the hinge, plain cut graduation lines, NO numerals, clean open notch at y = BORE + SIGHT_H).
 */
function rearBarrelAndSight(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(BARREL_BLUED);
    // Chamber Ø 28 mm at z -0.180 stepping gracefully down to Ø 21.6 mm at z -0.360.
    m.lathe([
      [0.0140, -0.180, 0], [0.0140, -0.210], [0.0126, -0.222], [0.0122, -0.262],
      [0.0112, -0.275], [0.0108, -0.360, 0],
    ], 26, { chamfer: 0.0006 });
  });

  // Folded tangent leaf rear sight ahead of the receiver, centered at z -0.235.
  // Collar sleeve around the stepped barrel (z -0.262 to -0.206).
  m.use(BLUED);
  m.at([0, BORE, -0.235], null, () => {
    m.lathe([
      [0.0132, 0.028, 0], [0.0146, 0.025], [0.0146, -0.025], [0.0130, -0.028, 0],
    ], 24, { chamfer: 0.0006 });
  });
  // Twin curved elevation ramp cheeks flanking the leaf bed (leaving the sightline unobstructed).
  const rampWall = poly([
    [-0.260, BORE + 0.011, 0.001], [-0.208, BORE + 0.011, 0.001],
    [-0.208, BORE + 0.0180, 0.002], [-0.232, BORE + 0.0204, 0.003],
    [-0.258, BORE + 0.0170, 0.002],
  ], 0.001);
  m.mirror(() => m.at([0.0068, 0, 0], null, () => m.side(rampWall, 0.0032, { bevel: 0.0006 })));
  // Dark recessed bed beneath the folded leaf.
  m.use(F.black);
  m.at([0, BORE + 0.0174, -0.2445], null, () => m.box(0.0082, 0.0008, 0.025, 0));
  // Folded tangent leaf resting flat along the ramp (z -0.258 to -0.231), with a central slider slot, plain cut range
  // graduation ticks (no numerals), and its front hinge pin.
  m.use(STEEL_DARK);
  m.at([0, BORE + 0.0194, -0.2445], null, () => {
    const leaf = poly([
      [-0.0056, 0.0135, 0.0012], [0.0056, 0.0135, 0.0012],
      [0.0056, -0.0105, 0.001], [0.0034, -0.0138, 0.0012],
      [-0.0034, -0.0138, 0.0012], [-0.0056, -0.0105, 0.001],
    ], 0.001);
    const slot = poly([[-0.0017, 0.0105], [0.0017, 0.0105], [0.0017, -0.0090], [-0.0017, -0.0090]], 0.0008);
    m.top(leaf, 0.0022, { bevel: 0.0005, holes: [slot] });
    // Plain cut range lines across the rails either side of the slot.
    m.use(F.black);
    for (let i = 0; i < 5; i++) {
      m.mirror(() => m.at([0.0036, 0.00115, 0.009 - i * 0.0042], null, () => m.box(0.0020, 0.0003, 0.0006, 0)));
    }
    // Front hinge pin seated between the ramp cheeks.
    m.use(STEEL_DARK);
    m.at([0, -0.0002, -0.0130], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.0156, 12, 0.0003));
  });
  // Range slider riding the folded leaf near its battle-zero position, with a knurled release each side.
  m.use(BLUED);
  m.at([0, BORE + 0.0202, -0.2500], null, () => {
    m.front(poly([
      [-0.0072, -0.0022, 0.0008], [0.0072, -0.0022, 0.0008], [0.0072, 0.0018, 0.0012], [-0.0072, 0.0018, 0.0012],
    ], 0.0008), 0.0062, { bevel: 0.0006 });
    m.mirror(() => m.at([0.0075, 0, 0], [0, Math.PI / 2, 0], () => knurl(m, 0.0022, 0.0016, STEEL_DARK, 10, 0.0003)));
  });
  // Compact notch head at REAR_SIGHT_Z (-0.235) at the rear end of the folded leaf: 22 mm wide, bevelled base bar and two
  // ears whose flat tops sit exactly on the sight line (y = BORE + SIGHT_H) either side of a 4.0 mm U-notch, so aimed the
  // post's tip stands flush with the ears in the notch. Built as convex pieces (a concave notch outline's cap fills the notch).
  m.use(BLUED);
  m.at([0, 0, REAR_SIGHT_Z], null, () => {
    m.front(poly([
      [-0.0110, BORE + SIGHT_H - 0.0068, 0.0006], [0.0110, BORE + SIGHT_H - 0.0068, 0.0006],
      [0.0110, BORE + SIGHT_H - 0.0044, 0.0005], [-0.0110, BORE + SIGHT_H - 0.0044, 0.0005],
    ], 0.0005), 0.0056, { bevel: 0.0004 });
    m.mirror(() => m.front(poly([
      [0.0020, BORE + SIGHT_H - 0.0050, 0.0003], [0.0110, BORE + SIGHT_H - 0.0050, 0.0005],
      [0.0110, BORE + SIGHT_H - 0.0018, 0.0011], [0.0088, BORE + SIGHT_H, 0.0005], [0.0020, BORE + SIGHT_H, 0.0003],
    ], 0.0004), 0.0050, { bevel: 0.0004 }));
  });
}

/** Hooded front sight: barrel band, compact ramped pedestal, sharp post with its tip at y = BORE + POST_H, round hood. */
function hoodedFrontSight(m: Mesher, z: number, barrelR: number): void {
  m.at([0, BORE, z], null, () => {
    // Barrel band sleeve wrapping the barrel cleanly.
    m.use(BLUED);
    m.lathe([
      [barrelR - 0.0002, 0.012, 0], [barrelR + 0.0018, 0.010], [barrelR + 0.0018, -0.010], [barrelR - 0.0002, -0.012, 0],
    ], 24, { chamfer: 0.0005 });
    // Compact sculpted ramp pedestal rising smoothly off the barrel band.
    const ramp = poly([
      [0.013, barrelR - 0.0005, 0.001], [-0.010, barrelR - 0.0005, 0.001],
      [-0.009, POST_H - 0.0085, 0.0012], [0.004, POST_H - 0.0085, 0.0015], [0.012, barrelR + 0.0028, 0.002],
    ], 0.0008);
    m.side(ramp, 0.0064, { bevel: 0.0007 });
    // Front sight post: crisp tapered blade, 2.6 mm at the tip, rising cleanly to exact tip at y = POST_H.
    m.use(F.black);
    const post = poly([
      [-0.0018, POST_H - 0.0095, 0], [0.0018, POST_H - 0.0095, 0],
      [0.0013, POST_H, 0], [-0.0013, POST_H, 0],
    ], 0);
    m.at([0, 0, -0.0005], null, () => m.front(post, 0.006, { bevel: 0.0002 }));
    // Round protective sight hood centred slightly under the tip (open front and rear), clear daylight round the post in ADS.
    m.use(BLUED);
    m.at([0, POST_H - 0.0025, -0.0005], null, () => m.pipe(0.0096, 0.0084, 0.016, 28));
  });
}

/** Mid barrel (`barrelStd`, z -0.360 to -0.660, hidden by `furrowSawn`) and bare front barrel (`barrelTip`, hidden by long & sawn). */
function standardBarrels(m: Mesher): void {
  m.part('barrelStd', [0, BORE, 0], () => {
    m.use(BARREL_BLUED);
    m.lathe([[0.0108, -0.360, 0], [0.0098, -0.510], [0.0090, -0.660, 0]], 26);
  });
  m.part('barrelTip', [0, 0, 0], () => {
    m.at([0, BORE, 0], null, () => {
      m.use(BARREL_BLUED);
      // Bare 120 mm from nose cap (-0.660) to muzzle (-0.780), Ø 17 mm (r = 0.0085) at muzzle, chamfered crown.
      m.lathe([
        [0.0090, -0.660, 0], [0.0085, MUZZLE_Z + 0.004], [0.0078, MUZZLE_Z], [0.0042, MUZZLE_Z, 0],
      ], 26, { chamfer: 0.0006 });
      // Deep dark bore inside the muzzle.
      m.use(F.black);
      m.lathe([[0.0042, MUZZLE_Z + 0.0002, 0], [0.0040, MUZZLE_Z + 0.04, 0], [0, MUZZLE_Z + 0.041, 0]], 16);
    });
    hoodedFrontSight(m, FRONT_SIGHT_Z, 0.0086);
  });
}

/**
 * Bright brushed steel bolt (`bolt`, pivot on bore at z +0.005): Ø 18 mm body, dark extractor claw, front locking lugs,
 * turned-down handle on the right with a Ø 22 mm round knob at [0.047, BORE - 0.029, 0.012] (turned well down, low out of the aimed view), blued shroud and cocking piece.
 */
function boltPart(m: Mesher): void {
  m.part('bolt', [0, BORE, 0.005], () => {
    // Cylindrical bright steel bolt body Ø 18 mm (r = 0.009), wound +Z -> -Z so lathe normals face outward.
    m.use(BRIGHT_STEEL);
    m.lathe([
      [0.0082, 0.032, 0], [0.0090, 0.030], [0.0090, -0.122], [0.0088, -0.125], [0, -0.125, 0],
    ], 24, { chamfer: 0.0005 });
    // Dual front locking lugs and long side extractor claw in contrasting dark steel.
    m.use(STEEL_DARK);
    m.at([0, 0.0088, -0.116], null, () => m.box(0.0052, 0.0038, 0.012, 0.0006));
    m.at([0, -0.0088, -0.116], null, () => m.box(0.0052, 0.0038, 0.012, 0.0006));
    m.at([0.0086, 0.002, -0.055], null, () => m.box(0.0026, 0.0042, 0.132, 0.0005));
    // Bolt face recess.
    m.use(F.black);
    m.at([0, 0, -0.1252], null, () => m.cyl(0.0056, 0.0006, 16, 0));

    // Turned-down bolt handle: root on the right at local z = 0 (world z +0.005), swept smoothly down to round Ø 22 mm knob
    // at local [0.047, -0.029, 0.007] (world [0.047, BORE - 0.029, 0.012]).
    m.use(BRIGHT_STEEL);
    m.at([0.009, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0060, 0.010, 16, 0.0008));
    m.tube([
      [0.009, 0.000, 0.000],
      [0.022, -0.003, 0.002],
      [0.034, -0.013, 0.0045],
      [0.042, -0.023, 0.006],
    ], t => 0.0052 - t * 0.0014, { seg: 14, samples: 14, caps: true });
    // Round steel bolt knob Ø 22 mm (r = 0.011).
    const sphere: [number, number, number?][] = [];
    for (let k = 0; k <= 12; k++) {
      const a = (k / 12) * Math.PI;
      sphere.push([Math.sin(a) * 0.011, Math.cos(a) * 0.011, 0]);
    }
    m.at([0.047, -0.029, 0.007], [0.45, 0.65, 0], () => m.lathe(sphere, 22));

    // Rear bolt shroud (blued, wound +Z -> -Z so normals face outward) and trim serrated cocking piece knob.
    m.use(BLUED);
    m.lathe([
      [0.0062, 0.048, 0], [0.0088, 0.048], [0.0104, 0.044], [0.0104, 0.030], [0.0084, 0.028, 0],
    ], 22, { chamfer: 0.0007 });
    // Small 3-position wing safety flag folded to the right (clear of the left-side scope and sightline).
    m.use(STEEL_DARK);
    m.at([0.008, 0.004, 0.040], [0, 0, -0.35], () => m.side(poly([
      [-0.005, -0.0028, 0.001], [0.006, -0.0028, 0.001], [0.007, 0.0036, 0.0015], [-0.004, 0.0036, 0.0015],
    ], 0.0008), 0.008, { bevel: 0.0006 }));
    // Cocking piece at the rear of the shroud: dark steel, so it does not flare right under the eye when aimed.
    m.use(STEEL_DARK);
    m.lathe([
      [0, 0.056, 0], [0.0048, 0.056], [0.0062, 0.053], [0.0062, 0.048], [0.0050, 0.046, 0],
    ], 18, { chamfer: 0.0005 });
    m.at([0, 0, 0.051], null, () => knurl(m, 0.0064, 0.0046, STEEL_DARK, 16, 0.0004));
  });
}

function triggerPart(m: Mesher): void {
  m.part('trigger', [0, -0.015, -0.008], () => {
    m.use(STEEL_DARK);
    m.side(poly([
      [-0.0032, 0.002], [0.0032, 0.002], [0.0016, -0.010, 0.0025],
      [0.0042, -0.023, 0.002], [0.0005, -0.0245, 0.0012], [-0.0034, -0.010, 0.003],
    ], 0.0009), 0.006, { bevel: 0.0007 });
  });
}

/** One full-power service rifle cartridge along -Z (head at z = +0.026, spitzer tip at z = -0.052: 78 mm overall). */
function rifleCartridge(m: Mesher): void {
  m.use(BRASS);
  m.lathe([
    [0, 0.026, 0], [0.0059, 0.026], [0.0059, 0.0242], [0.0050, 0.0235],
    [0.0050, 0.0218], [0.0059, 0.0210], [0.0055, -0.018], [0.0043, -0.024], [0.0043, -0.032, 0],
  ], 14, { chamfer: 0.0002 });
  m.use(F.copper);
  m.lathe([
    [0.0040, -0.032, 0], [0.0040, -0.038], [0.0026, -0.046], [0.0008, -0.051], [0, -0.052, 0],
  ], 14);
}

/**
 * Strip reload & single-round parts (all hidden at rest and in the studio):
 * `strip`: steel 5-round charger rail (15 mm wide x 62 mm tall) seated vertically in the clip guide at z -0.005;
 * `rounds` (child of `strip`): five brass/copper cartridges stacked vertically inside the strip, pushed down 50 mm;
 * `round`: a single brass/copper cartridge for single-round top-up reloads.
 */
function ammoParts(m: Mesher): void {
  // Pivot right above the slotted clip guide (z -0.005, y = BORE + 0.020 = 0.062 is the bottom of the seated strip).
  m.part('strip', [0, BORE + 0.020, -0.005], () => {
    // Steel C-channel charger strip: 15 mm wide, 62 mm tall (y = 0 to 0.062), open in front so cartridges slide freely.
    m.use(BRIGHT_STEEL);
    const channel = poly([
      [-0.0075, -0.0032], [0.0075, -0.0032],
      [0.0075, 0.0042], [0.0052, 0.0042],
      [0.0052, -0.0010], [-0.0052, -0.0010],
      [-0.0052, 0.0042], [-0.0075, 0.0042],
    ], 0.0005, 1);
    m.at([0, 0.031, 0], [Math.PI / 2, 0, 0], () => m.front(channel, 0.062, { bevel: 0.0005 }));
    // Stamped tension spring tabs at top and bottom of the strip back.
    m.use(STEEL_DARK);
    for (const y of [0.005, 0.057]) {
      m.at([0, y, -0.0034], null, () => m.box(0.011, 0.0045, 0.0014, 0.0003));
    }

    // Five stacked rifle cartridges riding inside the strip, descending 50 mm as the thumb pushes them down.
    m.part('rounds', [0, 0, 0], () => {
      for (let i = 0; i < 5; i++) {
        const y = 0.0065 + i * 0.0118;
        const x = (i % 2 === 0 ? -1 : 1) * 0.0012;
        m.at([x, y, -0.024], null, () => rifleCartridge(m));
      }
    });
  });

  // Single cartridge positioned directly above the open receiver loading port for shell-by-shell top-up reloads.
  m.part('round', [0, BORE + 0.034, -0.055], () => {
    rifleCartridge(m);
  });
}

/**
 * Mod `furrowBayonet` (part `bayonet`):
 * - Muzzle ring at z -0.765 around the Ø 17 mm barrel
 * - Blued crossguard at z -0.765
 * - 110 mm walnut-scaled grip (-0.655 to -0.765) with slotted blued pommel engaging the lug
 * - 400 mm bright brushed steel blade (-0.775 to -1.175), 24 mm tall, 5 mm thick, one edge, deep fuller, clipped point,
 *   centered under the bore at y = BORE - 0.028.
 */
function bayonetPart(m: Mesher): void {
  const bladeY = BORE - 0.028; // 0.014
  m.part('bayonet', [0, 0, 0], () => {
    // Muzzle ring encircling the barrel at z -0.765 (inner radius 8.7 mm clears the 8.5 mm barrel; outer 11.4 mm).
    m.use(BLUED);
    m.at([0, BORE, -0.765], null, () => m.pipe(0.0114, 0.0087, 0.007, 24));
    // Sculpted blued crossguard joining the muzzle ring to the blade shoulder and lower quillon.
    const guardFront = poly([
      [-0.0055, BORE - 0.009, 0.0015], [0.0055, BORE - 0.009, 0.0015],
      [0.0072, bladeY + 0.006, 0.002], [0.0072, bladeY - 0.014, 0.002],
      [0.0048, bladeY - 0.023, 0.002], [-0.0048, bladeY - 0.023, 0.002],
      [-0.0072, bladeY - 0.014, 0.002], [-0.0072, bladeY + 0.006, 0.002],
    ], 0.0012);
    m.at([0, 0, -0.765], null, () => m.front(guardFront, 0.0075, { bevel: 0.0012 }));
    // Subtle curved lower quillon tip.
    m.side(poly([
      [-0.768, bladeY - 0.018, 0.001], [-0.762, bladeY - 0.018, 0.001],
      [-0.758, bladeY - 0.028, 0.002], [-0.765, bladeY - 0.030, 0.002],
    ], 0.001), 0.0085, { bevel: 0.001 });

    // Full-tang steel spine of the 110 mm grip (z -0.655 to -0.765).
    m.use(BLUED);
    const tangProfile = poly([
      [-0.762, bladeY + 0.011, 0.002], [-0.655, bladeY + 0.011, 0.003],
      [-0.655, bladeY - 0.012, 0.005], [-0.678, bladeY - 0.016, 0.006],
      [-0.700, bladeY - 0.012, 0.004], [-0.762, bladeY - 0.011, 0.002],
    ], 0.002);
    m.side(tangProfile, 0.007, { bevel: 0.001 });

    // Slotted bird's-head steel pommel (z -0.655 to -0.695) with recessed T-slot gripping the rifle's bayonet lug and lock stud.
    const pommelSides = poly([
      [-0.696, bladeY + 0.014, 0.002], [-0.655, bladeY + 0.014, 0.003],
      [-0.655, bladeY - 0.012, 0.005], [-0.676, bladeY - 0.0165, 0.005],
      [-0.696, bladeY - 0.011, 0.003],
    ], 0.0018);
    m.side(pommelSides, 0.016, { bevel: 0.0018 });
    // Dark recessed lug slot on top of the pommel and spring release button on the right flank.
    m.use(F.black);
    m.at([0, bladeY + 0.0142, -0.676], null, () => m.box(0.0075, 0.0024, 0.036, 0.0003));
    m.use(STEEL_DARK);
    m.at([0.0092, bladeY + 0.001, -0.672], [0, Math.PI / 2, 0], () => m.cyl(0.0038, 0.0036, 12, 0.0006));

    // Contoured dark walnut grip scales (z -0.694 to -0.760) with diagonal grip grooves and two bright steel rivets.
    m.use(WALNUT_DARK);
    const scaleOutline = poly([
      [-0.760, bladeY + 0.0095, 0.002], [-0.694, bladeY + 0.0095, 0.002],
      [-0.694, bladeY - 0.0095, 0.002], [-0.760, bladeY - 0.0095, 0.002],
    ], 0.0025);
    m.mirror(() => {
      m.at([0.0064, 0, 0], null, () => m.side(scaleOutline, 0.0062, { bevel: 0.002, smooth: 45 }));
      // Two bright steel flush grip bolts.
      for (const rz of [-0.712, -0.744]) {
        m.use(BRIGHT_STEEL);
        m.at([0.0096, bladeY, rz], [0, Math.PI / 2, 0], () => m.cyl(0.0022, 0.0012, 10, 0.0003));
      }
    });
    // Shallow diagonal traction grooves across the grip scales.
    m.use(F.black);
    m.mirror(() => {
      for (let i = 0; i < 6; i++) {
        m.at([0.0094, bladeY, -0.704 - i * 0.009], [0.22, 0, 0], () => m.box(0.0008, 0.014, 0.0012, 0.0002));
      }
    });

    // 400 mm bright brushed steel blade (z -0.775 to -1.175), 24 mm tall (y = bladeY - 0.012 .. bladeY + 0.012), 5 mm thick,
    // flat spine on top, deep milled fuller on both flanks (-0.798 to -1.075), single bevelled edge underneath, clipped point.
    // Built as a multi-station loft so the fuller, bevels and clipped point are real sculpted geometry!
    const bladeStations: { z: number; yTop: number; yBot: number; halfT: number; fuller: number }[] = [
      { z: BAYONET_BLADE_START, yTop: bladeY + 0.012, yBot: bladeY - 0.012, halfT: 0.0025, fuller: 0.0 },
      { z: -0.792,              yTop: bladeY + 0.012, yBot: bladeY - 0.012, halfT: 0.0025, fuller: 0.0 },
      { z: -0.805,              yTop: bladeY + 0.012, yBot: bladeY - 0.012, halfT: 0.0025, fuller: 0.0014 },
      { z: -0.900,              yTop: bladeY + 0.012, yBot: bladeY - 0.012, halfT: 0.0025, fuller: 0.0015 },
      { z: -1.000,              yTop: bladeY + 0.0118, yBot: bladeY - 0.0118, halfT: 0.0024, fuller: 0.0014 },
      { z: -1.070,              yTop: bladeY + 0.0114, yBot: bladeY - 0.0112, halfT: 0.0023, fuller: 0.0012 },
      { z: -1.090,              yTop: bladeY + 0.0110, yBot: bladeY - 0.0106, halfT: 0.0022, fuller: 0.0 },
      // Clipped point: spine sweeps smoothly down to meet the rising edge at the needle point (z -1.175).
      { z: -1.115,              yTop: bladeY + 0.0082, yBot: bladeY - 0.0092, halfT: 0.0019, fuller: 0.0 },
      { z: -1.142,              yTop: bladeY + 0.0046, yBot: bladeY - 0.0064, halfT: 0.0014, fuller: 0.0 },
      { z: -1.164,              yTop: bladeY + 0.0018, yBot: bladeY - 0.0028, halfT: 0.0008, fuller: 0.0 },
      { z: BAYONET_BLADE_END,   yTop: bladeY + 0.0002, yBot: bladeY - 0.0003, halfT: 0.00018, fuller: 0.0 },
    ];
    const bladeRings: V3[][] = bladeStations.map(({ z, yTop, yBot, halfT, fuller }) => {
      const h = yTop - yBot;
      const yFullTop = yTop - h * 0.16;
      const yFullMid = yTop - h * 0.34;
      const yFullBot = yTop - h * 0.52;
      const yBevel = yBot + h * 0.24;
      const fx = Math.max(0.0004, halfT - fuller);
      const bx = halfT * 0.85;
      // 12-point counter-clockwise section around the blade: flat spine, right fuller trough, right edge bevel, sharp edge,
      // left edge bevel, left fuller trough.
      return [
        [ halfT * 0.88, yTop,     z],
        [ halfT,        yFullTop, z],
        [ fx,           yFullMid, z],
        [ halfT,        yFullBot, z],
        [ bx,           yBevel,   z],
        [ 0.00015,      yBot,     z],
        [-0.00015,      yBot,     z],
        [-bx,           yBevel,   z],
        [-halfT,        yFullBot, z],
        [-fx,           yFullMid, z],
        [-halfT,        yFullTop, z],
        [-halfT * 0.88, yTop,     z],
      ];
    });
    m.use(BRIGHT_STEEL);
    m.loft(bladeRings, { capStart: true, capEnd: true });

    // Subtle darkened shadow strip seated inside the concave fuller so the groove pops from every angle.
    m.use(STEEL_DARK);
    m.mirror(() => m.at([0.0012, bladeY + 0.0038, -0.94], null, () => m.box(0.0004, 0.0052, 0.262, 0.0002)));
    // Short blued ricasso shoulder connecting crossguard (-0.765) to blade base (-0.775).
    m.use(BLUED);
    m.at([0, bladeY, -0.771], null, () => m.box(0.0056, 0.023, 0.010, 0.0008));
  });
}

/**
 * Mod `furrowLong` (part `longBarrel`, hides `barrelTip`, moves `bayonet` by -0.16):
 * Barrel extended to z -0.940 (+160 mm, 1,270 mm overall), steel collar + bayonet lug at z -0.80 to -0.855,
 * and its own hooded front sight at z -0.915.
 */
function longBarrelPart(m: Mesher): void {
  m.part('longBarrel', [0, 0, 0], () => {
    m.at([0, BORE, 0], null, () => {
      m.use(BARREL_BLUED);
      m.lathe([
        [0.0090, -0.660, 0], [0.0088, -0.800], [0.0085, LONG_MUZZLE_Z + 0.004],
        [0.0078, LONG_MUZZLE_Z], [0.0042, LONG_MUZZLE_Z, 0],
      ], 26, { chamfer: 0.0006 });
      m.use(F.black);
      m.lathe([[0.0042, LONG_MUZZLE_Z + 0.0002, 0], [0.0040, LONG_MUZZLE_Z + 0.04, 0], [0, LONG_MUZZLE_Z + 0.041, 0]], 16);
    });
    // Steel collar around the extended barrel (z -0.800 to -0.822) carrying the forward bayonet lug (z -0.820 to -0.860)
    // so the shifted bayonet pommel (-0.655 - 0.16 = -0.815 .. -0.855) seats flush on it.
    m.use(BLUED);
    const collar = poly([
      [-0.0124, BORE + 0.011, 0.004], [0.0124, BORE + 0.011, 0.004],
      [0.0124, BORE - 0.013, 0.004], [0.0085, 0.018, 0.003],
      [-0.0085, 0.018, 0.003], [-0.0124, BORE - 0.013, 0.004],
    ], 0.003);
    m.at([0, 0, -0.811], null, () => {
      m.front(collar, 0.022, { bevel: 0.0014, holes: [circle(0, BORE, 0.0087, 20)] });
      m.mirror(() => screwX(m, 0.0122, BORE - 0.006, 0, 1, 0.0018, STEEL_DARK));
    });
    bayonetLug(m, -0.820, -0.860, 0.018);
    // Hooded front sight at z -0.915 (tip at y = BORE + POST_H).
    hoodedFrontSight(m, LONG_FRONT_SIGHT_Z, 0.0086);
  });
}

/**
 * Mod `furrowSawn` (part `sawn`, hides `barrelStd`, `barrelTip`, `foreStd`, `buttStd`):
 * Barrel sawn at z -0.360 with bright bare steel cut face, filed front bead at z -0.345, fore-end sawn at z -0.330,
 * stub handguard, butt sawn behind the wrist and rounded into a cloth-taped stub grip ending at z +0.110 (~470 mm overall).
 * Both sawn wood ends are flat, pale, unvarnished raw wood with parallel saw kerf marks.
 */
function sawnPart(m: Mesher): void {
  m.part('sawn', [0, 0, 0], () => {
    // Sawn barrel cut off abruptly at z -0.360: bright bare steel flat cut face + saw marks + dark bore.
    m.at([0, BORE, 0], null, () => {
      m.use(BRIGHT_STEEL);
      // Bare metal rim around the freshly sawn muzzle face.
      m.lathe([
        [0.0108, SAWN_MUZZLE_Z + 0.002, 0], [0.0108, SAWN_MUZZLE_Z], [0.0042, SAWN_MUZZLE_Z, 0],
      ], 26, { chamfer: 0.0002 });
      m.use(F.black);
      m.lathe([[0.0042, SAWN_MUZZLE_Z + 0.0002, 0], [0.0040, SAWN_MUZZLE_Z + 0.038, 0], [0, SAWN_MUZZLE_Z + 0.039, 0]], 16);
      // Fine hack-saw scratch lines across the bare steel cut face.
      for (const y of [-0.0065, 0.0065]) {
        m.at([0, y, SAWN_MUZZLE_Z - 0.0002], [0, 0, 0.14], () => m.box(0.013, 0.0005, 0.0003, 0));
      }
      // Crude hand-filed front sight at z -0.345: a low block brazed on the sawn barrel, a filed post and bead on it,
      // the bead's top at y = BORE + SIGHT_H + 0.0005 (local 0.0151 above the barrel's top at 0.0104).
      m.at([0, 0.0104, SAWN_FRONT_SIGHT_Z], null, () => {
        const beadTop = SIGHT_H + 0.0005 - 0.0104;
        m.use(STEEL_DARK);
        m.side(poly([
          [0.008, 0, 0.0008], [-0.006, 0, 0.0008], [-0.004, beadTop - 0.0054, 0.001], [0.003, beadTop - 0.0054, 0.001],
        ], 0.0006), 0.0050, { bevel: 0.0005 });
        m.use(BRIGHT_STEEL);
        m.at([0, beadTop - 0.0032, -0.0005], null, () => m.box(0.0018, 0.0046, 0.0034, 0.0003));
        m.at([0, beadTop - 0.0009, -0.0005], null, () => m.cyl(0.0009, 0.0022, 10, 0.0002));
      });
    });

    // Stub walnut upper handguard (z -0.260 to -0.329), held by a rough dark steel clamp strip at z -0.312.
    const stubRings: V3[][] = [];
    const stubN = 14;
    for (const z of [-0.329, -0.295, -0.260]) {
      const rOut = 0.0168;
      const rIn = 0.0112;
      const ring: V3[] = [];
      for (let i = 0; i <= stubN; i++) {
        const a = -0.18 + (i / stubN) * (Math.PI + 0.36);
        ring.push([Math.cos(a) * rOut, BORE + Math.sin(a) * rOut, z]);
      }
      for (let i = stubN; i >= 0; i--) {
        const a = -0.18 + (i / stubN) * (Math.PI + 0.36);
        ring.push([Math.cos(a) * rIn, BORE + Math.sin(a) * rIn, z]);
      }
      stubRings.push(ring);
    }
    m.use(WALNUT);
    m.loft(stubRings, { capEnd: true });
    // Improvised dark steel retainer strap around the sawn fore-end stub.
    m.use(STEEL_DARK);
    const strap = poly([
      [-0.0196, 0.015, 0.005], [-0.016, 0.001, 0.005], [0.016, 0.001, 0.005], [0.0196, 0.015, 0.005],
      [0.0185, 0.044, 0.005], [0.0128, 0.0595, 0.007], [-0.0128, 0.0595, 0.007], [-0.0185, 0.044, 0.005],
    ], 0.0035, 3);
    m.at([0, 0, -0.312], null, () => m.front(strap, 0.010, { bevel: 0.001, holes: [circle(0, BORE, 0.0112, 18)] }));

    // Flat, rough, pale raw-wood sawn front end face (z -0.330) on both lower fore-end and stub handguard, with saw kerf lines.
    m.use(WOOD_RAW);
    const foreCut = poly([
      [-0.0188, 0.016, 0.004], [-0.0145, 0.003, 0.005], [0.0145, 0.003, 0.005],
      [0.0188, 0.016, 0.004], [0.0182, 0.042, 0.003], [0.0112, 0.0435, 0.002],
      [0.0108, 0.0315, 0.002], [-0.0108, 0.0315, 0.002], [-0.0112, 0.0435, 0.002],
      [-0.0182, 0.042, 0.003],
    ], 0.0012);
    m.at([0, 0, -0.3302], null, () => m.front(foreCut, 0.0026, { bevel: 0.0003 }));
    // Raw sawn wood face on the stub handguard end.
    const hgCut: V2[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = -0.12 + (i / 12) * (Math.PI + 0.24);
      hgCut.push([Math.cos(a) * 0.0166, BORE + Math.sin(a) * 0.0166]);
    }
    for (let i = 12; i >= 0; i--) {
      const a = -0.12 + (i / 12) * (Math.PI + 0.24);
      hgCut.push([Math.cos(a) * 0.0112, BORE + Math.sin(a) * 0.0112]);
    }
    m.at([0, 0, -0.3298], null, () => m.front(hgCut, 0.0024, { bevel: 0.0002 }));
    // Parallel diagonal saw kerf lines across the pale front cut face.
    m.use(WALNUT_DARK);
    for (let i = 0; i < 6; i++) {
      m.at([0, 0.007 + i * 0.0052, -0.3316], [0, 0, 0.16], () => m.box(0.032, 0.0009, 0.0004, 0));
    }

    // Sawn stub grip behind the wrist (z +0.082 to +0.110): rounded down into a compact pistol-stub ending at z +0.110,
    // with a flat, pale raw-wood sawn rear heel face and saw lines.
    m.use(WALNUT);
    const stubGrip: [number, number, number, number][] = [
      [0.082, 0.0182,  0.0095, -0.0370],
      [0.095, 0.0176,  0.0065, -0.0430],
      [0.107, 0.0164,  0.0010, -0.0465],
    ];
    m.loft(stubGrip.map(([z, hw, yt, yb]) => stockRing(z, hw, yt, yb, 0, 0)));
    // Flat, rough, pale raw-wood rear sawn cut face at z +0.108..+0.110.
    m.use(WOOD_RAW);
    const rearCut = poly([
      [-0.0158, -0.004, 0.005], [-0.010, 0.0015, 0.004], [0.010, 0.0015, 0.004],
      [0.0158, -0.004, 0.005], [0.0162, -0.036, 0.006], [0.010, -0.0465, 0.005],
      [-0.010, -0.0465, 0.005], [-0.0162, -0.036, 0.006],
    ], 0.002);
    m.at([0, 0, SAWN_BUTT_Z - 0.0014], null, () => m.front(rearCut, 0.0028, { bevel: 0.0004 }));
    // Saw lines across the pale rear sawn wood face.
    m.use(WALNUT_DARK);
    for (let i = 0; i < 7; i++) {
      m.at([0, -0.004 - i * 0.0062, SAWN_BUTT_Z + 0.0001], [0, 0, -0.18], () => m.box(0.027, 0.0009, 0.0004, 0));
    }

    // Cloth tape (`TAPE`) wrapped in overlapping diagonal bands around the stub grip (z +0.034 to +0.096).
    m.use(TAPE);
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const z = 0.038 + t * 0.054;
      const yc = -0.006 - t * 0.013;
      const bandLoop = poly([
        [-0.0190, 0.022, 0.008], [0.0190, 0.022, 0.008],
        [0.0192, -0.023, 0.008], [-0.0192, -0.023, 0.008],
      ], 0.007, 3);
      m.at([0, yc, z], [0.28 + (i % 2) * 0.07, 0, (i % 2 === 0 ? 1 : -1) * 0.05], () => {
        m.front(bandLoop, 0.0115, { bevel: 0.0011, smooth: 45 });
      });
    }
  });
}

/**
 * Mod `furrowScope` (part `scope` + inner `scopeFront`, built on the pattern of `acog()` in `models/optics.ts`):
 * - Steel side mounting plate bolted to the receiver's LEFT flank (z -0.17 to -0.01)
 * - Two offset ring bases holding the Ø 19 mm blued tube on axis [SCOPE_X = -0.024, SCOPE_Y = BORE + 0.052]
 * - Tube 270 mm long from z -0.21 (slight bell Ø 24 mm) to z +0.06 (eyepiece with 17 mm clear radius + short eyecup)
 * - Knurled brass elevation drum on top (no numerals)
 * - Reticle: pointed black post from below (tip at [0, 0, SCOPE_RETICLE_Z]) and thin horizontal bar each side
 * - Strip (15 mm wide, x ±0.0075) clears the Ø 19 mm tube (right edge x = -0.0145) by 7 mm; bolt handle on right is free.
 */
function scopePart(m: Mesher): ModLook {
  const name = 'scope';
  const front = 'scopeFront';

  m.part(name, [SCOPE_X, SCOPE_Y, 0], () => {
    // Left-flank steel mounting plate bolted to receiver (-0.0155 in gun space -> local x = -0.0155 - SCOPE_X = +0.0085).
    const plateX = -0.0158 - SCOPE_X;
    const plateY = 0.041 - SCOPE_Y;
    m.use(BLUED);
    m.at([plateX, plateY, -0.090], null, () => {
      m.side(poly([
        [-0.080, -0.010, 0.002], [0.080, -0.010, 0.002],
        [0.080, 0.011, 0.002], [-0.080, 0.011, 0.002],
      ], 0.002), 0.0055, { bevel: 0.001 });
      // Three slotted mounting screws into the left receiver wall.
      for (const sz of [-0.062, 0.0, 0.062]) screwX(m, -0.003, 0.0, sz, -1, 0.0024, STEEL_DARK);
    });
    // Rear offset ring base (z = -0.030, behind the open port & clear of the clip guide's 15 mm slot).
    scopeRing(m, -0.030, plateX, plateY);

    // Eyepiece housing (always visible when fitted), wound +Z -> -Z on outside and -Z -> +Z on inside bore so normals face outward.
    m.use(BLUED);
    m.lathe([
      [0.0168, SCOPE_EYE_BACK - 0.004, 0], [SCOPE_EYE_R, SCOPE_EYE_BACK - 0.002],
      [SCOPE_EYE_R, SCOPE_EYE_END - 0.005], [0.0192, SCOPE_EYE_END - 0.005],
      [0.0192, 0.042], [0.0172, 0.036], [0.0125, 0.027], [0.0095, 0.022, 0],
    ], 34, { chamfer: 0.0006 });
    // Short dark rubber eyecup at the back lip (z +0.056 to +0.062).
    m.use(F.rubber);
    m.lathe([
      [SCOPE_EYE_R + 0.0002, SCOPE_EYE_END], [0.0198, SCOPE_EYE_END - 0.001],
      [0.0198, SCOPE_EYE_END - 0.0065], [SCOPE_EYE_R + 0.0002, SCOPE_EYE_END - 0.0065],
      [SCOPE_EYE_R + 0.0002, SCOPE_EYE_END],
    ], 34);
    // Eyepiece glass pane at SCOPE_EYE_BACK.
    m.glass(() => m.at([0, 0, SCOPE_EYE_BACK + 0.001], null, () => m.cyl(SCOPE_EYE_R, 0.0006, 34, 0)));

    // Reticle at z = SCOPE_RETICLE_Z (-0.030): pure unlit black (`stadia`, zero glow) so it survives the uScope discard mask.
    // Classic trench-scope reticle: pointed vertical post from below with its tip dead on [0, 0], flanked by a thin bar each side.
    m.at([0, 0, SCOPE_RETICLE_Z], null, () => {
      m.glow('stadia', () => {
        // Lower vertical post rising from bottom to y = -0.0018, topped by a crisp tapered point ending dead on [0, 0].
        m.at([0, -0.010, 0], null, () => m.box(0.00072, 0.0164, 0.0002, 0));
        m.front([[-0.00036, -0.0018], [0.00036, -0.0018], [0, 0]], 0.0002, { bevel: 0 });
        // Thin horizontal bar each side at y = 0, leaving a crisp sighting gap around the pointed tip.
        m.mirror(() => m.at([0.0098, 0, 0], null, () => m.box(0.0156, 0.0003, 0.0002, 0)));
      });
    });

    // Forward tube, front ring, brass elevation drum and slight objective bell: hidden once aimed past INNER_AT (0.85)
    // so nothing ahead of the eyepiece can occlude the magnified view.
    m.part(front, [0, 0, 0], () => {
      m.use(BLUED);
      // Main Ø 19 mm blued tube (r = 0.0095) from z +0.022 forward to objective flare (-0.165) and Ø 24 mm bell (-0.210).
      m.lathe([
        [0.0095, 0.023, 0], [0.0095, -0.162], [0.0112, -0.175], [0.0120, -0.186],
        [0.0120, -0.210], [0.0104, -0.210], [0.0102, -0.203], [0, -0.203, 0],
      ], 28, { chamfer: 0.0005 });
      // Dark coated objective lens + glass.
      m.use(LENS);
      m.at([0, 0, -0.2035], null, () => m.cyl(0.0102, 0.0005, 24, 0));
      m.glass(() => m.at([0, 0, -0.2045], null, () => m.cyl(0.0102, 0.0005, 24, 0)));

      // Front offset ring base at z = -0.142.
      scopeRing(m, -0.142, plateX, plateY);

      // Turret saddle and knurled BRASS elevation drum on top of the tube (z = -0.082), no numerals.
      m.use(BLUED);
      m.at([0, 0.009, -0.082], null, () => m.box(0.015, 0.008, 0.022, 0.0014));
      m.use(BRASS);
      m.at([0, 0.0165, -0.082], [Math.PI / 2, 0, 0], () => {
        // Wound +Z -> -Z so brass drum normals face outward.
        m.lathe([
          [0, 0.006, 0], [0.0076, 0.006], [0.0086, 0.0045], [0.0086, -0.003], [0.0068, -0.004, 0],
        ], 24, { chamfer: 0.0005 });
      });
      m.at([0, 0.0195, -0.082], [Math.PI / 2, 0, 0], () => knurl(m, 0.0088, 0.0052, BRASS, 22, 0.0005));
      // Small blued turret lock screw on top centre of the brass drum and a blued windage boss on the left.
      m.use(STEEL_DARK);
      m.at([0, 0.0228, -0.082], [Math.PI / 2, 0, 0], () => m.cyl(0.0026, 0.0014, 12, 0.0003));
      m.at([-0.012, 0, -0.082], [0, Math.PI / 2, 0], () => m.cyl(0.0046, 0.006, 14, 0.0006));
    });
  });

  return {
    part: name,
    inner: front,
    rear: null,
    eye: { socket: `${name}Eye`, radius: SCOPE_EYE_R },
    sight: [SCOPE_X, SCOPE_Y, SCOPE_RETICLE_Z],
    relief: SCOPE_EYE_RELIEF + SCOPE_EYE_END - SCOPE_RETICLE_Z,
  };
}

/** Sculpted blued steel offset bracket + split clamp ring joining the left receiver plate to the Ø 19 mm scope tube. */
function scopeRing(m: Mesher, z: number, plateX: number, plateY: number): void {
  m.use(BLUED);
  // Swept L-strut rising from the side plate (plateX, plateY) up and out to the scope ring at (0, 0), staying well left
  // of the open receiver top and charger strip.
  const arm = poly([
    [plateX - 0.002, plateY - 0.004, 0.0015], [plateX + 0.0022, plateY - 0.004, 0.0015],
    [plateX + 0.0022, plateY + 0.011, 0.002], [0.0075, -0.009, 0.003],
    [-0.0075, -0.009, 0.003], [-0.008, plateY + 0.014, 0.005],
  ], 0.0016);
  m.at([0, 0, z], null, () => {
    m.front(arm, 0.013, { bevel: 0.0012 });
    // Split ring clamping around the Ø 19 mm tube (inner r = 0.0095, outer r = 0.0124).
    m.pipe(0.0124, 0.0095, 0.013, 24);
    // Clamping ears on the left side of the ring with steel pinch screw.
    m.at([-0.0132, 0, 0], null, () => m.box(0.0048, 0.0072, 0.011, 0.0009));
    screwY(m, -0.0132, 0.0038, 0, 0.0018, STEEL_DARK);
  });
}

function build(kit: Kit): { model: Model; mods: ViewDef['mods'] } {
  const m = kit.mesher();
  m.bevel = 0.0012;

  coreStock(m);
  foreStdPart(m);
  buttStdPart(m);
  receiver(m);
  rearBarrelAndSight(m);
  standardBarrels(m);
  boltPart(m);
  triggerPart(m);
  ammoParts(m);
  bayonetPart(m);
  longBarrelPart(m);
  sawnPart(m);
  const scopeLook = scopePart(m);

  // Zero glow on this rifle: `stadia` is pure black [0x000000, 1] so the mechanical reticle renders unmasked inside the scope.
  const model = new Model(m, kit.mats, { glows: { stadia: [0x000000, 1] } });
  eyepieceShade(model, 'scope', [0, 0, SCOPE_EYE_BACK], SCOPE_EYE_R);

  // Muzzle & ejection sockets.
  model.socket('muzzle', [0, BORE, MUZZLE_Z - 0.002]);
  model.socket('muzzleLong', [0, BORE, LONG_MUZZLE_Z - 0.002]);
  model.socket('muzzleSawn', [0, BORE, SAWN_MUZZLE_Z - 0.002]);
  model.socket('eject', [0.019, BORE + 0.014, -0.055]);

  // Hand sockets: right palm seated snugly on the slim wrist with index finger reaching the trigger;
  // left palm cradling the fore-end right under the finger grooves (clear of the lower band at -0.42).
  model.hand('gripR', [0.0165, -0.022, 0.044], [0.04, -0.94, 0.34], [-0.28, -0.10, -0.95]);
  model.support('gripL', [0, 0.0015, -0.32]);
  // Cut-down hand sockets: right palm on the cloth-taped stub grip, left palm under the sawn fore-end well behind the muzzle.
  model.hand('gripRSawn', [0.0185, -0.025, 0.046], [0.04, -0.94, 0.34], [-0.28, -0.10, -0.95]);
  model.support('gripLSawn', [0, -0.004, -0.26]);
  // Bolt knob socket (rides part `bolt`).
  model.hand('boltHold', [0.054, -0.028, 0.009], [0, -1, 0], [0, 0, -1], 'bolt');
  // Strip & single-round reload sockets (ride `strip`, `rounds`, `round`).
  // The strip is held from its left side, palm toward it and fingers up and forward over the rounds, so the forearm comes in
  // from below and the strip's top and the five rounds face the eye; the push rides `rounds` down the same 50 mm.
  model.grasp('stripHold', [-0.03, 0.032, -0.03], [1, 0.12, 0], [0.12, 0.55, -0.83], 'strip');
  model.grasp('stripPush', [-0.03, 0.032, -0.03], [1, 0.12, 0], [0.12, 0.55, -0.83], 'rounds');
  // A single round held the same way, from its left side with the fingers over it, so the brass shows to the eye.
  model.grasp('roundHold', [-0.026, -0.006, -0.016], [1, 0.25, 0], [0.12, 0.45, -0.88], 'round');

  return {
    model,
    mods: {
      // Scope listed first so when combined with `furrowLong` or `furrowSawn`, the scope's sight picture always wins.
      // Irons stay on the gun (`def.irons` intentionally unset).
      furrowScope: scopeLook,
      furrowBayonet: { part: 'bayonet' },
      furrowLong: {
        part: 'longBarrel',
        hides: 'barrelTip',
        muzzle: 'muzzleLong',
        moves: { part: 'bayonet', z: -0.16 },
        sight: [0, BORE + POST_H, LONG_FRONT_SIGHT_Z],
        rear: [0, BORE + SIGHT_H, REAR_SIGHT_Z],
        relief: EYE_Z - LONG_FRONT_SIGHT_Z,
      },
      furrowSawn: {
        part: 'sawn',
        hides: ['barrelStd', 'barrelTip', 'foreStd', 'buttStd'],
        muzzle: 'muzzleSawn',
        sight: [0, BORE + SIGHT_H + 0.0005, SAWN_FRONT_SIGHT_Z],
        rear: [0, BORE + SIGHT_H, REAR_SIGHT_Z],
        relief: EYE_Z - SAWN_FRONT_SIGHT_Z,
      },
    },
  };
}

/**
 * Per-frame animation clip.
 * Strict invariants:
 * - `a.gunR.y` and `a.gunR.z` are NEVER modified (zero roll, zero twist in every clip).
 * - At least one hand remains on the rifle in every frame of every clip.
 * - All bayonet motions read `BAYONET` timings directly and are ignored when `furrowBayonet` is not fitted.
 */
function clip(a: Anim): void {
  const P = a.parts;
  const sawn = a.mods?.has('furrowSawn') === true;
  const bayonetOn = a.mods?.has('furrowBayonet') === true;
  const gripR = sawn ? 'gripRSawn' : 'gripR';
  const gripL = sawn ? 'gripLSawn' : 'gripL';
  a.right.base = gripR;
  a.left.base = gripL;

  pullTrigger(a, 0.08, 0.28);

  // Strip, five rounds and single round are hidden at rest (and in the shop studio).
  P.strip!.visible = false;
  P.rounds!.visible = false;
  P.round!.visible = false;

  // --- Bolt cycle (0.80 s) -----------------------------------------------------------------------
  let boltLift = 0;
  let boltBack = 0;
  let boltHand = 0;
  if (a.reload < 0) {
    const boltTime = a.sinceCycle >= 0 ? a.sinceCycle : a.sinceFire;
    const b = boltPose(boltTime);
    boltLift = b.lift;
    boltBack = b.back;
    boltHand = b.hand;
    // Subtle dip and settle while working the bolt: position and pitch only (no roll, no twist).
    a.gunP.y -= b.hand * 0.014;
    a.gunP.z -= b.back * 0.024;
    a.gunR.x -= b.hand * 0.05 - b.back * 0.03;
  }

  // --- Draw (0.30 s): smooth rise in position and pitch only -------------------------------------
  if (a.draw < 1) {
    const down = 1 - outCubic(a.draw);
    a.gunP.y -= down * 0.045;
    a.gunR.x -= down * 0.18;
  }

  // --- Reload: five-round strip (empty) or single rounds (top-up) --------------------------------
  const p = a.reload;
  if (p >= 0) {
    if (a.reloadShells > 0) {
      // Single rounds through the open action: bolt opens during `start` (0.4 s), left hand feeds each cartridge
      // (`step`, 0.36 s, seating at 0.72 of the step), bolt shuts during `end` (0.4 s).
      const count = a.reloadShells;
      const start = a.reloadStart > 0 ? a.reloadStart : 0.22;
      const step = a.reloadStep > 0 ? a.reloadStep : (0.78 - start) / count;
      const endStart = Math.min(0.95, start + count * step);
      const tail = Math.max(0.05, 1 - endStart);

      // Open bolt over `start`: right hand works bolt while left hand holds fore-end, back on wrist before first round leaves.
      const openLift = inOut(seg(p, start * 0.1, start * 0.42));
      const openBack = inOut(seg(p, start * 0.42, start * 0.78));
      const openHand = hold(p, 0, start * 0.14, start * 0.78, start * 0.96);

      // Close bolt over `endStart..1`: left hand is back on fore-end, right hand shoves forward & locks by 0.45 of tail.
      const closeBack = 1 - inOut(seg(p, endStart + tail * 0.16, endStart + tail * 0.48));
      const closeLift = 1 - inOut(seg(p, endStart + tail * 0.48, endStart + tail * 0.78));
      const closeHand = hold(p, endStart + tail * 0.02, endStart + tail * 0.16, endStart + tail * 0.78, 0.98);

      boltLift = openLift * closeLift;
      boltBack = openBack * closeBack;
      boltHand = Math.max(openHand, closeHand);

      // Present the open receiver gently in position & pitch only (never rolled or twisted).
      const present = hold(p, 0, start * 0.8, endStart, Math.min(1, endStart + tail * 0.7));
      let seatThud = 0;
      let leftW = 0;
      const fetch = step * 0.66;
      const pushOut = step * 0.22;
      for (let i = 0; i < count; i++) {
        const at = start + (i + 0.72) * step;
        if (p > at - fetch && p < at + pushOut) {
          const pushEnd = pushOut * 0.35;
          // The hand reaches the belt first; the cartridge shows only once it is in the fingers.
          const grab = at - fetch * 0.65;
          P.round!.visible = p > grab && p < at + pushEnd;
          const u = inOut(seg(p, grab, at));
          const sink = p > at ? inOut(seg(p, at, at + pushEnd)) : 0;
          P.round!.position.x += (1 - u) * -0.15;
          P.round!.position.y += (1 - u) * -0.20 + Math.sin(u * Math.PI) * 0.045 - sink * 0.036;
          P.round!.position.z += (1 - u) * 0.06;
          // Nose up while it is carried, so the cartridge shows its length, levelling as it goes in.
          P.round!.rotation.x += (1 - u) * 0.9;
          leftW = Math.max(leftW, hold(p, at - fetch, grab, at + pushEnd, at + pushOut));
        }
        seatThud = Math.max(seatThud, p >= at ? thud(seg(p, at, at + step * 0.35)) : 0);
      }
      a.gunP.x -= present * LOAD_X;
      a.gunP.y -= present * LOAD_Y + seatThud * 0.005;
      a.gunP.z += present * LOAD_Z;
      a.gunR.x -= present * LOAD_PITCH + seatThud * 0.015;

      if (leftW > 0) {
        a.left.fingerRate = 40;
        a.left.to('roundHold', leftW);
        a.left.shape(HANDS.pinch, leftW);
      }
    } else {
      // Five-round strip reload from empty (1.9 s):
      // 0–0.16 right hand opens bolt, back on wrist by 0.18;
      // 0.20–0.27 left hand to the pouch and onto the strip, carried in by 0.39 where it seats in the clip guide;
      // 0.44–0.60 thumb pushes five rounds down 50 mm; 0.60–0.70 left hand back on fore-end;
      // 0.72–0.86 right hand shoves bolt shut (0.79) & locks; 0.80 empty strip knocked out & spins away, hidden by 0.90;
      // 0.86–1.00 right hand back on wrist.
      const openLift = inOut(seg(p, 0.03, 0.08));
      const openBack = inOut(seg(p, 0.08, 0.14));
      const closeBack = 1 - inOut(seg(p, 0.73, 0.79));
      const closeLift = 1 - inOut(seg(p, 0.79, 0.86));
      boltLift = openLift * closeLift;
      boltBack = openBack * closeBack;
      boltHand = Math.max(hold(p, 0.0, 0.03, 0.14, 0.18), hold(p, 0.70, 0.73, 0.86, 0.96));

      // Lower and pitch the rifle so the open action and clip guide show clearly (no roll, no twist).
      const present = hold(p, 0.10, 0.24, 0.72, 0.92);
      const seatBump = p >= 0.39 ? thud(seg(p, 0.39, 0.46)) : 0;
      const stripPush = inOut(seg(p, 0.44, 0.60));
      // Brought low and toward the middle with the muzzle tipped down, so the eye looks down into the open action and the guide.
      a.gunP.x -= present * LOAD_X;
      a.gunP.y -= present * LOAD_Y + seatBump * 0.005 + stripPush * 0.008;
      a.gunP.z += present * LOAD_Z;
      a.gunR.x -= present * LOAD_PITCH + seatBump * 0.015;

      // Strip & five rounds motion.
      if (p >= 0.24 && p < 0.90) {
        P.strip!.visible = true;
        P.rounds!.visible = p < 0.62;
        if (p < 0.39) {
          // Taken from the pouch (in the hand from 0.27) and carried up into the clip guide, staying right of the left-side scope.
          const u = inOut(seg(p, 0.27, 0.39));
          P.strip!.position.x += (1 - u) * -0.14;
          P.strip!.position.y += (1 - u) * -0.20 + Math.sin(u * Math.PI) * 0.055;
          P.strip!.position.z += (1 - u) * 0.08;
          P.strip!.rotation.x += (1 - u) * 0.45;
        } else if (p >= 0.79) {
          // Empty strip knocked out by the closing bolt face at 0.79–0.80: flies >12 cm up & right and spins clear.
          const fly = seg(p, 0.79, 0.90);
          P.strip!.position.x += fly * 0.13;
          P.strip!.position.y += fly * 0.12 - fly * fly * 0.04;
          P.strip!.position.z -= fly * 0.05;
          P.strip!.rotation.z -= fly * 4.4;
          P.strip!.rotation.x += fly * 2.2;
        }
        // Five brass rounds sink 50 mm down into the internal magazine between 0.44 and 0.60 while the strip stays seated.
        P.rounds!.position.y -= stripPush * 0.050;
      }

      // Left hand sequence: strictly between 0.20 and 0.70 (while right hand is firmly on the wrist!).
      const toPouch = inOut(seg(p, 0.20, 0.245));
      const toStrip = inOut(seg(p, 0.245, 0.27));
      const toPush = inOut(seg(p, 0.39, 0.44));
      const backToFore = inOut(seg(p, 0.60, 0.70));
      a.left.fingerRate = 38;
      if (p >= 0.20 && p < 0.70) {
        a.left.to('pouchL', toPouch);
        a.left.to('stripHold', toStrip);
        a.left.to('stripPush', toPush);
        a.left.to(gripL, backToFore);
        const pinchW = hold(p, 0.24, 0.30, 0.58, 0.68);
        a.left.shape(HANDS.pinch, pinchW);
      }
    }
  }

  // Apply bolt lift (1.05 rad) & pull (108 mm) and right hand tracking to knob.
  P.bolt!.rotation.z += boltLift * 1.05;
  P.bolt!.position.z += boltBack * 0.108;
  if (boltHand > 0) {
    a.right.to('boltHold', boltHand);
    a.right.shape(HANDS.grip, boltHand);
  }

  // --- Bayonet poses (only when `furrowBayonet` is fitted; position and pitch only) --------------
  if (bayonetOn && a.reload < 0) {
    const sw = a.swing;
    const sp = Math.min(1, Math.max(0, a.swingP));
    const swingOn = sw === 'stab' || sw === 'heavy' || sw === 'cleave';

    // Wind-up (`a.charge` 0..1): back 9 cm, down 3 cm, levelled. Fades smoothly into any triggered thrust.
    const ch = swingOn ? a.charge * (1 - seg(sp, 0, 0.08)) : a.charge;
    if (ch > 0) {
      a.gunP.z += ch * 0.09;
      a.gunP.y -= ch * 0.03;
      a.gunR.x -= ch * 0.03;
    }

    if (sw === 'stab') {
      // Forward peaking at `BAYONET.stab.impactAt` (0.06 s -> 0.1765 of 0.34 s), held to 0.40, back by 1.0. Only 12 cm of it is
      // travel; the rest is the muzzle lifted THRUST_LIFT on a lower, right-hand line, so the blade rises into the middle of the view
      // and the stock's end stays down at the right, out of it.
      const peak = BAYONET.stab.impactAt / BAYONET.stab.seconds;
      const thrust = hold(sp, 0, peak, 0.40, 1.0);
      a.gunP.z -= thrust * STAB_REACH;
      a.gunP.x += thrust * 0.035;
      a.gunP.y -= thrust * 0.02;
      a.gunR.x += thrust * THRUST_LIFT;
    } else if (sw === 'heavy') {
      // Lunge: forward LUNGE_REACH in the first 0.08 s, held through the lunge, then wrenched back LUNGE_WRENCH & to rest.
      const dur = Math.max(a.swingSeconds, BAYONET.lunge.seconds + 0.1);
      const lungeIn = Math.min(0.25, 0.08 / dur);
      const lungeHoldEnd = Math.min(0.62, BAYONET.lunge.seconds / dur);
      const wrenchPeak = Math.min(0.8, lungeHoldEnd + 0.12);
      // In fast, held through the lunge, then a hard wrench back (the blade pulled out) and an easy return to rest. The travel is
      // short and the muzzle lifts on a lower, right-hand line, as the stab's, so the stock stays out of the middle of the view.
      const thrustIn = inOut(seg(sp, 0, lungeIn));
      const wrench = outCubic(seg(sp, lungeHoldEnd, wrenchPeak));
      const home = 1 - inOut(seg(sp, wrenchPeak, 1.0));
      const reach = thrustIn * (LUNGE_REACH - LUNGE_WRENCH * wrench) * home;
      a.gunP.z -= reach;
      a.gunP.x += thrustIn * 0.04 * home;
      a.gunP.y -= thrustIn * 0.025 * home;
      a.gunR.x += thrustIn * THRUST_LIFT * home - Math.sin(wrench * Math.PI) * 0.05;
    } else if (sw === 'cleave') {
      // Downward stab on a floored target: pitched down 0.5 rad and driven 20 cm along its pitched barrel length.
      const peak = BAYONET.floor.impactAt / BAYONET.floor.seconds;
      const downPitch = hold(sp, 0, peak * 0.75, 0.58, 1.0);
      const drive = hold(sp, peak * 0.2, peak, 0.52, 0.92);
      const angle = 0.5 * downPitch;
      a.gunR.x -= angle;
      // 20 cm driven along the pitched -Z axis: dz = -0.20 * cos(0.5), dy = -0.20 * sin(0.5).
      a.gunP.z -= drive * 0.20 * Math.cos(0.5);
      a.gunP.y -= drive * 0.20 * Math.sin(0.5);
    }
  }
}

export function furrowDef(kit: Kit): ViewDef {
  const { model, mods } = build(kit);
  return {
    id: 'furrow',
    model,
    mods,
    pos: [0.145, -0.125, -0.41],
    rot: [0.02, 0.075, 0],
    // Iron sights: the compact hooded post's tip seen in the folded tangent leaf's notch, the eye EYE_Z behind the wrist.
    sight: [0, BORE + POST_H, FRONT_SIGHT_Z],
    rear: [0, BORE + SIGHT_H, REAR_SIGHT_Z],
    relief: EYE_Z - FRONT_SIGHT_Z,
    // Heavy service rifle kick straight back and up: no roll and no twist.
    recoil: { back: 0.068, lift: 0.015, pitch: 0.11, yaw: 0, roll: 0, omega: 27, zeta: 0.54 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.04,
    animate: clip,
    dress(root) {
      // The rig dresses the live model every frame after the clip, which shows these parts while it loads: leave it alone.
      // A shop or dropped copy (a clone) never loads, so it hides them.
      if (root === model.root) return;
      for (const name of ['strip', 'rounds', 'round']) {
        const part = root.getObjectByName(name);
        if (part) part.visible = false;
      }
    },
  };
}
