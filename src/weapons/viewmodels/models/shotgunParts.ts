/** Shared shotgun fittings. Local +Z points towards the shooter. */
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { poly, rect, slot } from '../kit/shapes';
import { screwX, screwY } from '../kit/details';
import { LAM_EMIT_Z } from './laser';
import { openReflex } from './optics';

export const BLUE: Finish = { ...F.blued, color: 0x424650, rough: 0.37, metal: 0.78, wear: 0.42 };
export const PARK: Finish = { ...F.parkerized, color: 0x454846, metal: 0.61, rough: 0.49, wear: 0.25 };
export const OIL: Finish = { ...F.walnut, color: 0x804328, rough: 0.37, wear: 0.065 };
export const OXBLOOD: Finish = { ...F.walnut, color: 0x622c20, rough: 0.3, wear: 0.05 };
export const BRONZE: Finish = { ...F.brass, color: 0x996739, rough: 0.39 };
export const DART: Finish = { ...F.white, wear: 0.05 };
export const DRAGON: Finish = { ...F.red, color: 0xff721e, wear: 0.05 };

/** Cross section in mm. Power 1 gives an ellipse. Lower values flatten the
 * sides. Rake moves the toe back and swell puts more wood under the cheek. */
export function section(z: number, half: number, top: number, bottom: number, power = 0.65, rake = 0, swell = 0): V3[] {
  const pts: V3[] = [];
  const signed = (v: number) => Math.abs(v) < 1e-8 ? 0 : Math.sign(v) * Math.abs(v) ** power;
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    const y = signed(Math.sin(a));
    const x = signed(Math.cos(a)) * half * (1 + swell * y);
    pts.push([x / 1000, (top + bottom + y * (top - bottom)) / 2000, (z - rake * y) / 1000]);
  }
  return pts;
}

/** A continuous carved stock from the action socket through the palm swell
 * into the comb. The double has a wider head, slimmer hand and lower comb. */
export function walnut(m: Mesher, double: boolean): void {
  const wood = double ? OXBLOOD : OIL;
  const width = double ? 30 : 21;
  const heel = (z: number, inset = 0) => section(z, 24 - inset, (double ? 19 : 27) - inset, -108 + inset, 0.72, 7, 0.17);
  m.use(wood);
  m.loft([
    section(38, 15, -7, -30), section(47, 18, 14, -47, 0.71, 4),
    section(55, 19, 28, -71, 0.76, 1), section(63, width, 39, -84, 0.66, 0, double ? 0.26 : 0.08),
    section(72, width, 37, -89, 0.69, 0, double ? 0.28 : 0.09),
    section(82, double ? 25 : 21, 31, -89, 0.78, 0, 0.13),
    section(94, 20, 21, -81, 0.86), section(104, 19, 13, -68, 0.91),
    section(116, 18.5, 8, -56, 0.94), section(130, 18, 6, -49, 0.94),
    section(145, 18.5, 7, -48, 0.92), section(157, 19, 12, -50, 0.9),
    section(171, 20, double ? 19 : 23, -53, 0.85), section(185, 21, double ? 22 : 28, -57, 0.82, 0, 0.1),
    section(208, 22, double ? 22 : 29, -64, 0.76, 1, 0.14),
    section(290, 23, double ? 20 : 28, -91, 0.73, 4, 0.17), heel(339), heel(342, 0.5),
  ], { capStart: true });
  m.use(F.blued);
  m.loft([heel(342, 0.5), heel(346)]);
  m.use(double ? BRONZE : F.steelDark);
  m.loft([heel(346), heel(347.5)]);
  m.use(F.rubber);
  m.loft([heel(347.5), heel(351, -0.5), heel(361), heel(364, 1.5), heel(366, 5)], { capEnd: true });
  m.use(F.polymer);
  const centre = double ? -0.0445 : -0.0405;
  for (let i = -6; i <= 6; i++) {
    const w = 0.015 * Math.sqrt(1 - (i / 7) ** 2) * (1 + i * 0.02);
    const y = i * 0.008;
    m.at([0, centre + y, 0.366 - y * 0.107], [0.107, 0, 0], () => m.front(slot(-w, 0, w, 0, 0.0013, 3), 0.0024, { bevel: 0.0005 }));
  }
  m.use(BLUE);
  m.at([0, -0.092, 0.297], [Math.PI / 2 + 0.33, 0, 0], () => m.cyl(0.0055, 0.015, 14, 0.001));
  m.tube([[-0.011, -0.097, 0.296], [0.011, -0.097, 0.296], [0.014, -0.106, 0.301], [-0.014, -0.106, 0.301]],
    0.0015, { closed: true, samples: 20, seg: 7 });
}

/** Concave cheek on the optic shoe, with a pin at each end of the dovetail. */
export function reflex(m: Mesher, y: number, z: number, depth: number, finish: Finish, accent: Finish) {
  m.part('rmrBase', [0, y, z], () => {
    m.use(finish);
    m.front(poly([[-0.014, -depth], [0.014, -depth], [0.016, 0.002], [0.014, 0.0045], [-0.014, 0.0045], [-0.016, 0.002]], 0.001), 0.049, { bevel: 0.0008 });
    m.mirror(() => {
      for (const p of [-0.015, 0.015]) screwX(m, 0.015, 0, p, 1, 0.0024, accent);
    });
  });
  const look = openReflex(m, [0, y + 0.0042, z], { name: 'rmr', scale: 1.18, relief: 0.25, finish, accent });
  return { ...look, also: 'rmrBase' };
}

/** The aperture, stem and optional side guards come off as one assembly. */
export function aperture(m: Mesher, y: number, z: number, rise: number, hole: number, guard?: Finish): void {
  m.part('rearSight', [0, y, z], () => {
    m.use(BLUE);
    m.front(poly([[-0.009, -rise], [0.009, -rise], [0.007, -rise + 0.005], [0.003, -0.0032],
      [-0.003, -0.0032], [-0.007, -rise + 0.005]], 0.0009), 0.012, { bevel: 0.00065 });
    m.use(F.steelDark);
    m.lathe([[hole, 0.0015], [hole + 0.0004, 0.002], [hole + 0.002, 0.002], [hole + 0.0027, 0.0014],
      [hole + 0.0027, -0.002], [hole, -0.002], [hole, 0.0015]], 28, { chamfer: 0.00025 });
    m.mirror(() => screwX(m, 0.006, -rise + 0.004, 0, 1, 0.0025));
    if (guard) {
      m.use(guard);
      m.mirror(() => m.at([0.009, 0, 0], null, () => m.side(poly([[-0.02, -rise - 0.004], [-0.007, -0.002],
        [0.003, 0.003], [0.008, -0.001], [0.012, -rise - 0.004]], 0.003, 2), 0.0032, { bevel: 0.0007 })));
    }
  });
}

/** Identification bands sit proud of the hull and travel with its shell. */
export function loadBand(m: Mesher, finish: Finish): void {
  m.use(finish);
  m.lathe([[0.00958, -0.017], [0.00958, -0.025]], 16);
  m.lathe([[0.00958, -0.027], [0.00958, -0.029]], 16);
  m.at([0, 0, 0.0006], null, () => m.cyl(0.0043, 0.0004, 12, 0));
}

/** Rolled grooves on a locking collar. Keep the ribs part of the surface
 * so the lands catch the light even when viewed almost end-on. */
export function lockingRing(m: Mesher, z: number, radius: number, length: number, teeth = 32): void {
  m.use(F.steelDark);
  m.surface(teeth * 3, 3, (u, v, out) => {
    const a = u * Math.PI * 2;
    const shoulder = v === 0 || v === 1;
    const r = radius - (shoulder ? 0.0018 : Math.round(u * teeth * 3) % 3 === 0 ? 0.00095 : 0);
    const dz = (v < 0.5 ? -1 : 1) * (length / 2 - (shoulder ? 0 : 0.0016));
    out.set(r * Math.cos(a), r * Math.sin(a), z + dz);
  }, { wrapU: true });
}

/** Cylindrical lamp and laser clamped to opposite flats of the barrel band.
 * Both have a recessed lens and a rubber tail switch. */
export function sideMount(m: Mesher, at: V3, laser: boolean): void {
  const side = laser ? 1 : -1;
  const r = laser ? 0.0105 : 0.012;
  m.part(laser ? 'lam' : 'light', at, () => {
    m.use(F.blued);
    m.at([-side * 0.012, 0, 0.013], null, () => m.side(slot(-0.004, 0, 0.009, 0, 0.0075), 0.014, { bevel: 0.001 }));
    m.use(BLUE);
    m.lathe([[0, 0.034], [r - 0.002, 0.034], [r, 0.031], [r, -0.02], [r - 0.002, -0.023]], 24, { chamfer: 0.0006 });
    m.use(F.steelDark);
    m.lathe([[r, 0.023], [r + 0.002, 0.022], [r + 0.002, 0.008], [r, 0.007]], 24, { chamfer: 0.0005 });
    screwX(m, side * (r + 0.0018), 0, 0.015, side, 0.0032, F.blued);
    m.use(F.rubber);
    m.at([0, 0, 0.034], null, () => m.cyl(r - 0.003, 0.004, 18, 0.001));
    if (laser) {
      m.use(F.steelDark);
      m.lathe([[r, -0.012], [0.0116, -0.014], [0.0116, -0.021], [0.008, -0.026],
        [0.008, LAM_EMIT_Z], [0.005, LAM_EMIT_Z], [0.005, -0.034], [0, -0.034]], 24, { chamfer: 0.0005 });
      screwX(m, 0.0103, 0, -0.006, 1, 0.0033);
      screwY(m, 0, 0.0103, -0.006, 0.0033);
      m.glass(() => m.at([0, 0, -0.035], null, () => m.cyl(0.0049, 0.0005, 16, 0)));
      m.glow('laser', () => m.at([0, 0, LAM_EMIT_Z + 0.0004], null, () => m.cyl(0.0013, 0.0004, 12, 0)));
    } else {
      m.use(F.steelDark);
      m.lathe([[r, -0.016], [0.0155, -0.023], [0.0155, -0.04], [0.014, -0.043],
        [0.012, -0.043], [0.012, -0.04]], 28, { chamfer: 0.0005 });
      lockingRing(m, -0.032, 0.0168, 0.012, 24);
      m.use(F.chrome);
      m.lathe([[0.012, -0.04], [0.005, -0.035], [0, -0.035]], 24);
      m.glow('torch', () => m.at([0, 0, -0.036], null, () => m.cyl(0.0045, 0.001, 16, 0)));
      m.glass(() => m.at([0, 0, -0.041], null, () => m.cyl(0.012, 0.0005, 24, 0)));
    }
  });
}
