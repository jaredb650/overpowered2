/**
 * What turns the Harrow into other guns (owner, 2026-12-27): the 9 mm conversion's dark stepped receiver on a slim magazine well
 * with its curved steel magazines (`receiver9`, `mag*9`); the 5.56 conversion's moulded black polymer receiver with its clear ones
 * (`receiver556`, `mag*556`); and the vented forend, a tall creased polymer handguard in a length for each barrel (`ventedForend`).
 * Every receiver keeps the Harrow's stations: the deck the handle or rail stands on, the port the bolt runs in, the collar the
 * handguards meet, the cap the stocks meet, the trigger and the well's centre. The slim barrels are models/harrowSlim.ts, the
 * stocks with their own end cap models/harrowStocks.ts.
 */
import type * as THREE from 'three';
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { poly, rect, slot, type V2 } from '../kit/shapes';
import { rivet } from '../kit/details';
import { Solid } from '../kit/solid';
import {
  BORE, CHARGE_REST_Z, CHARGE_TRAVEL, LONG_CHARGE_SHIFT, MAG_Z, NITRIDE, POLY_BODY, POLY_DARK,
  GUNMETAL, GUNMETAL_DARK, PORT_FRONT, PORT_REAR, REC_DECK_Y, REC_FRONT, REC_REAR, SAGE, SAGE_DARK, SHORT_CHARGE_SHIFT, STEEL_BRIGHT, TUBE_Y, cockingTube,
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

/**
 * A conversion's end cap: the receiver's own outline `full` drawn down in one curve to the neck every stock starts from, a rounded
 * upright just proud of it. The underside comes down first, inside the trigger housing, so what shows behind it is a closed collar.
 */
function rearCap(m: Mesher, body: Finish, full: readonly V2[]): void {
  m.use(body);
  const lo = Math.min(...full.map(p => p[1]));
  const hi = Math.max(...full.map(p => p[1]));
  const ring = (k: number, z: number): V3[] => full.map(([x, y]): V3 => {
    const h = (y - lo) / (hi - lo);
    const half = 0.0193 * (0.70 + 0.30 * (1 - Math.abs(2 * h - 1) ** 6));
    const ky = Math.max(k, (1 - h) ** 0.5 * Math.min(1, k * 5));
    return [x + (Math.sign(x) * half - x) * ky, y + (-0.0034 + 0.0668 * h - y) * ky, z];
  });
  m.loft([ring(0, REC_REAR - 0.004), ...Array.from({ length: 12 }, (_, i) => {
    const t = i / 11;
    return ring(t * t * (3 - 2 * t), REC_REAR + 0.002 + 0.030 * t);
  }), ring(1, REC_REAR + 0.036)], { capStart: true, capEnd: true });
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
 * The 9 mm receiver (`recv9`): a dark pressed-steel body as tall as the handguard before it, stepped in three: a narrow rounded
 * top the handle or the rail stands on, a rounded ledge with a long channel down each flank, a flat lower wall. A short well with
 * an embossed panel tight against a one-piece black trigger housing, two pins between them.
 */
export function receiver9(m: Mesher): void {
  m.part('recv9', [0, 0, 0], () => {
    const right: V2[] = [
      [0.0150, 0.0140], [0.0180, 0.0150], [0.0190, 0.0170], [0.0192, 0.0330],
      [0.0206, 0.0344], [0.0213, 0.0362], [0.0213, 0.0420], [0.0206, 0.0440], [0.0188, 0.0456],
      [0.0184, 0.0560], [0.0177, 0.0620], [0.0162, 0.0678], [0.0140, 0.0722], [0.0112, 0.0748], [0.0090, REC_DECK_Y],
    ];
    upper(m, GUNMETAL, right, 40, 0.0009);
    const full = whole(right);
    m.part('cap9', [0, 0, 0], () => {
      rearCap(m, GUNMETAL_DARK, full);
      m.mirror(() => pin(m, 0.0196, 0.0230, REC_REAR + 0.014, 0.0030));
    });

    m.mirror(() => {
      // The channel along the ledge, and the seam over it.
      m.use(F.black);
      m.at([0.0210, 0.0391, 0.0060], null, () => m.box(0.0014, 0.0030, 0.2300, 0.0004));
      // The front sheet, wrapped round and welded where the handguard starts.
      m.use(GUNMETAL_DARK);
      m.at([0.0190, 0, 0], null, () => m.side(poly([[REC_FRONT + 0.001, 0.0165], [REC_FRONT + 0.001, 0.0322], [-0.1185, 0.0322], [-0.1135, 0.0165]], 0.002), 0.0020, { bevel: 0.0007, smooth: 45 }));
      pin(m, 0.0200, 0.0245, -0.1330, 0.0028);
      for (const z of [-0.1290, 0.0140, 0.0800]) m.at([0.0180, 0.0560, z], [0, Math.PI / 2, 0], () => rivet(m, 0.0016, GUNMETAL));
    });
    // The port's rolled lips.
    m.use(GUNMETAL_DARK);
    m.at([0.0184, 0.0616, PORT_MID], [0, 0, 0.12], () => m.box(0.0022, 0.0018, PORT_REAR - PORT_FRONT + 0.006, 0.0006));
    // The front end, stepped in to sit inside the handguard.
    m.at([0, 0, REC_FRONT - 0.0040], null, () => m.front(full.map(([x, y]): V2 => [x * 0.93, 0.045 + (y - 0.045) * 0.94]), 0.0090, { bevel: 0.0010, smooth: 40 }));

    // The well: short, raked a little forward, drawn in from the receiver's width, its panel embossed, a rolled lip at the mouth.
    m.use(GUNMETAL);
    m.at([0, 0, -0.0862], null, () => m.front(poly([[-0.0188, 0.0165], [-0.0148, 0.0070], [0.0148, 0.0070], [0.0188, 0.0165]], 0.0012), 0.0590, { bevel: 0.0016, smooth: 45 }));
    m.side(poly([[-0.0570, 0.0165], [-0.0585, -0.0255, 0.002], [-0.1090, -0.0200, 0.003], [-0.1150, 0.0060, 0.006], [-0.1156, 0.0165]], 0.0015), 0.0292, { bevel: 0.0024, smooth: 45 });
    const panel = (k: number): V2[] => poly([[-0.0845 + 0.0205 * k, 0.0030 + 0.0095 * k], [-0.0845 + 0.0190 * k, 0.0030 - 0.0150 * k], [-0.0845 - 0.0175 * k, 0.0030 - 0.0115 * k], [-0.0845 - 0.0235 * k, 0.0030 + 0.0095 * k]], 0.0022);
    m.mirror(() => m.at([0.0147, 0, 0], null, () => m.side(panel(1), 0.0022, { bevel: 0.0009, smooth: 45, holes: [panel(0.76)] })));
    m.use(GUNMETAL_DARK);
    m.at([0, -0.0222, -0.0838], [-0.108, 0, 0], () => m.top(rect(-0.0160, -0.0268, 0.0160, 0.0268, 0.003), 0.0046, { bevel: 0.0014, holes: [rect(-0.0122, -0.0196, 0.0122, 0.0196, 0.002)] }));
    m.at([0, -0.0170, -0.0535], [0.12, 0, 0], () => m.side(poly([[0.0026, 0.012], [0.0044, -0.012, 0.002], [-0.0022, -0.013, 0.002], [-0.0030, 0.012]], 0.0010), 0.0165, { bevel: 0.0011 }));

    // The trigger housing: one deep black moulding, tight on the well and running out under the end cap.
    m.use(POLY_BODY);
    m.side(poly([
      [REC_REAR + 0.016, 0.0205, 0.002], [REC_REAR + 0.016, 0.0030, 0.004], [REC_REAR - 0.002, -0.0092, 0.007], [0.022, -0.0092, 0.004], [-0.0470, -0.0092, 0.005], [-0.0572, 0.0000, 0.004], [-0.0572, 0.0205, 0.002],
    ], 0.0015), 0.0404, { bevel: 0.0036, smooth: 45 });
    guard(m, POLY_BODY, 0.0138);
    m.mirror(() => {
      m.use(POLY_DARK);
      m.at([0.0201, 0, 0], null, () => m.side(poly([[0.0520, -0.0030], [0.1180, -0.0030], [0.1240, 0.0060], [0.1240, 0.0140], [0.0520, 0.0140]], 0.003), 0.0012, { bevel: 0.0004 }));
      pin(m, 0.0206, 0.0140, -0.0490, 0.0036);
      pin(m, 0.0206, 0.0015, -0.0465, 0.0036);
      pin(m, 0.0206, 0.0130, 0.1320, 0.0034);
    });
    // The selector: a steel lever on a round boss, over three marks (white, red, red).
    for (const s of [-1, 1]) {
      m.use(GUNMETAL);
      m.at([s * 0.0210, 0.0085, 0.030], [0, Math.PI / 2, 0], () => m.cyl(0.0064, 0.0036, 20, 0.0009));
      m.at([s * 0.0230, 0.0070, 0.0195], [0.20, 0, 0], () => m.side(poly([[0.0100, -0.0034], [0.0100, 0.0034], [-0.0120, 0.0024, 0.002], [-0.0120, -0.0024, 0.002]], 0.0008), 0.0030, { bevel: 0.0009 }));
      ([[0.0162, 0.0165, MARK_WHITE], [0.0110, 0.0125, MARK_RED], [-0.0010, 0.0135, MARK_RED]] as const).forEach(([y, z, f]) => {
        m.use(f);
        m.at([s * 0.0203, y, z], null, () => m.side(poly([[-0.0014, -0.0010], [0.0010, -0.0010], [0.0020, 0], [0.0010, 0.0010], [-0.0014, 0.0010]], 0.0003), 0.0006, { bevel: 0 }));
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
    m.part('cap556', [0, 0, 0], () => rearCap(m, POLY_BODY, full));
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
    m.use(GUNMETAL);
    m.side(strip(K9, foot, 0.0178, -0.0178), 0.0228, { bevel: 0.0024, smooth: 40 });
    m.use(GUNMETAL_DARK);
    m.mirror(() => {
      for (const dz of [-0.0085, 0.0085]) {
        const path: V3[] = [];
        for (let i = 0; i <= 6; i++) { const [z, y] = beside(-0.030 + ((foot + 0.012 + 0.030) * i) / 6, K9, dz); path.push([0.0112, y, z]); }
        m.tube(path, 0.0019, { seg: 8, samples: 14 });
      }
    });
    m.at([0, foot - 0.0005, lean(foot, K9)], [rake(foot, K9), 0, 0], () => {
      m.use(GUNMETAL_DARK);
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
    m.use(GUNMETAL_DARK);
    m.side(poly([[0.0285, 0.010], [0.0335, -0.0115, 0.003], [-0.0335, -0.0115, 0.003], [-0.0285, 0.010]], 0.0018), 0.0385, { bevel: 0.0030, smooth: 45 });
    m.use(F.black);
    m.at([0, -0.0108, 0], null, () => m.box(0.0262, 0.0020, 0.045, 0.0005));
    m.mirror(() => pin(m, 0.0194, 0, 0.016, 0.0022));
  }));
}

type Barrel = 'Std' | 'Short' | 'Long';
/** Where each length's foot ends (its raked face runs up and back from there), and how far its cocking handle is moved. */
const FOREND: Readonly<Record<Barrel, { foot: number; shift: number }>> = {
  Short: { foot: -0.4320, shift: SHORT_CHARGE_SHIFT }, Std: { foot: -0.4700, shift: 0 }, Long: { foot: -0.6100, shift: LONG_CHARGE_SHIFT },
};
/** Its section, half widths and heights: the foot, the chamfer above it, the crease along the flank, the roof. */
interface Section { foot: number; footY: number; side: number; sideY: number; crease: number; roof: number }
const SECTIONS: Readonly<Record<'762' | '9', Section>> = {
  762: { foot: 0.0132, footY: 0.0085, side: 0.0208, sideY: 0.0162, crease: 0.0232, roof: 0.0146 },
  9: { foot: 0.0104, footY: 0.0135, side: 0.0166, sideY: 0.0200, crease: 0.0186, roof: 0.0128 },
};
const CREASE_Y = 0.0430;
const ROOF_Y = 0.0852;
/** The front face's lean: metres back for each metre up. */
const FACE_RAKE = 0.27;

/**
 * The vented forend (`harrowForend`) for one barrel, in the full size and the 9 mm's (`forend<Barrel>762`, `forend<Barrel>9`): a
 * tall flat-sided polymer handguard, its flanks creased along the middle and leaning in above to a flat roof, a row of small slots
 * just under the roof, a raked front face with only the barrel coming out of it, a foot rail along the bottom, and a seam that
 * runs back over the receiver. It swallows the cocking tube and the front collar whole; the sights stand on its roof. On the left
 * the upper flank is cut open along the handle's travel, so the handle lies folded inside it (harrow.ts `foldHandle`) and the
 * reload's hand has it where it always was.
 */
export function ventedForend(m: Mesher, barrel: Barrel): void {
  m.part(`forend${barrel}`, [0, 0, 0], () => {
    for (const size of ['762', '9'] as const) m.part(`forend${barrel}${size}`, [0, 0, 0], () => forendBody(m, barrel, size));
  });
}

function forendBody(m: Mesher, barrel: Barrel, size: '762' | '9'): void {
  const { foot, shift } = FOREND[barrel];
  const s = SECTIONS[size];
  const back = REC_FRONT - 0.0085;
  /** The front face at height `y`. */
  const face = (y: number): number => foot + (y - s.footY) * FACE_RAKE;
  const lean = Math.atan2(s.crease - s.roof, ROOF_Y - CREASE_Y);
  const slant = Math.hypot(s.crease - s.roof, ROOF_Y - CREASE_Y);
  const up = (y: number): number => ((y - CREASE_Y) / (ROOF_Y - CREASE_Y)) * slant;
  const rest = CHARGE_REST_Z + shift;
  const open: [number, number] = [rest - 0.032, rest + CHARGE_TRAVEL + 0.014];

  // Inside: the cocking tube in its opening, a dark core so nothing shows clean through, the barrel out of the front.
  cockingTube(m, face(ROOF_Y) + 0.016, rest + CHARGE_TRAVEL, GUNMETAL, GUNMETAL_DARK);
  m.use(F.black);
  m.at([0, 0.0545, (back + face(ROOF_Y)) / 2 + 0.006], null, () => m.box(0.0176, 0.0230, back - face(ROOF_Y) - 0.020, 0.0005));
  const mouth = Math.atan(FACE_RAKE);
  m.at([0, BORE, face(BORE) - 0.0002], [mouth, 0, 0], () => m.cyl(size === '9' ? 0.0118 : 0.0142, 0.0016, 28, 0));

  for (const [name, base, dark] of [['Dark', POLY_BODY, POLY_DARK], ['Green', SAGE, SAGE_DARK]] as const) {
    m.part(`forend${barrel}${size}${name}`, [0, 0, 0], () => {
      const ring = (pts: readonly V2[], z: (y: number) => number): V3[] => pts.map(([x, y]): V3 => [x, y, z(y)]);
      // Below the crease: the foot, a chamfer, the flat flank.
      const lower: V2[] = [[-s.foot, s.footY], [s.foot, s.footY], [s.side, s.sideY], [s.crease, CREASE_Y], [-s.crease, CREASE_Y], [-s.side, s.sideY]];
      const f0 = ring(lower, face), b0 = ring(lower, () => back);
      new Solid().band(f0, b0).face(f0, [0, 0, -1]).face(b0, [0, 0, 1]).build(m, base, 0.0014);
      // Above it: a bulkhead at each end, the two leaning flanks with their slots, the roof.
      const upperEnd = (z0: (y: number) => number, z1: (y: number) => number): void => {
        const e: V2[] = [[-s.crease, CREASE_Y - 0.001], [s.crease, CREASE_Y - 0.001], [s.roof, ROOF_Y], [-s.roof, ROOF_Y]];
        const a = ring(e, z0), b = ring(e, z1);
        new Solid().band(a, b).face(a, [0, 0, -1]).face(b, [0, 0, 1]).build(m, base, 0.0014);
      };
      upperEnd(face, y => face(y) + 0.0085);
      upperEnd(() => back - 0.0065, () => back);
      m.use(base);
      // One opening of a flank: from its back end to its front end, how high it sits and its half height.
      type Opening = readonly [from: number, to: number, y: number, r: number];
      const flank = (openings: readonly Opening[]): void => {
        const t = 0.0034;
        const sorted = [...openings].sort((a, b) => b[0] - a[0]);
        // A bay to each opening, meeting halfway between them. Earcut fills the far ones in when one panel holds a long row of
        // slots on one line, so no panel holds more than one.
        const cuts = [back, ...sorted.slice(1).map((o, k) => (sorted[k]![1] + o[0]) / 2)];
        m.at([s.crease - (t / 2) * Math.cos(lean), CREASE_Y - (t / 2) * Math.sin(lean), 0], [0, 0, lean], () => sorted.forEach(([from, to, y, r], k) => {
          const z0 = cuts[k]!;
          const last = k === sorted.length - 1;
          const zTop = last ? face(ROOF_Y) : cuts[k + 1]!, zLow = last ? face(CREASE_Y) : cuts[k + 1]!;
          m.side([[z0, 0], [z0, slant], [zTop, slant], [zLow, 0]], t, { bevel: 0, holes: [slot(from - r, up(y), to + r, up(y), r, 7)] });
          // The opening's lip, a hair proud, so it reads as moulded and not punched.
          m.at([t / 2, 0, 0], null, () => m.side(slot(from - r, up(y), to + r, up(y), r + 0.0011, 7), 0.0008, { bevel: 0.0003, smooth: 60, holes: [slot(from - r, up(y), to + r, up(y), r, 7)] }));
        }));
      };
      const vents = 0.0745;
      const row = (from: number, to: number): Opening[] => {
        const out: Opening[] = [];
        const L = 0.0240, PITCH = 0.0335;
        const n = Math.floor((from - to + PITCH - L) / PITCH);
        const pad = (from - to - (n * PITCH - (PITCH - L))) / 2;
        for (let i = 0; i < n; i++) out.push([from - pad - i * PITCH, from - pad - i * PITCH - L, vents, 0.0034]);
        return out;
      };
      flank(row(back - 0.020, face(vents) + 0.014));
      m.reflected(() => flank([
        // Behind the opening only where there is room for a pair.
        ...(back - open[1] > 0.07 ? row(back - 0.010, open[1] + 0.006) : []), [open[1], open[0], TUBE_Y, 0.0072], ...row(open[0] - 0.006, face(vents) + 0.014),
      ]));
      const top = (back + face(ROOF_Y)) / 2;
      m.at([0, ROOF_Y - 0.0011, top], null, () => m.box(s.roof * 2 + 0.0008, 0.0034, back - face(ROOF_Y) - 0.0004, 0.0012));

      // The foot rail with its long groove and the notch at its front; a line under the crease.
      m.use(dark);
      const len = back - foot;
      m.mirror(() => {
        m.at([s.foot + (s.side - s.foot) * 0.60, s.footY + (s.sideY - s.footY) * 0.60, foot + len / 2 + 0.006], [0, 0, 0.80], () => m.box(0.0030, 0.0016, len - 0.040, 0.0005));
        m.at([s.crease - 0.0004, CREASE_Y - 0.0030, foot + len / 2 + 0.004], [0, 0, -0.08], () => m.box(0.0014, 0.0011, len - 0.022, 0.0003));
      });
      m.at([0, s.footY - 0.0004, foot + len / 2 + 0.002], null, () => m.box(s.foot * 1.15, 0.0024, len - 0.034, 0.0009));
      m.use(base);
      for (const z of [foot + 0.012, back - 0.012]) m.at([0, s.footY - 0.0012, z], null, () => m.box(s.foot * 1.5, 0.0042, 0.0120, 0.0013));
      // The seam over the receiver: each flank runs back at a slant, and a wedge under the trunnion closes the belly.
      m.mirror(() => m.at([Math.max(s.crease, size === '9' ? 0.0196 : 0.0238) + 0.0003, 0, 0], null, () => m.side(poly([
        [back - 0.004, s.sideY], [back - 0.004, 0.0620], [back + 0.004, 0.0620, 0.002], [back + 0.033, s.sideY + 0.004, 0.003], [back + 0.031, s.sideY],
      ], 0.0010), 0.0030, { bevel: 0.0011, smooth: 45 })));
      m.side(poly([[back - 0.004, s.footY + 0.001], [back - 0.004, 0.0300], [back + 0.030, 0.0300], [back + 0.030, s.sideY + 0.003, 0.004], [back + 0.012, s.footY + 0.001, 0.006]], 0.0010), s.side * 2 + 0.002, { bevel: 0.0022, smooth: 45 });
    });
  }
}
