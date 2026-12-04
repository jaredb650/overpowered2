/**
 * The Awl: a bolt-action scout rifle after the Steyr Scout, built our own way. A slim sage polymer stock in one line from the
 * fore-end tip to the butt: a dead-straight comb, a skeletal butt whose window carries the spare magazine, a near-vertical
 * grip behind a big moulded guard, and a fore-end whose lower half is the two folded bipod legs. A dark gunmetal receiver
 * with an integral rail that runs on past the action, so the long-eye-relief scope sits forward over the barrel. A bright
 * fluted bolt with a swept handle and a black ball knob, a six-flute barrel, a ported muzzle cap. One amber inset line a flank.
 *
 * Fitted with `.50 Cal` (`awl50`), the slim scout furniture hides and transforms into a full heavy anti-materiel bolt-action
 * rifle (~1.5x cross-section): a tall slab-sided billet gunmetal receiver with an extended monolithic top rail, contrasting
 * sage-olive armored chassis panels with milled slots, a very long deeply fluted 36 mm heavy bull barrel, an oversized
 * twin-chamber statement muzzle brake, a long folding telescoping bipod hung under the fore-end, a squared adjustable skeleton
 * stock with an elevated cheek riser and vented heavy recoil pad, a fat protruding box magazine, and a massive bolt shroud and
 * tactical knob.
 *
 * Origin at the top of the grip, -Z forward. The bolt lifts, runs back and returns on `boltPose`; the case leaves the port on
 * the weapon system's own eject cue.
 */
import * as THREE from 'three';
import type { ModId } from '../../../core/gameplay';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import { circle, curve, ngon, poly, slotRow, type V2 } from '../kit/shapes';
import { coil, hexX, knurl, rail, screwX } from '../kit/details';
import { hold, inOut, outCubic, seg } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { acog, acogShade, OPTIC_GLOWS } from './optics';
import { TORCH, weaponLight } from './light';
import { LASER_GLOW, SNIPER_LAM_RANGE, lamSocket, weaponLam } from './laser';
import { GREASE } from '../../mods';

const BORE = 0.047;
const MUZZLE = -0.61;
/** The extended barrel's muzzle (`awlBarrel`), 12 cm on, and how far the can goes forward with it to sit over its brake. */
const LONG = MUZZLE - 0.12;
const CAN_REST_Z = MUZZLE + 0.036;
const CAN_SHIFT = LONG + 0.072 - CAN_REST_Z;
/**
 * The .50 Cal anti-materiel muzzles: standard .50 Cal runs 23 cm past the scout's muzzle (to -0.84 m); paired with `awlBarrel`
 * (`cal50Long`) it stretches another 17 cm out to -1.01 m. When `awlCan` is fitted on either, the huge brake head comes off and
 * the suppressor threads flush onto the heavy barrel's front shoulder.
 */
const MUZZLE_50 = -0.84;
const LONG_50 = -1.01;
const BARREL50_SPLIT = -0.605;
const BARREL50_R = 0.0182;
const BARREL50_FLUTE = 0.0044;
const BRAKE50_LEN = 0.108;
const BRAKE50_W = 0.082;
const BRAKE50_H = 0.048;
const CAN_50_STD_Z = MUZZLE_50 + BRAKE50_LEN + 0.004;
const CAN_50_LONG_Z = LONG_50 + BRAKE50_LEN + 0.004;
/** Receiver ends, and the integral rail: its base and top, and how far forward it runs past the action. */
const REC_FRONT = -0.135;
const REC_REAR = 0.1;
const RAIL_BASE = 0.0706;
const RAIL_TOP = 0.078;
const RAIL_FRONT = -0.205;
/** .50 Cal heavy billet receiver and armored fore-end envelope (~1.5x cross-section of the scout). */
const REC50_W = 0.024;
const REC50_LOW = 0.01;
const REC50_HIGH = 0.0715;
const REC50_FRONT = -0.175;
const REC50_REAR = 0.112;
const RAIL50_FRONT = -0.34;
const FORE50_W = 0.027;
const FORE50_TIP = -0.455;
const BELLY50 = -0.026;
/** Where the stock's upper edge runs along the action, under the bolt handle's arc. */
const STOCK_TOP = 0.034;
/** The fore-end's underside, which is the bipod legs' underside. */
const BELLY = -0.014;
const TIP = -0.402;
/** The scout scope's axis and middle. */
const SCOPE_Y = 0.104;
const SCOPE_Z = -0.15;

const STOCK: Finish = { color: 0x5a604e, rough: 0.66, metal: 0.03, wear: 0.06 };
const STOCK_GRIP: Finish = { color: 0x5a604e, rough: 0.82, metal: 0.02, wear: 0, kind: Kind.stipple };
const CHASSIS50: Finish = { color: 0x525a48, rough: 0.62, metal: 0.06, wear: 0.1 };
const CHASSIS50_GRIP: Finish = { color: 0x525a48, rough: 0.84, metal: 0.03, wear: 0, kind: Kind.stipple };
const GUNMETAL: Finish = { color: 0x2c2f34, rough: 0.4, metal: 0.65, wear: 0.18 };
const STEEL50: Finish = { color: 0x454c56, rough: 0.32, metal: 0.88, wear: 0.2 };
const BARREL: Finish = { ...F.barrel, wear: 0.1 };
const BARREL50: Finish = { color: 0x464c55, rough: 0.26, metal: 0.96, wear: 0.14, heat: 1, kind: Kind.brushed };
const STAINLESS: Finish = { color: 0xc3c8cd, rough: 0.22, metal: 1, wear: 0.05, kind: Kind.brushed };
const LENS: Finish = { color: 0x07090d, rough: 0.12, metal: 0.25, wear: 0 };
/** The greased bolt's film: amber, wet and near mirror-smooth, laid in the flutes. */
const GREASE_FILM: Finish = { color: 0x9a7424, rough: 0.04, metal: 0.55, wear: 0 };

/**
 * The bolt after a shot, on the row's `cycleTime` of 0.65 s and its `cycleFoley` cues (data.ts): lift 0.068-0.164 s, pull
 * 0.164-0.274 (the case out at 0.205), push 0.383-0.506, lock 0.534-0.616, the hand back on the grip by 0.65.
 */
export function boltPose(seconds: number): { lift: number; back: number; hand: number } {
  const lift = inOut(seg(seconds, 0.068, 0.164)) * (1 - inOut(seg(seconds, 0.534, 0.616)));
  const back = inOut(seg(seconds, 0.164, 0.274)) * (1 - inOut(seg(seconds, 0.383, 0.506)));
  return { lift, back, hand: hold(seconds, 0.027, 0.089, 0.616, 0.65) };
}

/**
 * The fore-end's underside, which is the legs': flat back by the magazine, sweeping up to the nose. Profile corners take a
 * radius at least the prism's bevel, or the inset cap folds over itself and fills the holes.
 */
const LEG_LINE: V2[] = curve([[-0.168, BELLY], [-0.27, BELLY], [-0.34, -0.009], [-0.385, -0.0005], [TIP + 0.004, 0.006]], 5);
const SEAM = 0.0125;

/** The fore-end and the stock along the action: one profile, the barrel channel's top just under the bore. */
function foreStock(m: Mesher): void {
  m.use(STOCK);
  const outline = poly([
    [TIP, SEAM + 0.006, 0.006], [TIP + 0.016, 0.0345, 0.012], [REC_FRONT - 0.012, 0.0398, 0.01], [REC_FRONT + 0.004, STOCK_TOP, 0.006],
    [REC_REAR + 0.006, STOCK_TOP, 0.007], [REC_REAR + 0.006, -0.008, 0.007], [-0.004, BELLY, 0.008], [-0.168, BELLY, 0.007],
    [-0.168, SEAM, 0.004], [TIP + 0.01, SEAM, 0.007],
  ], 0.006);
  // Long windows under the barrel channel, through to the far side.
  m.side(outline, 0.036, { bevel: 0.0058, smooth: 50, holes: slotRow(-0.352, 0.0238, -0.2, 0.0238, 4, 0.028, 0.0072, 0) });
  // The seam over the legs, and the barrel channel's dark floor.
  m.use(F.black);
  m.at([0, SEAM - 0.0004, -0.285], null, () => m.box(0.033, 0.0012, 0.23, 0.0003));
  m.at([0, 0.0386, -0.27], null, () => m.box(0.016, 0.0008, 0.25, 0.0003));
  // Sling cups, steel rings let into the left flank.
  m.use(F.steelDark);
  m.at([-0.0182, 0.026, -0.37], [0, Math.PI / 2, 0], () => m.pipe(0.0052, 0.0034, 0.003, 16));
  m.at([-0.0193, -0.062, 0.37], [0, Math.PI / 2, 0], () => m.pipe(0.0052, 0.0034, 0.003, 16));
}

/** The butt's underside, a straight line from the grip's heel to the toe. */
const TOE: V2 = [0.402, -0.086];
const HEEL: V2 = [0.398, 0.052];
const under = (z: number) => -0.04 + (z - 0.128) * ((TOE[1] + 0.04) / (TOE[0] - 0.128));

/** The butt and wrist: straight comb, a window through the butt that holds the spare magazine, spacers and a pad. */
function butt(m: Mesher): void {
  m.use(STOCK);
  const outline = poly([
    [REC_REAR - 0.004, STOCK_TOP, 0.008], [0.2, STOCK_TOP, 0.018], [0.255, HEEL[1], 0.022], [HEEL[0], HEEL[1], 0.008],
    [TOE[0], TOE[1], 0.008], [0.128, -0.04, 0.014], [REC_REAR - 0.004, -0.012, 0.008],
  ], 0.008);
  const window = poly([
    [0.266, 0.032, 0.012], [0.372, 0.032, 0.01], [0.372, under(0.372) + 0.017, 0.008], [0.236, under(0.236) + 0.017, 0.012],
  ], 0.008);
  m.side(outline, 0.038, { bevel: 0.0072, smooth: 50, holes: [window] });
  // A grey cheek pad set into the comb, where the face rests.
  m.use(F.polymerGrey);
  m.at([0, HEEL[1] - 0.0012, 0.33], null, () => m.box(0.026, 0.004, 0.11, 0.0015, 0.004));
  // Two length-of-pull spacers and the rubber pad.
  const face = (dz: number): V2[] => poly([[HEEL[0] + dz, HEEL[1] - 0.002], [HEEL[0] + dz + 0.004, HEEL[1] - 0.002], [TOE[0] + dz + 0.004, TOE[1] + 0.002], [TOE[0] + dz, TOE[1] + 0.002]], 0.002);
  m.use(GUNMETAL);
  m.side(face(-0.001), 0.035, { bevel: 0.0012 });
  m.use(F.polymerGrey);
  m.side(face(0.003), 0.035, { bevel: 0.0012 });
  m.use(F.rubber);
  m.side(poly([[HEEL[0] + 0.006, HEEL[1] + 0.001], [HEEL[0] + 0.02, HEEL[1] - 0.003], [TOE[0] + 0.022, TOE[1] + 0.004], [TOE[0] + 0.007, TOE[1] - 0.001]], 0.007), 0.039, { bevel: 0.005, smooth: 50 });
  // The spare magazine, clipped into the window from below, its floor flush with the underside.
  const slope = Math.atan2(TOE[1] + 0.04, TOE[0] - 0.128);
  m.at([0, under(0.3) + 0.002, 0.3], [-slope, 0, 0], () => {
    m.use(F.polymer);
    m.side(poly([[-0.034, 0.042], [0.03, 0.042], [0.03, 0], [-0.034, 0]], 0.005), 0.029, { bevel: 0.002 });
    m.use(GUNMETAL);
    m.at([0, 0.002, -0.002], null, () => m.box(0.033, 0.006, 0.07, 0.0016, 0.003));
    m.use(F.black);
    for (let i = 0; i < 3; i++) m.mirror(() => m.at([0.0147, 0.015 + i * 0.008, -0.002], null, () => m.box(0.0006, 0.0024, 0.05, 0.0002)));
    // Feed lips, and the top round, brass under them.
    m.use(GUNMETAL);
    m.mirror(() => m.at([0.0098, 0.0435, -0.004], null, () => m.box(0.0066, 0.004, 0.05, 0.0012)));
    m.use(F.brass);
    m.at([0, 0.0445, 0.012], null, () => m.lathe([[0, 0.002, 0], [0.0058, 0.002], [0.0058, -0.034], [0.0044, -0.04], [0.0042, -0.044, 0]], 14));
    m.use(F.copper);
    m.at([0, 0.0445, 0.012], null, () => m.lathe([[0.0042, -0.044, 0], [0.0039, -0.05], [0.0022, -0.058], [0, -0.06, 0]], 14));
  });
}

function grip(m: Mesher): void {
  // Raked, with a finger-side curve, its back sweeping up into the butt's underside as one web.
  const front = curve([[0.054, -0.004], [0.059, -0.028], [0.063, -0.05], [0.069, -0.072], [0.076, -0.092], [0.08, -0.104]], 4);
  const back = curve([[0.136, -0.1], [0.131, -0.08], [0.127, -0.063], [0.13, -0.051], [0.143, -0.045], [0.165, -0.046]], 4);
  const soft = (p: V2) => [p[0], p[1], 0] as const;
  m.use(STOCK);
  m.side(poly([
    ...front.map(soft), [0.082, -0.112, 0.008], [0.134, -0.108, 0.008], ...back.map(soft), [0.15, -0.012, 0.008], [0.06, -0.003, 0.008],
  ], 0.006), 0.03, { bevel: 0.0055, smooth: 55 });
  // Stippled panels in the stock's own colour, and a gunmetal cap on the foot.
  const panel = poly([[0.068, -0.034, 0.006], [0.113, -0.036, 0.006], [0.12, -0.092, 0.006], [0.087, -0.097, 0.008]], 0.004);
  m.use(STOCK_GRIP);
  m.mirror(() => m.at([0.0148, 0, 0], null, () => m.side(panel, 0.0016, { bevel: 0.0006 })));
  m.use(GUNMETAL);
  m.side(poly([[0.081, -0.107], [0.134, -0.103], [0.135, -0.112], [0.082, -0.117]], 0.003), 0.031, { bevel: 0.0022 });
  // The guard, a big polymer bow moulded on, with a gloved finger's room.
  const out = poly([[-0.014, -0.006], [-0.017, -0.03, 0.01], [-0.002, -0.046, 0.012], [0.046, -0.046, 0.008], [0.066, -0.03, 0.006], [0.062, -0.006]], 0.002);
  const inn = poly([[-0.009, -0.01], [-0.011, -0.029, 0.007], [0.0, -0.039, 0.008], [0.044, -0.039, 0.006], [0.057, -0.027, 0.004], [0.054, -0.01]], 0.002);
  m.use(STOCK);
  m.side(out, 0.016, { bevel: 0.002, holes: [inn], smooth: 40 });
  // Magazine well lip under the fore-end.
  m.use(GUNMETAL);
  m.at([0, BELLY - 0.0015, -0.07], null, () => m.top(poly([[-0.0195, -0.044], [0.0195, -0.044], [0.0195, 0.044], [-0.0195, 0.044]], 0.004), 0.004, {
    bevel: 0.001, holes: [poly([[-0.0158, -0.0365], [0.0158, -0.0365], [0.0158, 0.0365], [-0.0158, 0.0365]], 0.003)],
  }));
}

/** The receiver section from behind: flat flanks, chamfered shoulders and a flat crown for the rail. */
const REC_W = 0.0155;
const REC_LOW = 0.024;
const REC_HIGH = 0.064;

function receiverSection(): V2[] {
  return poly([[-REC_W, REC_LOW], [REC_W, REC_LOW], [REC_W, 0.056], [0.0105, REC_HIGH, 0.003], [-0.0105, REC_HIGH, 0.003], [-REC_W, 0.056]], 0.002);
}

function receiver(m: Mesher): void {
  m.use(GUNMETAL);
  const full = receiverSection();
  // Front ring, closed round the barrel.
  const ringEnd = -0.044;
  m.at([0, 0, (REC_FRONT + ringEnd) / 2], null, () => m.front(full, ringEnd - REC_FRONT, { bevel: 0.0018, holes: [circle(0, BORE, 0.0124, 24)] }));
  // The port: open on the right from the chamber back to the handle's notch, so the bolt shows and the case leaves by it.
  const portEnd = 0.088;
  const arc: V2[] = [];
  for (let k = 0; k <= 12; k++) {
    const a = 1.12 + (k / 12) * (Math.PI * 2 - 2.24);
    arc.push([Math.cos(a) * 0.0128, BORE + Math.sin(a) * 0.0128]);
  }
  const open = poly([
    [REC_W, 0.0352, 0], [REC_W, REC_LOW], [-REC_W, REC_LOW], [-REC_W, 0.056], [-0.0105, REC_HIGH, 0.003], [0.0105, REC_HIGH, 0.003],
    [REC_W, 0.0585, 0], ...arc.map(p => [p[0], p[1], 0] as const),
  ], 0.0015);
  m.at([0, 0, (ringEnd + portEnd) / 2], null, () => m.front(open, portEnd - ringEnd + 0.002, { bevel: 0.0012, capFront: false, capBack: false }));
  // Rear bridge and tang, with the bolt's way through it.
  m.at([0, 0, (portEnd + REC_REAR) / 2], null, () => m.front(full, REC_REAR - portEnd + 0.002, { bevel: 0.0014, holes: [circle(0, BORE, 0.0124, 24)] }));
  // Port edges: a dark cut so the opening reads from the side.
  m.use(F.black);
  m.at([REC_W - 0.0005, 0.0353, 0.022], null, () => m.box(0.002, 0.0012, 0.13, 0.0003));
  // Integral rail, with a cantilevered bridge carrying it forward over the barrel.
  m.use(GUNMETAL);
  m.side(poly([[REC_FRONT + 0.03, REC_HIGH - 0.006], [REC_FRONT + 0.02, RAIL_BASE], [RAIL_FRONT, RAIL_BASE], [RAIL_FRONT + 0.006, RAIL_BASE - 0.008, 0.004], [REC_FRONT - 0.02, 0.061, 0.01]], 0.002), 0.017, { bevel: 0.0016 });
  m.at([0, (REC_HIGH + RAIL_BASE) / 2, (REC_REAR + RAIL_FRONT) / 2], null, () => m.box(0.019, RAIL_BASE - REC_HIGH + 0.002, REC_REAR - RAIL_FRONT - 0.004, 0.0012));
  m.at([0, RAIL_BASE, 0], null, () => rail(m, REC_REAR - 0.004, RAIL_FRONT, 0.0212, GUNMETAL));
  // Barrel nut where the barrel meets the front ring.
  m.at([0, BORE, REC_FRONT - 0.004], null, () => m.cyl(0.0158, 0.008, 28, 0.0012));
  // The inset line along each flank of the front ring.
  m.use(F.black);
  m.mirror(() => m.at([REC_W + 0.0001, 0.0425, -0.088], null, () => m.box(0.0008, 0.0034, 0.078, 0.0003)));
  m.glow('accent', () => m.mirror(() => m.at([REC_W + 0.0005, 0.0425, -0.088], null, () => m.box(0.0004, 0.0011, 0.074, 0))));
  m.mirror(() => screwX(m, REC_W, 0.054, -0.122, 1, 0.0019, F.steelDark));
  // Roller safety on the tang behind the bolt, knurled, its white index line up.
  m.use(F.steelDark);
  m.at([0, STOCK_TOP + 0.003, REC_REAR + 0.02], [0, Math.PI / 2, 0], () => {
    m.cyl(0.0062, 0.016, 18);
    knurl(m, 0.0066, 0.012, F.steelDark, 14, 0.0005);
  });
  m.use(F.white);
  m.at([0, STOCK_TOP + 0.0095, REC_REAR + 0.02], null, () => m.box(0.008, 0.0008, 0.0012, 0.0002));
  // Bolt stop on the left.
  m.use(F.steelDark);
  m.at([-REC_W - 0.001, 0.05, 0.075], null, () => m.box(0.003, 0.007, 0.014, 0.0008));
}

/** Six flutes round the barrel, rounded scallops. */
function fluted(r: number, depth: number, n = 48): V2[] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a * 6 + Math.PI / 6);
    const cut = Math.max(0, (c - 0.15) / 0.85);
    const rr = r - depth * Math.sqrt(cut);
    out.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return out;
}

/**
 * Huge statement anti-materiel muzzle brake for the .50 Cal conversion: more than 2.2x wider than the 36 mm heavy bull barrel
 * (`82 x 48 x 108 mm`), with sculpted octagonal-winged baffles, two wide-open twin blast chambers that show clear daylight
 * through the flanks, heavy stepped top/bottom bridges, and a deep darkened .50 bore. Placed inside a nested head part so
 * `awlCan` swaps cleanly onto the jam-nut shoulder without clipping the brake wings.
 */
function heavyBrake50(m: Mesher, headPart: string, rearZ: number, frontZ: number): void {
  const hw = BRAKE50_W / 2;
  const hh = BRAKE50_H / 2;
  const bore = [circle(0, 0, 0.0082, 14)];

  // Heavy chamfered octagonal jam nut + under-clamp lug that stays on the barrel shoulder even when the can replaces the brake.
  m.use(STEEL50);
  m.at([0, 0, rearZ + 0.008], null, () => m.front(ngon(0, 0, 0.0226, 8, Math.PI / 8), 0.016, { bevel: 0.0015, holes: bore }));
  m.use(F.steelDark);
  m.at([0, -0.022, rearZ + 0.008], null, () => m.box(0.018, 0.007, 0.013, 0.0012));
  m.mirror(() => hexX(m, 0.0092, -0.022, rearZ + 0.008, 1, 0.0024, F.steel));

  m.part(headPart, [0, 0, 0], () => {
    const len = rearZ - frontZ;
    // Aggressive flared octagonal-wing baffle section: wide blast ears, chamfered corners, never a plain box.
    const wing = poly([
      [-hw * 0.72, -hh, 0.003], [hw * 0.72, -hh, 0.003],
      [hw, -hh * 0.56, 0.003], [hw, hh * 0.56, 0.003],
      [hw * 0.72, hh, 0.003], [-hw * 0.72, hh, 0.003],
      [-hw, hh * 0.56, 0.003], [-hw, -hh * 0.56, 0.003],
    ], 0.0025, 2);
    // Rear collar block (18 mm), central blast baffle (13 mm), and thick front crown baffle (15 mm), leaving two huge 31 mm open ports!
    const zRear = rearZ - 0.009;
    const zMid = rearZ - len * 0.51;
    const zFront = frontZ + 0.0075;

    m.use(GUNMETAL);
    m.at([0, 0, zRear], null, () => m.front(wing, 0.018, { bevel: 0.0016, holes: bore }));
    m.at([0, 0, zMid], null, () => m.front(wing, 0.013, { bevel: 0.0016, holes: bore }));
    m.at([0, 0, zFront], null, () => m.front(wing, 0.015, { bevel: 0.0016, holes: bore }));

    // Swept angled blast-deflector inner chevrons on the rear face of the mid and front baffles (visible right inside the open ports).
    m.use(STEEL50);
    for (const bz of [zMid + 0.006, zFront + 0.007]) {
      m.mirror(() => {
        m.at([hw * 0.52, 0, bz + 0.003], [0, -0.32, 0], () => m.box(hw * 0.72, hh * 1.48, 0.004, 0.0008));
      });
    }

    // Heavy stepped top and bottom structural bridge plates spanning the two huge open chambers (narrower than the 82 mm baffle wings).
    const midZ = (rearZ + frontZ) / 2;
    const bridgeProfile = poly([
      [rearZ - 0.002, -0.0035, 0.0015], [frontZ + 0.002, -0.0035, 0.0015],
      [frontZ + 0.004, 0.0035, 0.0015], [rearZ - 0.004, 0.0035, 0.0015],
    ], 0.0015);
    m.use(GUNMETAL);
    for (const y of [hh - 0.0032, -hh + 0.0032]) {
      m.at([0, y, 0], null, () => m.side(bridgeProfile, BRAKE50_W * 0.68, { bevel: 0.0012 }));
    }
    // Narrow machined central steel ribs along the outer edges of the top/bottom plates + top gas-bleed vent slots.
    m.use(STEEL50);
    for (const y of [hh + 0.0002, -hh - 0.0002]) {
      m.mirror(() => m.at([BRAKE50_W * 0.25, y, midZ], null, () => m.box(0.006, 0.0026, len - 0.006, 0.0006)));
    }
    m.use(F.black);
    for (const vz of [rearZ - len * 0.28, rearZ - len * 0.74]) {
      m.at([0, hh + 0.0003, vz], null, () => m.box(0.02, 0.0016, 0.011, 0.0004));
    }

    // Thickened front crown ring and deep darkened .50 BMG bore tunnel.
    m.use(STEEL50);
    m.at([0, 0, frontZ + 0.001], null, () => m.pipe(0.0135, 0.0082, 0.004, 16));
    m.use(F.black);
    m.lathe([[0.0082, frontZ + 0.0002, 0], [0.0076, frontZ + 0.036, 0], [0, frontZ + 0.038, 0]], 12);
  });
}

function barrel(m: Mesher): void {
  const flutesFrom = -0.25;
  const flutesTo = -0.545;
  m.at([0, BORE, 0], null, () => {
    m.use(BARREL);
    m.lathe([[0.0128, REC_FRONT - 0.004, 0], [0.0128, -0.19], [0.0099, -0.23], [0.0099, flutesFrom, 0]], 28);
    m.at([0, 0, (flutesFrom + flutesTo) / 2], null, () => m.front(fluted(0.0099, 0.0021), flutesFrom - flutesTo, { bevel: 0.0005, smooth: 60 }));
    m.lathe([[0.0099, flutesTo, 0], [0.0099, MUZZLE + 0.04], [0.009, MUZZLE + 0.036, 0]], 28);
  });
}

/** Shared deeply-fluted heavy .50 bull barrel span (`r = 18.2 mm`, `4.4 mm` concave flutes) with crisp specular lands and dark valleys. */
function fluted50Span(m: Mesher, zBack: number, zFront: number): void {
  const len = zBack - zFront;
  const mid = (zBack + zFront) / 2;
  m.use(BARREL50);
  m.at([0, 0, mid], null, () =>
    m.front(fluted(BARREL50_R, BARREL50_FLUTE, 36), len, { bevel: 0.0008, smooth: 35 }));
  // Recessed dark shadow strips inside the 6 deep flute troughs (recessed 3.5 mm below the 18.2 mm lands, clear of the chord).
  const valleyR = BARREL50_R - BARREL50_FLUTE + 0.0005;
  m.use(F.black);
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3 - Math.PI / 36;
    m.at([Math.cos(ang) * valleyR, Math.sin(ang) * valleyR, mid], [0, 0, ang], () =>
      m.box(0.0008, 0.0042, len - 0.006, 0));
  }
}

/** Standard crown (child of root so `awlBarrel` hides it); holds both scout cap (`crownStd`) and standard .50 barrel tip (`cal50BrakeStd`). */
function crownPart(m: Mesher): void {
  m.part('crown', [0, BORE, 0], () => {
    m.part('crownStd', [0, 0, 0], () => {
      m.use(GUNMETAL);
      m.lathe([[0.009, MUZZLE + 0.037, 0], [0.0108, MUZZLE + 0.035], [0.0108, MUZZLE + 0.003], [0.0097, MUZZLE], [0.0052, MUZZLE, 0]], 28, { chamfer: 0.0008 });
      m.use(F.black);
      m.mirror(() => {
        for (const z of [MUZZLE + 0.011, MUZZLE + 0.022]) m.at([0.0101, 0, z], null, () => m.box(0.0018, 0.005, 0.0062, 0.0006));
      });
      m.lathe([[0.0052, MUZZLE + 0.0002, 0], [0.0046, MUZZLE + 0.03, 0], [0, MUZZLE + 0.031, 0]], 14);
    });
    // .50 Cal standard heavy barrel continuation + huge statement brake: child of crown so awlBarrel hides it automatically.
    m.part('cal50BrakeStd', [0, 0, 0], () => {
      const brakeRear = MUZZLE_50 + BRAKE50_LEN;
      const fluteEnd = brakeRear + 0.024;
      fluted50Span(m, BARREL50_SPLIT, fluteEnd);
      m.use(BARREL50);
      m.lathe([[BARREL50_R, fluteEnd, 0], [BARREL50_R, brakeRear + 0.014], [0.0168, brakeRear + 0.008, 0]], 20);
      heavyBrake50(m, 'cal50BrakeStdHead', brakeRear, MUZZLE_50);
    });
  });
}

/**
 * The shop's extended barrel (`awlBarrel`): the barrel runs on 12 cm past the cap it replaces, to a gunmetal jam nut and a
 * two-port brake, its ports open both sides, a dark inset under them and the receiver's amber line along each flank.
 */
function longBarrel(m: Mesher): void {
  m.part('longBarrel', [0, BORE, 0], () => {
    m.part('longBarrelStd', [0, 0, 0], () => {
      m.use(BARREL);
      m.lathe([[0.0099, MUZZLE + 0.041, 0], [0.0099, LONG + 0.068], [0.0094, LONG + 0.064, 0]], 20);
      m.use(GUNMETAL);
      m.lathe([[0.0094, LONG + 0.068, 0], [0.0116, LONG + 0.066], [0.0121, LONG + 0.062], [0.0121, LONG + 0.055], [0.0112, LONG + 0.052, 0]], 18);
      // The brake: a rear block, a baffle and the face, each with the bore through it; straps top and bottom between them.
      const block = poly([[-0.0112, -0.0102], [0.0112, -0.0102], [0.0112, 0.0102], [-0.0112, 0.0102]], 0.003, 1);
      const bore = [circle(0, 0, 0.0052, 12)];
      for (const [z, len] of [[LONG + 0.041, 0.022], [LONG + 0.0195, 0.007], [LONG + 0.0035, 0.007]] as const) {
        m.at([0, 0, z], null, () => m.front(block, len, { bevel: 0.0009, holes: bore }));
      }
      for (const y of [0.0092, -0.0092]) m.at([0, y, LONG + 0.022], null, () => m.box(0.0154, 0.002, 0.036, 0));
      m.use(F.black);
      m.mirror(() => m.at([0.0113, -0.0062, LONG + 0.043], null, () => m.box(0.0006, 0.0016, 0.015, 0.0002)));
      m.glow('accent', () => m.mirror(() => m.at([0.0115, -0.0062, LONG + 0.043], null, () => m.box(0.0003, 0.0006, 0.013, 0))));
      // The bore, dark down its first few centimetres.
      m.lathe([[0.0052, LONG + 0.0002, 0], [0.0047, LONG + 0.03, 0], [0, LONG + 0.031, 0]], 12);
    });
    // .50 Cal extended deeply fluted bull barrel + statement brake: child of longBarrel so it shows only when BOTH awl50 and awlBarrel are fitted.
    m.part('cal50Long', [0, 0, 0], () => {
      const brakeRear = LONG_50 + BRAKE50_LEN;
      const fluteEnd = brakeRear + 0.026;
      fluted50Span(m, BARREL50_SPLIT, fluteEnd);
      m.use(BARREL50);
      m.lathe([[BARREL50_R, fluteEnd, 0], [BARREL50_R, brakeRear + 0.014], [0.0168, brakeRear + 0.008, 0]], 20);
      // Mid-span fluted harmonic/cooling barrel collar.
      m.use(STEEL50);
      m.at([0, 0, -0.755], null, () => m.front(ngon(0, 0, BARREL50_R + 0.0032, 8, Math.PI / 8), 0.02, { bevel: 0.0014 }));
      heavyBrake50(m, 'cal50BrakeLongHead', brakeRear, LONG_50);
    });
  });
}

/** Heavy slab-sided .50 Cal billet receiver (`48 x 61.5 x 287 mm`), open right ejection port, and extended monolithic top rail. */
function cal50Receiver(m: Mesher): void {
  const full = poly([
    [-REC50_W, REC50_LOW + 0.004, 0.003], [-REC50_W + 0.004, REC50_LOW, 0.003],
    [REC50_W - 0.004, REC50_LOW, 0.003], [REC50_W, REC50_LOW + 0.004, 0.003],
    [REC50_W, 0.061, 0.003], [0.0135, REC50_HIGH, 0.003],
    [-0.0135, REC50_HIGH, 0.003], [-REC50_W, 0.061, 0.003],
  ], 0.0025, 2);

  const ringEnd = -0.052;
  const portEnd = 0.088;
  const boreHole = [circle(0, BORE, 0.0132, 20)];

  m.use(GUNMETAL);
  // Massive solid front action ring / recoil lug block.
  m.at([0, 0, (REC50_FRONT + ringEnd) / 2], null, () =>
    m.front(full, ringEnd - REC50_FRONT, { bevel: 0.002, holes: boreHole }));

  // Open right-side ejection port section: thick slab left wall + heavy top/bottom bridge rails, wide open C-port on the right.
  const arc: V2[] = [];
  for (let k = 0; k <= 12; k++) {
    const a = 1.05 + (k / 12) * (Math.PI * 2 - 2.1);
    arc.push([Math.cos(a) * 0.0134, BORE + Math.sin(a) * 0.0134]);
  }
  const open = poly([
    [REC50_W, 0.032, 0], [REC50_W, REC50_LOW + 0.004, 0.003], [REC50_W - 0.004, REC50_LOW, 0.003],
    [-REC50_W + 0.004, REC50_LOW, 0.003], [-REC50_W, REC50_LOW + 0.004, 0.003],
    [-REC50_W, 0.061, 0.003], [-0.0135, REC50_HIGH, 0.003], [0.0135, REC50_HIGH, 0.003],
    [REC50_W, 0.061, 0.003], [REC50_W, 0.0605, 0],
    ...arc.map(p => [p[0], p[1], 0] as const),
  ], 0.002, 2);
  m.at([0, 0, (ringEnd + portEnd) / 2], null, () =>
    m.front(open, portEnd - ringEnd + 0.002, { bevel: 0.0014, capFront: false, capBack: false }));

  // Rear billet bridge with bolt raceway.
  m.at([0, 0, (portEnd + REC50_REAR) / 2], null, () =>
    m.front(full, REC50_REAR - portEnd + 0.002, { bevel: 0.0018, holes: boreHole }));

  // Crisp machined side relief cheeks, recoil-lug hex bolts, and thin inset amber accent bar on the front ring.
  m.use(STEEL50);
  const cheekF = poly([[-0.168, 0.028], [-0.058, 0.028], [-0.058, 0.056], [-0.162, 0.056]], 0.003);
  m.mirror(() => m.at([REC50_W + 0.0008, 0, 0], null, () => m.side(cheekF, 0.0026, { bevel: 0.001 })));
  // Left-side full-length machined slab plate running back over the action.
  const leftSlab = poly([[-0.054, 0.024], [0.104, 0.024], [0.104, 0.056], [-0.054, 0.056]], 0.003);
  m.at([-REC50_W - 0.0008, 0, 0], null, () => m.side(leftSlab, 0.0026, { bevel: 0.001 }));
  // Steel cross-bolts and left-side bolt release paddle.
  m.mirror(() => {
    hexX(m, REC50_W + 0.002, 0.051, -0.152, 1, 0.003, F.steelDark);
    hexX(m, REC50_W + 0.002, 0.033, -0.072, 1, 0.003, F.steelDark);
  });
  m.use(F.steelDark);
  m.at([-REC50_W - 0.003, 0.048, 0.078], null, () => m.box(0.005, 0.011, 0.022, 0.0012));

  // Port lower lip & dark inset line + thin amber glow line along the heavy front ring flanks.
  m.use(F.black);
  m.at([REC50_W - 0.001, 0.0322, 0.018], null, () => m.box(0.003, 0.0016, 0.142, 0.0003));
  m.mirror(() => m.at([REC50_W + 0.0021, 0.043, -0.114], null, () => m.box(0.0008, 0.0038, 0.082, 0.0003)));
  m.glow('accent', () => m.mirror(() => m.at([REC50_W + 0.0025, 0.043, -0.114], null, () => m.box(0.0003, 0.0011, 0.076, 0))));

  // Long monolithic top rail (448 mm) extending forward over the heavy barrel on a truss-cutout cantilevered bridge.
  m.use(GUNMETAL);
  const bridge = poly([
    [REC50_FRONT + 0.035, 0.062, 0.003], [REC50_FRONT + 0.02, RAIL_BASE + 0.0005, 0.002],
    [RAIL50_FRONT, RAIL_BASE + 0.0005, 0.002], [RAIL50_FRONT + 0.01, 0.0615, 0.004],
    [REC50_FRONT - 0.012, 0.056, 0.006],
  ], 0.0025);
  m.side(bridge, 0.025, { bevel: 0.0016, holes: slotRow(-0.305, 0.0665, -0.21, 0.0665, 3, 0.024, 0.0055, 0) });
  m.at([0, (REC50_HIGH + RAIL_BASE) / 2, (REC50_REAR + RAIL50_FRONT) / 2], null, () =>
    m.box(0.025, RAIL_BASE - REC50_HIGH + 0.0035, REC50_REAR - RAIL50_FRONT - 0.004, 0.0012));
  m.at([0, RAIL_BASE, 0], null, () => rail(m, REC50_REAR - 0.004, RAIL50_FRONT, 0.022, GUNMETAL));

  // Heavy stepped barrel-tenon recoil block at the front of the receiver.
  m.use(STEEL50);
  m.at([0, BORE, REC50_FRONT - 0.014], null, () => m.front(ngon(0, 0, 0.026, 8, Math.PI / 8), 0.028, { bevel: 0.0018 }));
  // Ambidextrous 3-position tang safety wing behind the receiver bridge.
  m.use(F.steelDark);
  m.at([0, 0.026, REC50_REAR + 0.016], [0, Math.PI / 2, 0], () => m.cyl(0.0075, 0.026, 14, 0.001));
}

/** Armored two-tone .50 Cal chassis fore-end (54 mm wide, 71 mm tall), heavy magwell, tactical pistol grip and guard. */
function cal50Chassis(m: Mesher): void {
  // Inner cold dark gunmetal chassis spine running full length from rear of action to fore-end tip.
  m.use(GUNMETAL);
  const spine = poly([
    [FORE50_TIP + 0.004, BELLY50 + 0.008, 0.004], [FORE50_TIP + 0.014, 0.044, 0.005],
    [REC50_FRONT, 0.045, 0.005], [REC50_REAR + 0.006, 0.024, 0.005],
    [REC50_REAR + 0.006, -0.014, 0.005], [0.008, BELLY50, 0.006],
    [-0.145, BELLY50, 0.006], [FORE50_TIP + 0.014, BELLY50 + 0.002, 0.005],
  ], 0.004);
  m.side(spine, FORE50_W * 1.56, { bevel: 0.0032 });

  // Bold contrasting sage-olive side chassis armor cladding (AW50-inspired two-tone slab silhouette, bevelled with cooling/M-LOK slots).
  m.use(CHASSIS50);
  const sideArmor = poly([
    [FORE50_TIP, -0.006, 0.005], [FORE50_TIP + 0.016, 0.042, 0.006],
    [REC50_FRONT - 0.004, 0.043, 0.006], [REC50_FRONT + 0.012, 0.027, 0.006],
    [REC50_REAR + 0.008, 0.027, 0.006], [REC50_REAR + 0.008, -0.014, 0.006],
    [0.01, BELLY50, 0.006], [-0.142, BELLY50, 0.006],
    [-0.156, BELLY50 + 0.004, 0.006], [FORE50_TIP + 0.016, BELLY50 + 0.004, 0.006],
  ], 0.005);
  const foreSlots = slotRow(-0.405, 0.019, -0.225, 0.019, 4, 0.032, 0.0085, 0);
  m.mirror(() => {
    m.at([FORE50_W - 0.0048, 0, 0], null, () => m.side(sideArmor, 0.0096, { bevel: 0.0032, holes: foreSlots }));
  });

  // Lower flat-bottomed fore-end skid rail + side accessory rail pads for awlLight & awlLam.
  m.use(STEEL50);
  m.at([0, BELLY50 - 0.001, -0.305], null, () => m.box(0.036, 0.005, 0.27, 0.0014));
  m.mirror(() => {
    m.at([FORE50_W + 0.0024, 0.016, -0.406], null, () => m.box(0.0048, 0.015, 0.068, 0.001));
    // Recessed stainless chassis fasteners along the bolted side skins.
    for (const z of [-0.425, -0.315, -0.185, -0.045, 0.075]) {
      hexX(m, FORE50_W + 0.0002, 0.002, z, 1, 0.0026, F.steelDark);
    }
  });
  // Dark barrel channel floor under the free-floated fluted bull barrel.
  m.use(F.black);
  m.at([0, 0.042, -0.315], null, () => m.box(0.028, 0.002, 0.275, 0.0004));

  // Heavy flared billet magwell collar wrapping the fat .50 BMG box magazine + ambidextrous paddle release.
  m.use(GUNMETAL);
  m.at([0, BELLY50 - 0.005, -0.072], null, () => m.top(
    poly([[-0.029, -0.062], [0.029, -0.062], [0.029, 0.06], [-0.029, 0.06]], 0.005),
    0.012,
    { bevel: 0.0022, holes: [poly([[-0.023, -0.054], [0.023, -0.054], [0.023, 0.052], [-0.023, 0.052]], 0.003)] },
  ));
  m.use(F.steelDark);
  m.at([0, BELLY50 - 0.012, -0.008], [0.22, 0, 0], () => m.box(0.018, 0.016, 0.009, 0.0015));

  // Thick tactical squared pistol grip (34 mm wide — matches gloved curl cleanly without clipping, bevelled, stippled panels, heavy steel heel cap).
  const gFront = curve([[0.054, -0.01], [0.058, -0.036], [0.063, -0.062], [0.07, -0.088], [0.077, -0.112]], 4);
  const gBack = curve([[0.142, -0.108], [0.136, -0.084], [0.132, -0.064], [0.136, -0.048], [0.152, -0.036]], 4);
  const soft = (p: V2) => [p[0], p[1], 0] as const;
  m.use(CHASSIS50);
  m.side(poly([
    ...gFront.map(soft), [0.079, -0.12, 0.007], [0.14, -0.116, 0.007], ...gBack.map(soft), [0.152, -0.012, 0.007], [0.058, -0.008, 0.007],
  ], 0.006), 0.034, { bevel: 0.005, smooth: 45 });
  const gPanel = poly([[0.068, -0.038, 0.005], [0.118, -0.04, 0.005], [0.125, -0.098, 0.005], [0.086, -0.104, 0.006]], 0.004);
  m.use(CHASSIS50_GRIP);
  m.mirror(() => m.at([0.0168, 0, 0], null, () => m.side(gPanel, 0.0018, { bevel: 0.0006 })));
  m.use(GUNMETAL);
  m.side(poly([[0.078, -0.115], [0.141, -0.111], [0.142, -0.122], [0.079, -0.126]], 0.003), 0.036, { bevel: 0.0022 });

  // Oversized squared-chamfered billet aluminum winter trigger guard.
  const gOut = poly([
    [-0.014, -0.014, 0.003], [-0.018, -0.044, 0.008], [-0.002, -0.054, 0.008],
    [0.05, -0.054, 0.007], [0.068, -0.038, 0.006], [0.064, -0.014, 0.003],
  ], 0.003);
  const gIn = poly([
    [-0.006, -0.018, 0.003], [-0.009, -0.039, 0.006], [0.002, -0.045, 0.006],
    [0.045, -0.045, 0.005], [0.057, -0.033, 0.004], [0.054, -0.018, 0.003],
  ], 0.003);
  m.use(GUNMETAL);
  m.side(gOut, 0.022, { bevel: 0.0022, holes: [gIn] });
}

/**
 * Thick, squared, adjustable anti-materiel skeleton stock (`48 mm` wide, `z = 0.105 .. 0.464`): heavy folding hinge knuckle
 * behind the receiver, straight upper backbone, squared skeleton frame with large bevelled cutout + rear monopod post,
 * elevated adjustable cheek riser on twin steel rods (starting at `z = 0.252` so the full 95 mm bolt pull clears it cleanly!),
 * knurled locking thumbwheels, and thick vented rubber recoil pad.
 */
function cal50Stock(m: Mesher): void {
  // Heavy billet folding-stock hinge knuckle directly behind the receiver (visible in first-person).
  m.use(GUNMETAL);
  m.at([0, -0.001, 0.132], null, () => m.box(0.048, 0.054, 0.046, 0.003));
  m.use(STEEL50);
  // Left vertical hinge barrel + right locking latch.
  m.at([-0.025, -0.001, 0.14], [Math.PI / 2, 0, 0], () => m.cyl(0.0085, 0.052, 16, 0.0014));
  m.at([0.025, 0.002, 0.136], null, () => m.box(0.006, 0.024, 0.024, 0.0016));

  // Main squared skeletal stock frame (`CAL50_CHASSIS` thick side walls with big squared cutout window).
  // Neck stays at y <= 0.026 until z = 0.246 so the retracted .50 bolt shroud (reaching z = 0.238 at y >= 0.029) clears cleanly!
  m.use(CHASSIS50);
  const stockOutline = poly([
    [0.146, 0.026, 0.006], [0.244, 0.026, 0.008], [0.254, 0.046, 0.008], [0.422, 0.046, 0.007],
    [0.422, -0.112, 0.007], [0.282, -0.112, 0.008], [0.138, -0.056, 0.01], [0.146, -0.022, 0.006],
  ], 0.006);
  const stockWindow = poly([
    [0.242, 0.012, 0.008], [0.386, 0.012, 0.008], [0.386, -0.082, 0.008], [0.292, -0.082, 0.008], [0.214, -0.048, 0.008],
  ], 0.007);
  m.side(stockOutline, 0.044, { bevel: 0.005, holes: [stockWindow] });

  // Inner gunmetal structural top/bottom skeleton rails framing the cutout.
  m.use(GUNMETAL);
  m.at([0, 0.032, 0.335], null, () => m.box(0.047, 0.014, 0.165, 0.002));
  m.at([0, -0.098, 0.352], null, () => m.box(0.046, 0.016, 0.132, 0.002));
  // Rear vertical steel monopod screw post + knurled adjuster foot tucked inside the rear skeleton toe.
  m.use(STEEL50);
  m.at([0, -0.118, 0.365], [Math.PI / 2, 0, 0], () => m.cyl(0.0095, 0.024, 14, 0.0014));
  m.at([0, -0.128, 0.365], [Math.PI / 2, 0, 0], () => knurl(m, 0.0112, 0.012, F.steelDark, 14, 0.0007));

  // Elevated adjustable cheek riser (`z = 0.252 .. 0.398`, `y = 0.054 .. 0.072`) on twin vertical steel posts + knurled right-side thumbwheels.
  m.use(F.steel);
  for (const pz of [0.285, 0.365]) {
    m.at([0, 0.051, pz], [Math.PI / 2, 0, 0], () => m.cyl(0.0052, 0.022, 12, 0.0006));
  }
  m.use(CHASSIS50);
  const riser = poly([
    [0.252, 0.054, 0.005], [0.398, 0.054, 0.005], [0.398, 0.071, 0.005], [0.258, 0.071, 0.005],
  ], 0.004);
  m.side(riser, 0.048, { bevel: 0.0038 });
  m.use(F.rubber);
  m.at([0, 0.0712, 0.326], null, () => m.box(0.036, 0.0045, 0.132, 0.0018));
  // Twin prominent knurled steel cheek-riser lock thumbwheels on the right flank (and hex caps on the left).
  for (const pz of [0.285, 0.365]) {
    m.at([0.027, 0.032, pz], [0, Math.PI / 2, 0], () => knurl(m, 0.01, 0.0075, F.steel, 14, 0.0008));
    hexX(m, -0.0235, 0.032, pz, -1, 0.0038, F.steel);
  }

  // Adjustable length-of-pull spacer block + twin steel guide rods + thick vented heavy rubber recoil pad.
  m.use(GUNMETAL);
  m.at([0, -0.032, 0.429], null, () => m.box(0.045, 0.158, 0.015, 0.0022));
  m.use(F.steel);
  for (const ry of [0.02, -0.084]) {
    m.at([0, ry, 0.422], null, () => m.cyl(0.005, 0.022, 10, 0.0006));
  }
  m.use(F.rubber);
  const pad = poly([
    [0.436, 0.048, 0.006], [0.464, 0.044, 0.007], [0.466, -0.108, 0.007], [0.436, -0.114, 0.006],
  ], 0.005);
  const padVents = slotRow(0.451, 0.02, 0.451, -0.082, 3, 0.013, 0.0065, 0);
  m.side(pad, 0.048, { bevel: 0.0045, holes: padVents });
}

/**
 * Big heavy folding bipod mounted under the .50 Cal fore-end nose, legs folded forward along the underside of the heavy barrel:
 * billet swivel yoke, twin notched clevis hinges, long telescoping outer/inner steel legs (`245 mm`) with tension coils and
 * knurled lock collars, and chunky curved sled/claw feet.
 */
function cal50Bipod(m: Mesher): void {
  const mountZ = FORE50_TIP + 0.02;
  const mountY = BELLY50 - 0.008;

  // Heavy billet spigot block & under-rail swivel yoke.
  m.use(GUNMETAL);
  m.at([0, mountY, mountZ], null, () => m.box(0.046, 0.02, 0.046, 0.0026));
  m.use(STEEL50);
  m.at([0, mountY - 0.011, mountZ - 0.004], [0, Math.PI / 2, 0], () => m.cyl(0.009, 0.056, 14, 0.0014));
  // Front swivel lock lever under the yoke.
  m.use(F.steelDark);
  m.at([0, mountY - 0.014, mountZ + 0.024], null, () => m.box(0.014, 0.012, 0.014, 0.0018));

  // Two long telescoping steel legs folded forward under the heavy bull barrel (cleanly clear of barrel, brake, can & left hand).
  m.mirror(() => {
    // Clevis pivot ear & notched detent wheel.
    m.use(STEEL50);
    m.at([0.027, mountY - 0.011, mountZ - 0.004], [0, Math.PI / 2, 0], () => m.cyl(0.011, 0.012, 14, 0.0015));
    hexX(m, 0.0335, mountY - 0.011, mountZ - 0.004, 1, 0.0038, F.steel);

    // Leg assembly angled slightly upward (+0.085 rad) and slightly outward (-0.035 rad) so it hugs under the barrel with bold presence.
    m.at([0.027, mountY - 0.011, mountZ - 0.004], [0.085, -0.035, 0], () => {
      // Heavy outer steel leg tube (148 mm long, 17.2 mm diameter).
      m.use(GUNMETAL);
      m.at([0, 0, -0.074], null, () => m.cyl(0.0086, 0.148, 16, 0.001));
      // External leg return tension coil spring alongside the upper leg.
      m.at([0.0055, 0.0075, -0.054], [0.08, 0, 0], () => coil(m, 0.0044, 0.0011, 0.072, 7, F.steelDark));
      // Chunky knurled telescoping lock collar mid-leg.
      m.at([0, 0, -0.152], null, () => knurl(m, 0.0108, 0.018, STEEL50, 14, 0.0009));
      // Bright brushed inner telescoping steel leg shaft (95 mm) with index rings.
      m.use(F.steel);
      m.at([0, 0, -0.202], null, () => m.cyl(0.0064, 0.095, 14, 0.0008));
      m.use(F.black);
      for (const nz of [-0.178, -0.198, -0.218]) {
        m.at([0, 0, nz], null, () => m.cyl(0.0066, 0.0022, 12, 0));
      }
      // Heavy sculpted anti-materiel sled/claw foot at the leg tip (z = -0.254).
      m.use(STEEL50);
      const foot = poly([
        [-0.244, 0.01, 0.003], [-0.266, 0.007, 0.003], [-0.275, -0.017, 0.004],
        [-0.252, -0.02, 0.004], [-0.24, -0.009, 0.003],
      ], 0.0025);
      m.side(foot, 0.025, { bevel: 0.002 });
      // Aggressive ribbed rubber/steel traction sole on the foot bottom.
      m.use(F.rubber);
      m.at([0, -0.0195, -0.262], [-0.12, 0, 0], () => m.box(0.026, 0.006, 0.025, 0.0012));
    });
  });
}

/**
 * The shop's .50 Cal anti-materiel conversion (`awl50`): hides the slim scout chassis/stock/bipod/barrel and builds a full
 * heavy anti-materiel rifle around the shared bore, rail, bolt, trigger, and mag pivots. Paired with nested parts on `crown`
 * (`cal50BrakeStd`), `longBarrel` (`cal50Long`), `bolt` (`cal50Bolt`), `mag` (`cal50Mag`), and `can` (`cal50CanCollar`).
 */
function cal50Kit(m: Mesher): void {
  m.part('cal50Kit', [0, 0, 0], () => {
    cal50Receiver(m);
    cal50Chassis(m);
    cal50Stock(m);
    cal50Bipod(m);
    // Heavy breech contour + deeply fluted 36.4 mm bull barrel running out to BARREL50_SPLIT (-0.605).
    m.at([0, BORE, 0], null, () => {
      m.use(BARREL50);
      m.lathe([
        [0.023, REC50_FRONT - 0.025, 0], [0.022, -0.228], [0.0192, -0.262], [BARREL50_R, -0.275, 0],
      ], 22, { chamfer: 0.001 });
      // Deeply sculpted 6-flute heavy bull barrel (4.4 mm deep flutes + crisp dark shadow troughs).
      fluted50Span(m, -0.275, BARREL50_SPLIT);
    });
  });
}

/**
 * The shop's greased bolt (`awlBolt`): a wet amber film down the three flutes the port shows and over the front lugs. Its own
 * part on the bolt's pivot, moved with the bolt (`clip`).
 */
function grease(m: Mesher): void {
  m.part('grease', [0, BORE, 0.045], () => {
    m.use(GREASE_FILM);
    // Flute middles sit at -5 degrees and every 60 from there; these three face the port.
    for (const deg of [-5, 55, -65]) {
      const a = (deg * Math.PI) / 180;
      m.at([Math.cos(a) * 0.0101, Math.sin(a) * 0.0101, -0.03], [0, 0, a], () => m.box(0.0007, 0.0026, 0.105, 0));
    }
    m.at([0, 0, -0.0915], null, () => m.lathe([[0.0109, 0.0006, 0], [0.0109, -0.0006, 0]], 16));
  });
}

/** The bolt: a bright fluted body, a dark shroud with a red cocking pin, a swept handle and a ball knob. Pivot on the bore. */
function bolt(m: Mesher): void {
  m.part('bolt', [0, BORE, 0.045], () => {
    m.use(STAINLESS);
    m.at([0, 0, -0.016], null, () => m.front(fluted(0.0112, 0.0014, 36), 0.148, { bevel: 0.0008, smooth: 60 }));
    // Bolt face and extractor, two front lugs.
    m.use(F.steelDark);
    m.at([0, 0, -0.0905], null, () => m.cyl(0.0108, 0.002, 20, 0.0004));
    m.mirror(() => m.at([0.0088, 0.0058, -0.084], [0, 0, -0.58], () => m.box(0.004, 0.0045, 0.01, 0.0008)));
    // Slim scout shroud, stem and ball knob (hidden when awl50 swaps in the massive anti-materiel bolt trim).
    m.part('boltStdTrim', [0, 0, 0], () => {
      m.use(GUNMETAL);
      m.lathe([[0, 0.087, 0], [0.0066, 0.087], [0.0084, 0.085], [0.0084, 0.079], [0.0112, 0.077], [0.0118, 0.071], [0.0118, 0.058], [0.0108, 0.056, 0]], 24, { chamfer: 0.0008 });
      m.use(F.red);
      m.at([0, 0.0035, 0.0885], null, () => m.cyl(0.0018, 0.004, 10, 0.0004));
      m.use(STAINLESS);
      m.at([0.009, 0, 0.035], [0, Math.PI / 2, 0], () => m.cyl(0.0058, 0.008, 16, 0.0008));
      m.tube([[0.008, 0, 0.035], [0.022, -0.006, 0.037], [0.034, -0.016, 0.043], [0.041, -0.024, 0.048]], t => 0.0042 - t * 0.0012, { seg: 12, samples: 14, caps: true });
      m.at([0.041, -0.024, 0.048], null, () => m.cyl(0.0042, 0.0042, 16, 0.0008));
      m.use(F.polymer);
      const ball: [number, number, number?][] = [];
      for (let k = 0; k <= 10; k++) {
        const a = (k / 10) * Math.PI;
        ball.push([Math.sin(a) * 0.0088, Math.cos(a) * 0.0094, 0]);
      }
      m.at([0.046, -0.029, 0.051], [0.55, 0.85, 0], () => m.lathe(ball, 22));
    });
    // .50 Cal massive stepped bolt shroud, heavy forged swept handle clearing the 48 mm receiver, and oversized knurled knob.
    m.part('cal50Bolt', [0, 0, 0], () => {
      m.use(GUNMETAL);
      m.lathe([
        [0, 0.098, 0], [0.0125, 0.098], [0.0178, 0.091], [0.0178, 0.068], [0.0156, 0.064, 0],
      ], 20, { chamfer: 0.001 });
      m.use(STEEL50);
      m.at([0, 0, 0.079], null, () => m.front(ngon(0, 0, 0.0184, 8, Math.PI / 8), 0.014, { bevel: 0.0012 }));
      m.use(F.red);
      m.at([0, 0.0055, 0.0995], null, () => m.cyl(0.0034, 0.006, 10, 0.0005));
      // Heavy forged root collar and thick swept bolt handle arm clearing REC50_W (0.024).
      m.use(STEEL50);
      m.at([0.018, 0, 0.04], null, () => m.box(0.016, 0.015, 0.018, 0.002));
      m.tube(
        [[0.016, 0, 0.04], [0.032, -0.006, 0.043], [0.045, -0.018, 0.049], [0.054, -0.028, 0.053]],
        t => 0.0068 - t * 0.0012,
        { seg: 12, samples: 12, caps: true },
      );
      // Huge tactical knurled bolt knob (29 mm diameter, 32 mm long) with chamfered steel end cap.
      m.at([0.06, -0.034, 0.057], [0.55, 0.85, 0], () => {
        m.use(GUNMETAL);
        m.lathe([
          [0, 0.016, 0], [0.0115, 0.016], [0.0145, 0.011], [0.0145, -0.011], [0.0105, -0.016], [0, -0.016, 0],
        ], 18, { chamfer: 0.001 });
        knurl(m, 0.0148, 0.016, F.steelDark, 16, 0.0009);
      });
    });
  });
}

function trigger(m: Mesher): void {
  m.part('trigger', [0, -0.006, 0.029], () => {
    m.use(STAINLESS);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0042, -0.0235, 0.0015], [0.0006, -0.0245, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0062, { bevel: 0.0007 });
  });
}

function magazine(m: Mesher): void {
  m.part('mag', [0, BELLY, -0.07], () => {
    m.part('magStd', [0, 0, 0], () => {
      m.use(F.polymer);
      m.side(poly([[-0.0335, 0.044], [0.032, 0.044], [0.032, -0.008, 0.004], [-0.0335, -0.008, 0.007]], 0.003), 0.03, { bevel: 0.0018 });
      // Floor plate in gunmetal, a ledge forward for the fingers.
      m.use(GUNMETAL);
      m.side(poly([[-0.037, -0.006], [0.034, -0.006], [0.034, -0.0135, 0.003], [-0.031, -0.0135], [-0.038, -0.011, 0.002]], 0.002), 0.034, { bevel: 0.0016 });
      m.use(F.black);
      m.mirror(() => m.at([0.0151, -0.0035, 0], null, () => m.box(0.0006, 0.0018, 0.05, 0.0002)));
    });
    // .50 Cal fat, tall, heavy stamped-steel box magazine (44 mm wide, 104 mm long, protruding 76 mm below the heavy belly).
    m.part('cal50Mag', [0, 0, 0], () => {
      m.use(GUNMETAL);
      m.side(poly([
        [-0.054, 0.044, 0.003], [0.05, 0.044, 0.003],
        [0.05, -0.082, 0.005], [-0.054, -0.076, 0.006],
      ], 0.003), 0.044, { bevel: 0.0024 });
      // Heavy overhanging chamfered steel floorplate with front pull lip.
      m.use(STEEL50);
      m.side(poly([
        [-0.059, -0.075, 0.003], [0.054, -0.081, 0.003],
        [0.054, -0.091, 0.003], [-0.056, -0.086, 0.003], [-0.06, -0.082, 0.003],
      ], 0.0025), 0.048, { bevel: 0.002 });
      // Stamped vertical stiffening ribs and dark recessed flutes on both flanks + brass witness dots.
      m.mirror(() => {
        for (const z of [-0.028, 0.0, 0.028]) {
          m.use(STEEL50);
          m.at([0.0224, -0.028, z], null, () => m.box(0.0024, 0.088, 0.011, 0.0008));
          m.use(F.black);
          m.at([0.0228, -0.028, z + 0.0075], null, () => m.box(0.0008, 0.084, 0.003, 0.0002));
        }
        m.use(F.brass);
        for (const y of [-0.026, -0.046, -0.064]) {
          m.at([0.0226, y, 0.039], [0, Math.PI / 2, 0], () => m.cyl(0.0024, 0.0008, 10, 0));
        }
      });
      // Feed lips and a massive .50 BMG brass/copper top cartridge (seen during mag drop/insert on reload).
      m.use(STEEL50);
      m.mirror(() => m.at([0.0135, 0.046, -0.002], null, () => m.box(0.009, 0.005, 0.082, 0.0014)));
      m.use(F.brass);
      m.at([0, 0.0475, 0.022], null, () => m.lathe([[0, 0.02, 0], [0.0085, 0.02], [0.0085, -0.042], [0.0066, -0.052], [0.0064, -0.058, 0]], 14));
      m.use(F.copper);
      m.at([0, 0.0475, 0.022], null, () => m.lathe([[0.0064, -0.058, 0], [0.006, -0.068], [0.0034, -0.084], [0, -0.09, 0]], 14));
    });
  });
}

/** Two legs, side by side, are the fore-end's lower half; hinged at the nose, feet back by the magazine. */
function bipod(m: Mesher): void {
  const hinge: V2 = [TIP + 0.014, 0.004];
  m.part('bipod', [0, hinge[1], hinge[0]], () => {
    const leg = poly([
      ...[...LEG_LINE].reverse().map(p => [p[0] - hinge[0], p[1] - hinge[1], 0] as const),
      [-0.168 - hinge[0], BELLY - hinge[1], 0.006], [-0.168 - hinge[0] + 0.002, SEAM - 0.001 - hinge[1], 0.005],
      [TIP + 0.006 - hinge[0], SEAM - 0.001 - hinge[1], 0.006],
    ], 0.005);
    m.mirror(() => {
      m.use(STOCK);
      m.at([0.0094, 0, 0], null, () => m.side(leg, 0.0164, { bevel: 0.0042, smooth: 50 }));
      m.use(F.rubber);
      m.at([0.0094, BELLY - hinge[1] + 0.009, -0.174 - hinge[0]], null, () => m.box(0.0152, 0.018, 0.012, 0.003, 0.004));
      m.use(F.steelDark);
      m.at([0.0182, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0048, 0.0016, 16, 0.0004));
    });
    m.use(F.black);
    m.at([0, -0.006, 0.12], null, () => m.box(0.0012, 0.022, 0.21, 0.0003));
    // The release button underneath.
    m.use(F.polymerGrey);
    m.at([0, BELLY - hinge[1] - 0.001, 0.2], null, () => m.box(0.012, 0.003, 0.012, 0.001, 0.003));
  });
}

/**
 * The long-eye-relief scope, ahead of the action on the rail: one turned body from the eyecup to the objective bell, a
 * faceted saddle with capped turrets, and two rings on the rail. Hidden while the ACOG is fitted.
 */
function scoutScope(m: Mesher): void {
  m.part('scoutScope', [0, SCOPE_Y, SCOPE_Z], () => {
    m.use(GUNMETAL);
    m.lathe([
      [0, 0.128, 0], [0.0152, 0.128, 0], [0.0152, 0.134], [0.0178, 0.134], [0.0184, 0.128], [0.0184, 0.098], [0.0166, 0.09],
      [0.0128, 0.074], [0.0128, -0.068], [0.0152, -0.08], [0.0196, -0.104], [0.0199, -0.14], [0.0176, -0.142], [0.0172, -0.128, 0], [0, -0.128, 0],
    ], 32, { chamfer: 0.0007 });
    m.use(F.rubber);
    m.lathe([[0.0153, 0.143, 0], [0.0186, 0.143], [0.0189, 0.136], [0.0153, 0.136, 0]], 32);
    m.at([0, 0, 0.111], null, () => knurl(m, 0.0189, 0.012, F.steelDark, 22, 0.0005));
    // Coated lenses under the glass.
    m.use(LENS);
    m.at([0, 0, 0.1282], null, () => m.cyl(0.0151, 0.0004, 32, 0));
    m.at([0, 0, -0.1282], null, () => m.cyl(0.0171, 0.0004, 32, 0));
    m.glass(() => {
      m.at([0, 0, 0.1292], null, () => m.cyl(0.0151, 0.0004, 32, 0));
      m.at([0, 0, -0.1292], null, () => m.cyl(0.0171, 0.0004, 32, 0));
    });
    // Saddle and turrets: elevation on top, windage on the right, the illumination dial on the left.
    m.use(GUNMETAL);
    m.at([0, 0, 0.004], null, () => m.front(poly([[-0.0148, -0.011], [0.0148, -0.011], [0.0172, 0.0], [0.0148, 0.0145], [-0.0148, 0.0145], [-0.0172, 0.0]], 0.003), 0.05, { bevel: 0.0022 }));
    m.at([0, 0.0185, 0.004], [Math.PI / 2, 0, 0], () => m.cyl(0.0078, 0.008, 22));
    m.at([0.0198, 0, 0.004], [0, Math.PI / 2, 0], () => m.cyl(0.0078, 0.008, 22));
    m.at([-0.0192, 0, 0.004], [0, Math.PI / 2, 0], () => m.cyl(0.0066, 0.006, 22));
    m.at([0, 0.0255, 0.004], [Math.PI / 2, 0, 0], () => knurl(m, 0.0084, 0.008, F.steelDark, 16, 0.0005));
    m.at([0.0265, 0, 0.004], [0, Math.PI / 2, 0], () => knurl(m, 0.0084, 0.008, F.steelDark, 16, 0.0005));
    m.use(GUNMETAL);
    m.at([0, 0.0298, 0.004], [Math.PI / 2, 0, 0], () => m.cyl(0.0072, 0.0016, 22, 0.0005));
    m.at([0.0308, 0, 0.004], [0, Math.PI / 2, 0], () => m.cyl(0.0072, 0.0016, 22, 0.0005));
    m.glow('accent', () => m.at([0, 0.0308, 0.004 + 0.004], null, () => m.box(0.0008, 0.0003, 0.004, 0)));
    // Rings: a clamp on the rail, a neck, a split ring with a screw each side.
    const ring: V2[] = [[-0.0125, RAIL_TOP - SCOPE_Y], [0.0125, RAIL_TOP - SCOPE_Y]];
    for (let k = 0; k <= 20; k++) {
      const a = -0.85 + (k / 20) * (Math.PI + 1.7);
      ring.push([Math.cos(a) * 0.0162, Math.sin(a) * 0.0162]);
    }
    for (const z of [0.055, -0.048]) {
      m.at([0, 0, z], null, () => {
        m.front(poly(ring.map((p, i) => [p[0], p[1], i < 2 ? 0.002 : 0] as const), 0.002), 0.013, { bevel: 0.0012, holes: [circle(0, 0, 0.0128, 28)] });
        m.at([0, RAIL_TOP - SCOPE_Y + 0.003, 0], null, () => m.box(0.028, 0.006, 0.018, 0.0012));
        m.use(F.black);
        m.mirror(() => m.at([0.0158, 0.0, 0], null, () => m.box(0.0012, 0.0008, 0.0134, 0.0002)));
        m.mirror(() => screwX(m, 0.0158, 0.0065, 0, 1, 0.0018, F.steelDark));
        m.use(F.steelDark);
        m.at([-0.0148, RAIL_TOP - SCOPE_Y + 0.003, 0], [0, -Math.PI / 2, 0], () => m.cyl(0.0034, 0.004, 6, 0.0004));
        m.use(GUNMETAL);
      });
    }
  });
}

function suppressor(m: Mesher): void {
  m.part('can', [0, BORE, CAN_REST_Z], () => {
    m.use(GUNMETAL);
    m.lathe([
      [0.0109, 0.0, 0], [0.0145, 0.0], [0.0145, -0.012], [0.0212, -0.022], [0.0212, -0.164], [0.0196, -0.174], [0.0062, -0.174, 0],
    ], 32, { chamfer: 0.0012 });
    m.at([0, 0, -0.006], null, () => knurl(m, 0.0155, 0.009, F.steelDark, 20, 0.0005));
    m.use(F.steelDark);
    for (const z of [-0.03, -0.155]) m.at([0, 0, z], null, () => m.cyl(0.0216, 0.004, 32, 0.0006));
    m.use(F.black);
    m.lathe([[0.0062, -0.1735, 0], [0.005, -0.178, 0], [0, -0.1785, 0]], 14);
    // Heavy .50 Cal QD thread collar so the suppressor mates flush onto the 36.4 mm bull barrel without any neck step-down.
    m.part('cal50CanCollar', [0, 0, 0], () => {
      m.use(STEEL50);
      m.lathe([
        [0.0185, 0.004, 0], [0.0224, 0.001], [0.0224, -0.024], [0.0236, -0.028], [0.0236, -0.162], [0.0218, -0.171], [0.0196, -0.173, 0],
      ], 24, { chamfer: 0.0012 });
      m.at([0, 0, -0.012], null, () => knurl(m, 0.0232, 0.012, F.steelDark, 18, 0.0008));
      m.use(GUNMETAL);
      for (const z of [-0.056, -0.102, -0.146]) m.at([0, 0, z], null, () => m.cyl(0.0242, 0.005, 24, 0.0008));
    });
  });
}

/**
 * Idempotent .50 Cal barrel/suppressor layout used by both `clip()` (first-person + unit tests) and `dress()` (shop turntable
 * + dropped guns): pushes `can` out to the active .50 barrel shoulder and hides the oversized brake head while `awlCan` is on.
 */
function applyCal50Layout(get: (name: string) => THREE.Object3D | undefined, mods: ReadonlySet<ModId> | null | undefined): void {
  const is50 = mods?.has('awl50') === true;
  const long50 = is50 && mods?.has('awlBarrel') === true;
  const canOn = mods?.has('awlCan') === true;
  const brakeStdHead = get('cal50BrakeStdHead');
  const brakeLongHead = get('cal50BrakeLongHead');
  if (brakeStdHead) brakeStdHead.visible = !(is50 && canOn);
  if (brakeLongHead) brakeLongHead.visible = !(is50 && canOn);
  const can = get('can');
  if (can && is50) can.position.z = long50 ? CAN_50_LONG_Z : CAN_50_STD_Z;
}

function build(kit: Kit): { model: Model; mods: ViewDef['mods'] } {
  const m = kit.mesher();
  m.bevel = 0.0012;
  // Base slim scout chassis, stock, grip, receiver, and barrel body: hidden cleanly when `awl50` swaps in the heavy chassis.
  m.part('scoutBody', [0, 0, 0], () => {
    foreStock(m);
    butt(m);
    grip(m);
    receiver(m);
    barrel(m);
  });
  crownPart(m);
  longBarrel(m);
  cal50Kit(m);
  bolt(m);
  grease(m);
  trigger(m);
  magazine(m);
  bipod(m);
  scoutScope(m);
  const optic = acog(m, [0, RAIL_TOP, -0.105]);
  suppressor(m);
  // The shop's weapon light and laser sight (weapons/mods.ts), hidden until fitted. Opposite flanks at the fore-end tip.
  weaponLight(m, [-0.0332, 0.012, -0.3615], -Math.PI / 2);
  weaponLam(m, [0.0332, 0.012, -0.3615], Math.PI / 2);
  const model = new Model(m, kit.mats, { glows: { ...OPTIC_GLOWS, accent: [0xff9a2e, 3], torch: TORCH, laser: LASER_GLOW } });
  acogShade(model);
  lamSocket(model);
  model.socket('muzzle', [0, BORE, MUZZLE]);
  // On the can, so it goes forward with it onto the extended barrel and .50 Cal muzzles.
  model.socket('muzzleCan', [0, 0, -0.178], [0, 0, 0], 'can');
  model.socket('muzzleLong', [0, BORE, LONG]);
  model.socket('eject', [REC_W + 0.004, BORE + 0.006, -0.012]);
  model.hand('gripR', [0.018, -0.054, 0.108], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.001, BELLY - 0.002, -0.29]);
  model.hand('boltHold', [0.056, -0.03, 0.05], [0, -1, 0], [0, 0, -1], 'bolt');
  model.hand('magHold', [-0.02, -0.012, 0], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  // Wider/deeper hand sockets for the 1.5x thicker .50 Cal chassis, oversized bolt knob, and fat box magazine.
  model.hand('gripR50', [0.02, -0.059, 0.111], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL50', [-0.006, BELLY50 - 0.007, -0.285]);
  model.hand('boltHold50', [0.068, -0.035, 0.058], [0, -1, 0], [0, 0, -1], 'bolt');
  model.hand('magHold50', [-0.028, -0.044, -0.004], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  return {
    model, mods: {
      awlAcog: optic, awlCan: { part: 'can', muzzle: 'muzzleCan' }, awlLight: { part: 'light' },
      awlLam: { part: 'lam', laser: 'lam', laserRange: SNIPER_LAM_RANGE },
      // After the can, so with both on the flash leaves the can's mouth, and the can goes on over the brake.
      awlBarrel: { part: 'longBarrel', hides: 'crown', muzzle: 'muzzleLong', moves: { part: 'can', z: CAN_SHIFT } },
      awlBolt: { part: 'grease' },
      // Full heavy anti-materiel .50 Cal conversion: hides the slim scout furniture & standard barrel tips, shifts side
      // accessories outward onto the 54 mm fore-end, and activates cal50BrakeStd (on crown), cal50Long (on longBarrel),
      // cal50Bolt (on bolt), cal50Mag (on mag), and cal50CanCollar (on can).
      awl50: {
        part: 'cal50Kit',
        also: ['cal50BrakeStd', 'cal50Long', 'cal50Bolt', 'cal50Mag', 'cal50CanCollar'],
        hides: ['scoutBody', 'bipod', 'crownStd', 'longBarrelStd', 'boltStdTrim', 'magStd'],
        alsoMoves: [
          { part: 'light', x: -0.009, y: 0.004, z: -0.045 },
          { part: 'lam', x: 0.009, y: 0.004, z: -0.045 },
        ],
      },
    },
  };
}

function clip(anim: Anim): void {
  const is50 = anim.mods?.has('awl50') === true;
  const long50 = is50 && anim.mods?.has('awlBarrel') === true;
  applyCal50Layout(name => anim.parts[name], anim.mods);
  if (anim.model?.sockets.muzzle) anim.model.sockets.muzzle.position.z = is50 ? MUZZLE_50 : MUZZLE;
  if (anim.model?.sockets.muzzleLong) anim.model.sockets.muzzleLong.position.z = long50 ? LONG_50 : LONG;
  if (anim.model?.sockets.eject) anim.model.sockets.eject.position.x = is50 ? REC50_W + 0.005 : REC_W + 0.004;

  if (is50) {
    anim.right.base = 'gripR50';
    anim.left.base = 'gripL50';
  }
  const boltSocket = is50 ? 'boltHold50' : 'boltHold';
  const magSocket = is50 ? 'magHold50' : 'magHold';
  const gripLSocket = is50 ? 'gripL50' : 'gripL';

  // The greased bolt runs sooner (GREASE); .50 Cal runs a deliberate 1.15x cycle (mods.ts awl50).
  const cycleScale = (anim.mods?.has('awlBolt') ? GREASE : 1) * (is50 ? 1.15 : 1);
  const boltTime = anim.sinceCycle >= 0 ? anim.sinceCycle : anim.sinceFire;
  const bolt = boltPose(boltTime / cycleScale);
  anim.parts.bolt!.rotation.z += bolt.lift * 1.12;
  anim.parts.bolt!.position.z += bolt.back * 0.095;
  anim.parts.scoutScope!.visible = !anim.mods?.has('awlAcog');
  // Dim flank/brake amber glow when looking through the ACOG eyepiece (glows are unmasked by uScope).
  anim.glow('accent', anim.mods?.has('awlAcog') ? 1 - seg(anim.aim, 0.35, 0.65) : 1);
  anim.right.to(boltSocket, bolt.hand);
  anim.right.shape(HANDS.grip, bolt.hand);
  anim.gunR.z -= bolt.hand * 0.14;
  anim.gunP.x -= bolt.hand * 0.018;
  anim.gunP.z -= bolt.hand * 0.1;
  pullTrigger(anim, 0.09, 0.25);
  if (anim.draw < 1) {
    const down = 1 - outCubic(anim.draw);
    anim.gunP.y -= down * 0.07;
    anim.gunR.x -= down * 0.35;
  }
  const progress = anim.reload;
  if (progress >= 0) {
    const fromEmpty = anim.reloadFromEmpty || anim.mag <= 0;
    if (fromEmpty) {
      // Empty reload foley: mag out 0.06, mag in 0.50, bolt open 0.66, bolt close 0.84.
      const away = inOut(seg(progress, 0.05, 0.22)) * (1 - inOut(seg(progress, 0.36, 0.5)));
      anim.parts.mag!.position.y -= away * 0.28;
      anim.parts.mag!.visible = !(progress > 0.23 && progress < 0.35);
      const present = hold(progress, 0, 0.12, 0.88, 1);
      anim.gunR.z -= present * 0.32;
      anim.gunR.x += present * 0.12;
      anim.left.to(magSocket, inOut(seg(progress, 0, 0.06)));
      anim.left.to('pouchL', inOut(seg(progress, 0.2, 0.3)));
      anim.left.to(magSocket, inOut(seg(progress, 0.35, 0.46)));
      anim.left.to(gripLSocket, inOut(seg(progress, 0.54, 0.66)));
      const rLift = inOut(seg(progress, 0.65, 0.71)) * (1 - inOut(seg(progress, 0.87, 0.93)));
      const rBack = inOut(seg(progress, 0.71, 0.77)) * (1 - inOut(seg(progress, 0.8, 0.87)));
      const rHand = hold(progress, 0.6, 0.66, 0.92, 0.98);
      anim.parts.bolt!.rotation.z += rLift * 1.12;
      anim.parts.bolt!.position.z += rBack * 0.095;
      anim.right.to(boltSocket, rHand);
      anim.right.shape(HANDS.grip, rHand);
    } else {
      // Tactical reload (round already chambered): quick magazine swap only, no bolt operation.
      // Foley: mag out 0.08, mag in 0.65.
      const away = inOut(seg(progress, 0.07, 0.28)) * (1 - inOut(seg(progress, 0.48, 0.66)));
      anim.parts.mag!.position.y -= away * 0.28;
      anim.parts.mag!.visible = !(progress > 0.3 && progress < 0.45);
      const present = hold(progress, 0, 0.14, 0.82, 1);
      anim.gunR.z -= present * 0.3;
      anim.gunR.x += present * 0.11;
      anim.left.to(magSocket, inOut(seg(progress, 0, 0.08)));
      anim.left.to('pouchL', inOut(seg(progress, 0.26, 0.38)));
      anim.left.to(magSocket, inOut(seg(progress, 0.45, 0.58)));
      anim.left.to(gripLSocket, inOut(seg(progress, 0.72, 0.96)));
    }
  }
  anim.parts.grease!.rotation.z = anim.parts.bolt!.rotation.z;
  anim.parts.grease!.position.z = anim.parts.bolt!.position.z;
}

export function awlDef(kit: Kit): ViewDef {
  const { model, mods } = build(kit);
  return {
    id: 'awl', model, mods,
    // Down while the ACOG is on, in the shop's studio as on the gun.
    irons: 'scoutScope',
    pos: [0.135, -0.13, -0.42], rot: [0.025, 0.08, 0],
    recoil: { back: 0.047, lift: 0.006, pitch: 0.035, yaw: 0.008, roll: 0.014, omega: 33, zeta: 0.6 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.03,
    dress: (root, fitted) => applyCal50Layout(name => root.getObjectByName(name), fitted),
    animate: clip,
  };
}
