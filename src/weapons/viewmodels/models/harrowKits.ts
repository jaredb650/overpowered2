/**
 * What turns the Harrow into other guns (owner, 2026-12-27): the 9 mm conversion's rounded, pressed-steel receiver on a slim
 * magazine well with its curved steel magazines (`receiver9`, `mag*9`); the 5.56 conversion's moulded black polymer receiver with
 * its clear ones (`receiver556`, `mag*556`); and the vented forend, a slab-sided polymer handguard in a length for each barrel
 * (`ventedForend`). Every receiver keeps the Harrow's stations: the deck the handle or rail stands on, the port the bolt runs in,
 * the collar the handguards meet, the cap the stocks meet, the trigger and the well's centre.
 */
import type * as THREE from 'three';
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { poly, rect, slot, type V2 } from '../kit/shapes';
import { rivet } from '../kit/details';
import {
  BARREL_STEEL, BORE, CHARGE_REST_Z, CHARGE_TRAVEL, COMP_NITRIDE, LONG_CHARGE_SHIFT, MAG_Z, NITRIDE, POLY_BODY, POLY_DARK,
  PORT_FRONT, PORT_REAR, REC_DECK_Y, REC_FRONT, REC_REAR, SAGE, SAGE_DARK, SHORT_CHARGE_SHIFT, STEEL_BRIGHT, TUBE_Y, weldBead,
} from './harrowParts';

const PORT_MID = (PORT_FRONT + PORT_REAR) / 2;
/** A moulded surface with a fine grain, for where a hand goes. */
const POLY_GRIP: Finish = { ...POLY_DARK, rough: 0.84, kind: F.polymerStipple.kind };
const MARK_WHITE: Finish = { color: 0xb9bec4, rough: 0.6, metal: 0, wear: 0 };
const MARK_RED: Finish = { color: 0x9c1f18, rough: 0.6, metal: 0, wear: 0 };

/** Half an outline (x > 0, bottom to top) made whole, counter-clockwise from behind the gun. */
function whole(right: readonly V2[]): V2[] {
  return [...right, ...right.map(([x, y]): V2 => [-x, y]).reverse()];
}

/** The port's pocket cut into the right side of a half outline: the bolt lies in it and cycles. */
function pocketed(right: readonly V2[], yLo = 0.0425, yHi = 0.0605, xIn = 0.0095): V2[] {
  const at = (y: number): number => {
    for (let i = 1; i < right.length; i++) {
      const [x0, y0] = right[i - 1]!, [x1, y1] = right[i]!;
      if (y0 <= y && y <= y1 && y1 > y0) return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
    }
    return right[right.length - 1]![0];
  };
  return [
    ...right.filter(p => p[1] < yLo - 0.0004), [at(yLo), yLo], [xIn, yLo + 0.0008], [xIn, yHi - 0.0008], [at(yHi), yHi], ...right.filter(p => p[1] > yHi + 0.0004),
    ...right.map(([x, y]): V2 => [-x, y]).reverse(),
  ];
}

/** The receiver's upper, front to back: ahead of the port, the port with its pocket, behind it. */
function upper(m: Mesher, body: Finish, right: readonly V2[], smooth: number, bevel: number): void {
  const full = whole(right);
  m.use(body);
  m.at([0, 0, (REC_FRONT + PORT_FRONT) / 2], null, () => m.front(full, PORT_FRONT - REC_FRONT + 0.0004, { bevel, smooth }));
  m.at([0, 0, PORT_MID], null, () => m.front(pocketed(right), PORT_REAR - PORT_FRONT, { bevel: 0.0004, smooth }));
  m.at([0, 0, (PORT_REAR + REC_REAR) / 2], null, () => m.front(full, REC_REAR - PORT_REAR + 0.0004, { bevel, smooth }));
  m.use(F.black);
  m.at([0.0102, 0.0515, PORT_MID], null, () => m.box(0.0018, 0.0162, PORT_REAR - PORT_FRONT - 0.002, 0.0002));
}

/** The front trunnion every handguard butts against, and the barrel nut ahead of it. */
function trunnion(m: Mesher, collar: Finish): void {
  m.use(collar);
  m.at([0, 0.045, REC_FRONT - 0.006], null, () => m.front(poly([
    [-0.0224, -0.023], [0.0224, -0.023], [0.0224, 0.013], [0.0148, 0.032], [-0.0148, 0.032], [-0.0224, 0.013],
  ], 0.004), 0.015, { bevel: 0.0014, smooth: 45 }));
  m.use(NITRIDE);
  m.at([0, BORE, REC_FRONT - 0.014], null, () => m.cyl(0.0218, 0.011, 24));
}

/** The upper's end drawn in to the stock's neck. `ring(k)` is the outline at `k` = 0 (full) to 1 (the neck). */
function rearCap(m: Mesher, body: Finish, ring: (k: number) => V2[]): void {
  m.use(body);
  const at = (k: number, z: number): V3[] => ring(k).map(([x, y]): V3 => [x, y, z]);
  m.loft([at(0, REC_REAR - 0.004), at(0.04, REC_REAR + 0.006), at(0.24, REC_REAR + 0.016), at(0.66, REC_REAR + 0.027), at(1, REC_REAR + 0.035)], { capStart: true, capEnd: true });
}

const pin = (m: Mesher, x: number, y: number, z: number, r: number, f: Finish = STEEL_BRIGHT): void => {
  m.use(f);
  m.at([x, y, z], [0, Math.PI / 2, 0], () => m.cyl(r, 0.0022, 18, 0.0006));
};

/** The trigger guard: a swept loop from the well's heel to the grip's tang. */
function guard(m: Mesher, f: Finish, width: number): void {
  m.use(f);
  m.side(poly([
    [-0.040, -0.004], [-0.038, -0.028, 0.008], [-0.022, -0.0370, 0.008], [0.017, -0.0355, 0.007],
    [0.028, -0.022, 0.005], [0.026, -0.004], [0.020, -0.004], [0.020, -0.020, 0.004],
    [0.014, -0.0298, 0.006], [-0.020, -0.0312, 0.006], [-0.031, -0.025, 0.006], [-0.034, -0.004],
  ], 0.0015), width, { bevel: 0.0016, smooth: 40 });
}

/**
 * The 9 mm receiver (`recv9`): a rounded tube of pressed steel with long beads down its flanks, welded to its trunnion; a slim
 * well for the slim magazine, open air under the receiver either side of it; and a one-piece black polymer trigger housing with a
 * lever selector over three coloured marks.
 */
export function receiver9(m: Mesher): void {
  m.part('recv9', [0, 0, 0], () => {
    // The tube: a soft-shouldered round from the belly (y 0.026) to the flat the handle or the rail stands on.
    const cy = 0.047, rx = 0.0204;
    const right: V2[] = [[0.0125, 0.0255], [0.0172, 0.0275]];
    for (let i = 0; i <= 12; i++) {
      const y = 0.031 + ((REC_DECK_Y - 0.0016 - 0.031) * i) / 12;
      const u = y > cy ? (y - cy) / (0.0785 - cy) : (cy - y) / (cy - 0.0205);
      right.push([rx * Math.pow(1 - Math.pow(u, 2.8), 1 / 2.8), y]);
    }
    right.push([0.0108, REC_DECK_Y]);
    upper(m, { ...NITRIDE, wear: 0.05 }, right, 45, 0.0010);
    const full = whole(right);
    rearCap(m, NITRIDE, k => full.map(([x, y]): V2 => [x * (1 - 0.14 * k), y > 0.05 ? y - (y - 0.05) * 0.53 * k : y - 0.027 * k * (1 - (y - 0.0255) / 0.0245)]));

    // The long pressed beads: two down the left, one low and one behind the port on the right.
    const bead = (x: number, y: number, z0: number, z1: number, r: number): void => {
      m.use(NITRIDE);
      m.at([x, 0, 0], null, () => m.side(slot(z0, y, z1, y, r, 6), 0.0026, { bevel: 0.0011, smooth: 50 }));
    };
    bead(-0.0201, 0.0555, -0.126, 0.112, 0.0030);
    bead(-0.0203, 0.0385, -0.126, 0.112, 0.0034);
    bead(0.0201, 0.0355, -0.126, 0.112, 0.0030);
    bead(0.0201, 0.0520, 0.004, 0.112, 0.0034);
    // The port's lips, rolled out of the sheet.
    m.use(COMP_NITRIDE);
    m.at([0.0203, 0.0612, PORT_MID], null, () => m.box(0.0020, 0.0018, PORT_REAR - PORT_FRONT + 0.006, 0.0006));
    m.at([0.0206, 0.0419, PORT_MID], null, () => m.box(0.0020, 0.0018, PORT_REAR - PORT_FRONT + 0.006, 0.0006));
    // Spot welds and the seam where the tube is closed round the trunnion.
    trunnion(m, COMP_NITRIDE);
    m.mirror(() => {
      weldBead(m, [[0.0200, 0.030, REC_FRONT + 0.003], [0.0208, 0.046, REC_FRONT + 0.003], [0.0190, 0.062, REC_FRONT + 0.003], [0.0128, REC_DECK_Y - 0.001, REC_FRONT + 0.003]], 0.0011, 9);
      for (const z of [-0.132, 0.121]) m.at([0.0203, 0.047, z], [0, Math.PI / 2, 0], () => rivet(m, 0.0021, NITRIDE));
    });

    // The well: a slim steel box, flared at its mouth, a stamped rib round it, the front pin through its shoulder.
    m.use(NITRIDE);
    m.side(poly([[-0.0600, 0.031], [-0.0605, -0.026, 0.002], [-0.1112, -0.0225, 0.002], [-0.1150, 0.031, 0.004]], 0.0015), 0.0292, { bevel: 0.0026, smooth: 45 });
    m.use(COMP_NITRIDE);
    m.at([0, -0.0245, MAG_Z + 0.0002], [-0.068, 0, 0], () => m.top(rect(-0.0162, -0.0272, 0.0162, 0.0272, 0.003), 0.0058, { bevel: 0.0014, holes: [rect(-0.0124, -0.0192, 0.0124, 0.0192, 0.002)] }));
    m.mirror(() => {
      m.use(NITRIDE);
      m.at([0.0148, 0, 0], null, () => m.side(slot(-0.0862, 0.017, -0.0862, -0.011, 0.0052, 6), 0.0020, { bevel: 0.0009, smooth: 50 }));
      pin(m, 0.0154, 0.0205, -0.107, 0.0030);
    });
    // The paddle behind the well, and its cross pin.
    m.use(COMP_NITRIDE);
    m.at([0, -0.012, -0.0545], [0.10, 0, 0], () => m.side(poly([[0.0030, 0.016], [0.0042, -0.013, 0.002], [-0.0024, -0.014, 0.002], [-0.0034, 0.016]], 0.0010), 0.017, { bevel: 0.0011 }));

    // The trigger housing: one black moulding from ahead of the trigger to the stock.
    m.use(POLY_BODY);
    m.side(poly([
      [REC_REAR + 0.014, 0.0285, 0.002], [REC_REAR + 0.014, -0.0035, 0.004], [0.022, -0.0085, 0.004], [-0.036, -0.0085, 0.005], [-0.046, 0.004, 0.006], [-0.049, 0.0285, 0.002],
    ], 0.0015), 0.0392, { bevel: 0.0040, smooth: 45 });
    guard(m, POLY_BODY, 0.0142);
    m.mirror(() => {
      m.use(POLY_DARK);
      m.at([0.0194, 0.0095, 0.082], null, () => m.side(rect(-0.036, -0.0062, 0.036, 0.0062, 0.003), 0.0014, { bevel: 0.0005 }));
      pin(m, 0.0200, 0.0175, -0.030, 0.0032);
      pin(m, 0.0200, 0.0175, 0.130, 0.0032);
    });
    // The selector: a steel lever on a round boss, over three marks (white, red, red).
    for (const s of [-1, 1]) {
      m.use(COMP_NITRIDE);
      m.at([s * 0.0204, 0.0085, 0.030], [0, Math.PI / 2, 0], () => m.cyl(0.0062, 0.0036, 20, 0.0009));
      m.at([s * 0.0224, 0.0076, 0.0205], [0.16, 0, 0], () => m.side(poly([[0.0095, -0.0032], [0.0095, 0.0032], [-0.0105, 0.0021, 0.0018], [-0.0105, -0.0021, 0.0018]], 0.0008), 0.0030, { bevel: 0.0008 }));
      ([[0.0176, 0.0195, MARK_WHITE], [0.0118, 0.0155, MARK_RED], [0.0005, 0.0165, MARK_RED]] as const).forEach(([y, z, f]) => {
        m.use(f);
        m.at([s * 0.01965, y, z], [0, Math.PI / 2, 0], () => m.cyl(0.00125, 0.0006, 12, 0));
      });
    }
  });
}

/**
 * The 5.56 receiver (`recv556`): one soft-edged black moulding, its flanks raised in long panels with grip ribs, the well moulded
 * into it, a deep polymer trigger guard, steel pins where it comes apart. The handle, its sights and the Flat Top's plate go black
 * with it (their `Poly` parts).
 */
export function receiver556(m: Mesher): void {
  m.part('recv556', [0, 0, 0], () => {
    const outline = poly([[-0.0208, 0.020], [0.0208, 0.020], [0.0224, 0.032, 0.004], [0.0224, 0.0555, 0.007], [0.0146, REC_DECK_Y, 0.005], [-0.0146, REC_DECK_Y, 0.005], [-0.0224, 0.0555, 0.007], [-0.0224, 0.032, 0.004]], 0.0008, 5);
    const right = outline.filter(p => p[0] > 0).sort((a, b) => a[1] - b[1] || b[0] - a[0]);
    upper(m, POLY_BODY, right, 45, 0.0012);
    const full = whole(right);
    rearCap(m, POLY_BODY, k => full.map(([x, y]): V2 => [x * (1 - 0.19 * k), y > 0.048 ? y - (y - 0.048) * 0.5 * k : y - 0.022 * k * (1 - (y - 0.020) / 0.028)]));
    trunnion(m, POLY_DARK);

    // Raised panels: the whole left flank, and the right one either side of the port; three shallow ribs along each.
    const panel = (x: number, z0: number, z1: number): void => {
      m.use(POLY_BODY);
      m.at([x, 0, 0], null, () => m.side(poly([[z0, 0.0325], [z1, 0.0325], [z1, 0.0545], [z0, 0.0545]], 0.0035), 0.0030, { bevel: 0.0012, smooth: 45 }));
      m.use(POLY_DARK);
      for (const y of [0.0385, 0.0435, 0.0485]) m.at([x + Math.sign(x) * 0.0014, y, (z0 + z1) / 2], null, () => m.box(0.0010, 0.0016, z1 - z0 - 0.012, 0.0004));
    };
    panel(-0.0224, -0.136, 0.118);
    panel(0.0224, -0.136, -0.106);
    panel(0.0224, 0.006, 0.118);
    // The port's rim, and the hump behind it that turns the brass away.
    m.use(POLY_DARK);
    m.at([0.0222, 0.0614, PORT_MID], [0, 0, 0.35], () => m.box(0.0022, 0.0024, PORT_REAR - PORT_FRONT + 0.007, 0.0008));
    m.at([0.0228, 0.0416, PORT_MID], null, () => m.box(0.0022, 0.0024, PORT_REAR - PORT_FRONT + 0.007, 0.0008));
    m.use(POLY_BODY);
    m.at([0.0238, 0.0515, PORT_REAR + 0.0085], null, () => m.side(poly([[0.0095, -0.0060], [0.0095, 0.0060], [-0.0070, 0.0088, 0.002], [-0.0070, -0.0088, 0.002]], 0.0018), 0.0066, { bevel: 0.0020, smooth: 45 }));

    // The lower and the well in one moulding.
    m.side(poly([
      [REC_REAR + 0.016, 0.0245], [REC_REAR + 0.016, -0.0035, 0.006], [0.022, -0.0080, 0.004], [-0.033, -0.0080, 0.004], [-0.0405, -0.041, 0.004],
      [-0.0455, -0.0475, 0.004], [-0.1290, -0.0415, 0.005], [-0.1370, -0.014, 0.012], [REC_FRONT + 0.002, 0.0245],
    ], 0.0015), 0.0410, { bevel: 0.0046, smooth: 45 });
    m.mirror(() => {
      // The well's sunk panel with its grip lines.
      m.use(POLY_GRIP);
      m.at([0.0203, 0, 0], null, () => m.side(poly([[-0.0480, 0.008], [-0.0535, -0.034], [-0.1205, -0.029], [-0.1255, 0.008]], 0.004), 0.0016, { bevel: 0.0005, smooth: 45 }));
      m.use(POLY_BODY);
      for (let i = 0; i < 4; i++) m.at([0.0206, -0.0010 - i * 0.0082, -0.0870], [-0.06, 0, 0], () => m.box(0.0022, 0.0022, 0.060, 0.0008));
      pin(m, 0.0214, 0.0140, -0.1300, 0.0036);
      pin(m, 0.0214, 0.0080, 0.1160, 0.0036);
      pin(m, 0.0212, 0.0150, -0.0220, 0.0024, F.steelDark);
    });
    guard(m, POLY_BODY, 0.0170);
    m.use(POLY_DARK);
    m.at([0, -0.026, -0.0375], [0.18, 0, 0], () => m.side(poly([[0.0035, 0.014], [0.0052, -0.011, 0.002], [-0.0030, -0.012, 0.002], [-0.0040, 0.014]], 0.0010), 0.0175, { bevel: 0.0012 }));
    for (const s of [-1, 1]) {
      m.use(F.steelDark);
      m.at([s * 0.0212, 0.0085, 0.034], [0, Math.PI / 2, 0], () => m.cyl(0.0068, 0.0032, 20, 0.0009));
      m.use(POLY_DARK);
      m.at([s * 0.0232, 0.0076, 0.0240], [0.16, 0, 0], () => m.side(poly([[0.0100, -0.0036], [0.0100, 0.0036], [-0.0115, 0.0024, 0.002], [-0.0115, -0.0024, 0.002]], 0.0008), 0.0034, { bevel: 0.0009 }));
      ([[0.0182, 0.0225, MARK_WHITE], [0.0120, 0.0180, MARK_RED], [-0.0002, 0.0195, MARK_RED]] as const).forEach(([y, z, f]) => {
        m.use(f);
        m.at([s * 0.02065, y, z], [0, Math.PI / 2, 0], () => m.cyl(0.00125, 0.0006, 12, 0));
      });
    }
  });
}

/** How a curved magazine leans forward: metres ahead at `y`, straight until it is clear of the well. */
const lean = (y: number, k: number): number => -k * Math.max(0, -0.018 - y) ** 2;
const TOP = 0.034;

/** How far a round lying across the curve at `y` points its nose up, radians: square to the magazine's own line. */
const rake = (y: number, k: number): number => Math.atan(2 * k * Math.max(0, -0.018 - y));
/** The point `off` metres behind the magazine's curved middle at `y`, square to it, as (z, y). */
const beside = (y: number, k: number, off: number): V2 => {
  const a = rake(y, k);
  return [lean(y, k) + off * Math.cos(a), y - off * Math.sin(a)];
};

/** One long strip of a magazine's side outline between two offsets from its curved middle. */
function strip(k: number, foot: number, back: number, front: number, top = TOP): V2[] {
  const out: V2[] = [];
  const N = 12;
  for (let i = 0; i <= N; i++) out.push(beside(top + ((foot - top) * i) / N, k, back));
  for (let i = N; i >= 0; i--) out.push(beside(top + ((foot - top) * i) / N, k, front));
  return out;
}

const K9 = 1.02;
const FOOT9 = { std: -0.156, ext: -0.202 } as const;
const K556 = 0.62;
const FOOT556 = { std: -0.146, ext: -0.190 } as const;
/** Rounds in a clear magazine's window, drawn five to a part so it empties as the gun fires (`showClearRounds`). */
const SHOWN = { std: 20, ext: 25 } as const;
const PER = 5;

/** The conversions' magazines, inside `magStd` or `magExt` so the extended mag's own rule picks between the lengths. */
export function conversionMagazines(m: Mesher, ext: boolean): void {
  const size = ext ? 'ext' : 'std';
  const tag = ext ? 'magExt' : 'magStd';
  // 9 mm: a slim banana of pressed steel, two flutes down each flank following the curve, and a flat floorplate.
  m.part(`${tag}9`, [0, 0, 0], () => {
    const foot = FOOT9[size];
    m.use(COMP_NITRIDE);
    m.side(strip(K9, foot, 0.0178, -0.0178), 0.0228, { bevel: 0.0024, smooth: 40 });
    m.use(NITRIDE);
    m.mirror(() => {
      for (const dz of [-0.0085, 0.0085]) {
        const path: V3[] = [];
        for (let i = 0; i <= 6; i++) { const [z, y] = beside(-0.030 + ((foot + 0.012 + 0.030) * i) / 6, K9, dz); path.push([0.0112, y, z]); }
        m.tube(path, 0.0019, { seg: 8, samples: 14 });
      }
    });
    m.at([0, foot - 0.0005, lean(foot, K9)], [rake(foot, K9), 0, 0], () => {
      m.use(NITRIDE);
      m.top(rect(-0.0130, -0.0205, 0.0130, 0.0205, 0.003), 0.0060, { bevel: 0.0014 });
    });
  });

  // 5.56: clear smoked polymer over two staggered columns of brass, dark spines front and back, studs to clip it to another.
  m.part(`${tag}556`, [0, 0, 0], () => {
    const foot = FOOT556[size];
    const half = 0.0305;
    m.use(POLY_DARK);
    m.side(strip(K556, foot, half, half - 0.0052), 0.0250, { bevel: 0.0014, smooth: 40 });
    m.side(strip(K556, foot, -half + 0.0052, -half), 0.0250, { bevel: 0.0014, smooth: 40 });
    // The collar that goes up the well, and ribs across the window.
    m.at([0, 0.004, 0], null, () => m.top(rect(-0.0128, -half, 0.0128, half, 0.002), 0.050, { bevel: 0.0008, holes: [rect(-0.0108, -half + 0.004, 0.0108, half - 0.004, 0.001)] }));
    m.mirror(() => {
      for (const t of ext ? [0.36, 0.62, 0.86] : [0.42, 0.74]) {
        const y = -0.030 + (foot + 0.030) * t;
        m.at([0.0122, y, lean(y, K556)], [rake(y, K556), 0, 0], () => m.box(0.0014, 0.0022, half * 2 - 0.006, 0.0005));
      }
      for (const [t, dz] of [[0.30, -0.013], [0.30, 0.013], [0.88, -0.013], [0.88, 0.013]] as const) {
        const [z, y] = beside(-0.030 + (foot + 0.030) * t, K556, dz);
        m.at([0.0134, y, z], [0, Math.PI / 2, 0], () => m.cyl(0.0034, 0.0032, 14, 0.0008));
      }
    });
    m.at([0, foot - 0.001, lean(foot, K556)], [rake(foot, K556), 0, 0], () => m.top(rect(-0.0146, -half - 0.0020, 0.0146, half + 0.0020, 0.004), 0.0078, { bevel: 0.0020 }));

    // The rounds, top down, nose forward and a little up with the curve.
    const n = SHOWN[size];
    const y0 = 0.018, y1 = foot + 0.011;
    for (let g = 0; g < n / PER; g++) {
      m.part(`rounds${ext ? 'Ext' : 'Std'}${g}`, [0, 0, 0], () => {
        for (let i = g * PER; i < (g + 1) * PER; i++) {
          const y = y0 + ((y1 - y0) * i) / (n - 1);
          m.at([i % 2 ? 0.0046 : -0.0046, y, lean(y, K556) + 0.001], [rake(y, K556), 0, 0], () => {
            m.use(F.brass);
            m.lathe([[0, 0.0235, 0], [0.0045, 0.0235], [0.0045, -0.0090], [0.0031, -0.0125], [0.0031, -0.0160], [0, -0.0160, 0]], 10, { chamfer: 0.0003 });
            m.use(F.copper);
            m.lathe([[0.0027, -0.0158, 0], [0.0022, -0.0205], [0.0008, -0.0262], [0, -0.0268, 0]], 8, { chamfer: 0 });
          });
        }
      });
    }
    m.glass(() => m.mirror(() => m.at([0.0114, 0, 0], null, () => m.side(strip(K556, foot + 0.003, half - 0.0050, -half + 0.0050, -0.018), 0.0012, { bevel: 0.0003, smooth: 40 }))));
  });
}

/** The clear magazine's rounds as the gun has them; `fresh` is the new one coming up in the hand. Run after the clip has set the rest. */
export function showClearRounds(parts: Record<string, THREE.Object3D>, share: number, fresh: boolean): void {
  for (const size of ['Std', 'Ext'] as const) {
    const groups = SHOWN[size === 'Std' ? 'std' : 'ext'] / PER;
    // They come off the top, and the spring lifts the rest: what is missing shows at the bottom.
    const left = fresh ? groups : Math.ceil(share * groups - 1e-6);
    for (let g = 0; g < groups; g++) parts[`rounds${size}${g}`]!.visible = g < left;
  }
}

/** The round at the lips, for each conversion (in `magRound`, which the clip hides on an empty magazine). */
export function magRounds9(m: Mesher): void {
  m.part('round9', [0, 0, 0], () => {
    m.use(F.brass);
    m.at([0, 0.032, 0.004], null, () => m.cyl(0.0047, 0.019, 12));
    m.use(F.copper);
    m.at([0, 0.032, -0.0055], null, () => m.lathe([[0.0043, 0.001, 0], [0.0040, -0.004], [0.0025, -0.0085], [0, -0.0102, 0]], 12, { chamfer: 0 }));
  });
}
export function magRounds556(m: Mesher): void {
  m.part('round556', [0, 0, 0], () => {
    m.use(F.brass);
    m.at([0, 0.032, 0.005], null, () => m.cyl(0.0046, 0.036, 12));
    m.use(F.copper);
    m.at([0, 0.032, -0.014], null, () => m.lathe([[0.0029, 0.001, 0], [0.0025, -0.005], [0.0009, -0.012], [0, -0.0128, 0]], 12, { chamfer: 0 }));
  });
}

/** The flared funnel, cut down to the 9 mm's slim well (in `magwell`, whose pivot is the big well's mouth). */
export function magwell9(m: Mesher): void {
  m.part('magwell9', [0, 0.0165, 0], () => m.at([0, 0, 0], [-0.068, 0, 0], () => {
    m.use(COMP_NITRIDE);
    m.side(poly([[0.0285, 0.010], [0.0335, -0.0115, 0.003], [-0.0335, -0.0115, 0.003], [-0.0285, 0.010]], 0.0018), 0.0385, { bevel: 0.0030, smooth: 45 });
    m.use(F.black);
    m.at([0, -0.0108, 0], null, () => m.box(0.0262, 0.0020, 0.045, 0.0005));
    m.mirror(() => pin(m, 0.0194, 0, 0.016, 0.0022));
  }));
}

const VENT_R = 0.0070;
type Barrel = 'Std' | 'Short' | 'Long';
/** Each length: where it ends (just short of the front sight's collar), its vents (front and back of each), and the handle's track. */
const FOREND: Readonly<Record<Barrel, { front: number; vents: readonly (readonly [number, number])[]; shift: number; pad: number }>> = {
  Short: { front: -0.3835, vents: [[-0.232, -0.196], [-0.288, -0.252], [-0.344, -0.308]], shift: SHORT_CHARGE_SHIFT, pad: -0.303 },
  Std: { front: -0.4215, vents: [[-0.226, -0.188], [-0.283, -0.245], [-0.340, -0.302], [-0.397, -0.359]], shift: 0, pad: -0.335 },
  Long: { front: -0.5615, vents: [[-0.226, -0.188], [-0.286, -0.248], [-0.346, -0.308], [-0.406, -0.368], [-0.466, -0.428], [-0.526, -0.488]], shift: LONG_CHARGE_SHIFT, pad: -0.475 },
};

/**
 * The vented forend (`harrowForend`) for one barrel: a tall, slab-sided polymer handguard that swallows the cocking tube, a row of
 * long round-ended vents clean through it with the barrel crossing behind them, a grained palm panel under them, and the cocking
 * handle's track cut along its left shoulder. Black, or green with the green furniture.
 */
export function ventedForend(m: Mesher, barrel: Barrel): void {
  const { front, vents, shift, pad } = FOREND[barrel];
  const back = REC_FRONT - 0.0085;
  const len = back - front;
  const mid = (back + front) / 2;
  m.part(`forend${barrel}`, [0, 0, 0], () => {
    // The barrel through the vents.
    m.use(BARREL_STEEL);
    m.at([0, BORE + 0.003, mid], null, () => m.cyl(0.0098, len, 18));
    // Pads for the light and the laser.
    m.use(COMP_NITRIDE);
    m.mirror(() => m.at([0.0240, 0.038, pad], null, () => m.box(0.0026, 0.0095, 0.038, 0.0006)));
    // The handle's track: a dark slot in the left shoulder, from its rest to where it locks.
    const rest = CHARGE_REST_Z + shift;
    m.use(F.black);
    m.at([-0.0158, TUBE_Y, rest + CHARGE_TRAVEL / 2], null, () => m.box(0.0056, 0.0086, CHARGE_TRAVEL + 0.026, 0.0008));
    m.at([-0.0142, TUBE_Y + 0.0066, rest + CHARGE_TRAVEL], [0, 0, -0.62], () => m.box(0.0050, 0.0120, 0.0080, 0.0006));
    // The mouth: the barrel's black throat, a steel ring round it.
    m.at([0, BORE, front - 0.0002], null, () => m.cyl(0.0172, 0.0012, 26, 0));
    m.use(COMP_NITRIDE);
    m.at([0, BORE, front - 0.0010], null, () => m.pipe(0.0172, 0.0134, 0.0030, 26));

    for (const [name, base, dark] of [['Dark', POLY_BODY, POLY_DARK], ['Green', SAGE, SAGE_DARK]] as const) {
      m.part(`forend${barrel}${name}`, [0, 0, 0], () => {
        m.use(base);
        // The palm: a deep tub with rolled corners.
        m.at([0, 0, mid], null, () => m.front(poly([
          [-0.0150, 0.0090, 0.004], [0.0150, 0.0090, 0.004], [0.0222, 0.0180, 0.007], [0.0236, 0.0320, 0.006], [0.0236, 0.0462], [-0.0236, 0.0462], [-0.0236, 0.0320, 0.006], [-0.0222, 0.0180, 0.007],
        ], 0.001, 4), len, { bevel: 0.0034, smooth: 45 }));
        // The band of vents.
        m.side(poly([[back, 0.0448], [back, 0.0640], [front, 0.0640], [front, 0.0448]], 0.0006), 0.0472, {
          bevel: 0.0014, smooth: 45, holes: vents.map(([a, b]) => slot(a + VENT_R, 0.0543, b - VENT_R, 0.0543, VENT_R, 7)),
        });
        // The crown, drawn in over the cocking tube to a flat top.
        m.at([0, 0, mid], null, () => m.front(poly([
          [-0.0236, 0.0628], [0.0236, 0.0628], [0.0222, 0.0668, 0.003], [0.0162, 0.0790, 0.006], [0.0122, 0.0858, 0.003], [-0.0122, 0.0858, 0.003], [-0.0162, 0.0790, 0.006], [-0.0222, 0.0668, 0.003],
        ], 0.001, 4), len, { bevel: 0.0030, smooth: 45 }));
        m.use(dark);
        // A shallow step along the crown, grained palm panels, and ribs under the hand.
        m.at([0, 0.0856, mid], null, () => m.box(0.0148, 0.0014, len - 0.020, 0.0005));
        m.mirror(() => {
          m.use({ ...dark, rough: 0.86, kind: F.polymerStipple.kind });
          m.at([0.0232, 0, 0], null, () => m.side(poly([[back - 0.014, 0.0235], [back - 0.014, 0.0405], [front + 0.018, 0.0405], [front + 0.024, 0.0235]], 0.004), 0.0014, { bevel: 0.0005, smooth: 45 }));
        });
        m.use(dark);
        const ribs = Math.floor((len - 0.050) / 0.0135);
        for (let i = 0; i < ribs; i++) m.at([0, 0.0094, back - 0.030 - i * 0.0135], null, () => m.box(0.0270, 0.0026, 0.0062, 0.0010));
      });
    }
  });
}
