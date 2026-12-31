/**
 * The AUGER's glass, both on the middle of the gun. As issued: a gunner's reflector (`reflector`), a lamp under a leaning pane that hangs
 * an amber ring and cross in front of the eye with the whole view still open round it. The shop's telescope (`scope`) takes its place: a
 * long tank gunner's tube in a cast saddle, wrapped in hide, brass drums, a rubber bellows for the eye. It goes up to a full picture
 * (ui/hud/augerScope.ts).
 */
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { circle, poly, rect } from '../kit/shapes';
import { hexX, knurl, screwX } from '../kit/details';
import type { ModLook } from '../def';
import {
  AX_LEFT, AX_RIGHT, AX_UP, BLACK, BRASS, BRASS_OLD, COAT, COAT_DARK, DECK, LEATHER, LEATHER_DARK, MARK_Y, MARK_Z, OXIDE, OXIDE_DEEP, SCOPE_Y, STEEL_RAW, THREAD, rounded,
} from './augerParts';

const LENS: Finish = { color: 0x17222a, rough: 0.06, metal: 0.92, wear: 0 };
const AMBER_LENS: Finish = { color: 0x5a3310, rough: 0.10, metal: 0.6, wear: 0 };
const BED = DECK + 0.0070;
/** The pane leans 40 degrees: its top at the eye. */
const LEAN = 0.70;

export const SIGHT_GLOWS = { mark: [0xffa02a, 7], lamp: [0xff8a1a, 1.6] } as const;

export function reflector(m: Mesher): void {
  m.part('reflector', [0, 0, MARK_Z], () => {
    // The clamp on the deck, and the cast body on it.
    m.use(OXIDE);
    m.at([0, BED + 0.0010, 0], null, () => m.box(0.0360, 0.0100, 0.0540, 0.0016, 0.0030));
    m.mirror(() => hexX(m, 0.0182, BED + 0.0010, 0.0140, 1, 0.0042, STEEL_RAW));
    m.use(COAT);
    m.side(poly([[0.0290, BED + 0.0040], [0.0290, BED + 0.0110, 0.003], [0.0200, BED + 0.0150, 0.003], [-0.0220, BED + 0.0150, 0.003], [-0.0420, BED + 0.0110, 0.005], [-0.0420, BED + 0.0010, 0.004], [-0.0250, BED + 0.0040]], 0.002, 4), 0.0330, { bevel: 0.0024, smooth: 45 });
    // The lamp's housing out of the front, its brass cap; the dimmer on the left.
    m.at([0, BED + 0.0030, -0.0500], null, () => {
      m.use(OXIDE);
      m.cyl(0.0096, 0.0200, 18, 0.0014);
      m.at([0, 0, -0.0130], null, () => knurl(m, 0.0104, 0.0080, BRASS_OLD, 18, 0.0009));
      m.use(BRASS);
      m.at([0, 0, -0.0170], null, () => m.cyl(0.0092, 0.0020, 18, 0.0008));
    });
    m.at([-0.0200, BED + 0.0090, 0.0100], AX_LEFT, () => { knurl(m, 0.0076, 0.0060, BRASS_OLD, 16, 0.0009); m.use(BRASS); m.at([0, 0, 0.0034], null, () => m.cyl(0.0066, 0.0014, 16, 0.0005)); });
    m.use(OXIDE_DEEP);
    m.tube([[0.0110, BED + 0.0060, -0.0420], [0.0190, BED + 0.0020, -0.0560], [0.0170, BED - 0.0030, -0.0720], [0.0120, BED - 0.0060, -0.0800]] as V3[], 0.0024, { seg: 8 });
    // The lens the ring comes up out of, lit from under.
    m.at([0, BED + 0.0150, -0.0040], AX_UP, () => {
      m.use(OXIDE);
      m.lathe([[0.0132, -0.0020, 0], [0.0156, -0.0010], [0.0156, 0.0032], [0.0138, 0.0036], [0.0132, 0.0010, 0]], 22, { chamfer: 0.0006 });
      m.use(AMBER_LENS);
      m.at([0, 0, 0.0004], null, () => m.cyl(0.0132, 0.0008, 20, 0));
      m.glow('lamp', () => m.at([0, 0, 0.0010], null, () => { m.pipe(0.0092, 0.0084, 0.0003, 20); m.cyl(0.0012, 0.0003, 12, 0); }));
    });
    // Two thin arms and the pane between them.
    m.mirror(() => {
      m.use(OXIDE);
      m.at([0.0212, 0, 0], null, () => m.side(poly([[0.0120, BED + 0.0060, 0.002], [0.0060, BED + 0.0180, 0.004], [0.0100, MARK_Y + 0.0130, 0.003], [0.0050, MARK_Y + 0.0160, 0.003], [-0.0170, BED + 0.0230, 0.004], [-0.0200, BED + 0.0060, 0.002]], 0.002, 4), 0.0018, { bevel: 0.0005, holes: [poly([[0.0010, MARK_Y - 0.0080, 0.002], [0.0020, MARK_Y + 0.0010, 0.002], [-0.0090, BED + 0.0250, 0.002], [-0.0030, BED + 0.0240, 0.002]], 0.0015, 3)] }));
      screwX(m, 0.0222, MARK_Y + 0.0110, 0.0060, 1, 0.0022, STEEL_RAW);
      screwX(m, 0.0222, BED + 0.0090, -0.0060, 1, 0.0026, STEEL_RAW);
    });
    m.at([0, MARK_Y - 0.0010, -0.0030], [LEAN, 0, 0], () => {
      m.use(OXIDE_DEEP);
      m.front(rect(-0.0206, -0.0250, 0.0206, 0.0230, 0.0050, 4), 0.0022, { bevel: 0.0005, holes: [rect(-0.0190, -0.0234, 0.0190, 0.0214, 0.0038, 4)] });
      m.sightGlass(() => m.front(rect(-0.0190, -0.0234, 0.0190, 0.0214, 0.0038, 4), 0.0008, { bevel: 0 }));
    });
    // What hangs in it: a thin ring, four long ticks, a point.
    m.glow('mark', () => m.at([0, MARK_Y, 0], null, () => {
      m.pipe(0.01120, 0.01078, 0.00012, 56);
      for (const s of [-1, 1]) {
        m.at([s * 0.01320, 0, 0], null, () => m.box(0.0044, 0.00040, 0.00012, 0));
        m.at([s * 0.00700, 0, 0], null, () => m.box(0.0030, 0.00032, 0.00012, 0));
      }
      m.at([0, -0.01320, 0], null, () => m.box(0.00040, 0.0044, 0.00012, 0));
      m.at([0, -0.00660, 0], null, () => m.box(0.00032, 0.0038, 0.00012, 0));
      m.cyl(0.00058, 0.00012, 14, 0);
    }));
  });
}

/** What the reflector gives the rig: the point, level, and how far off the eye sits. */
export const REFLECTOR_AIM: Pick<ModLook, 'sight' | 'relief'> = { sight: [0, MARK_Y, MARK_Z], relief: 0.30 };

/** Where the eye sits behind the telescope's bellows. */
export const SCOPE_EYE: V3 = [0, SCOPE_Y, 0.1360];

export function telescope(m: Mesher): void {
  m.part('scope', [0, 0, 0], () => {
    const R = 0.0200, y = SCOPE_Y;
    // The saddle: one casting, bolted to the deck, with a split ring at each end.
    m.use(COAT);
    m.side(poly([[0.0660, BED - 0.0040, 0.002], [0.0660, y - 0.0230, 0.004], [0.0420, y - 0.0230, 0.004], [0.0300, BED + 0.0130, 0.010], [-0.0760, BED + 0.0130, 0.010], [-0.0880, y - 0.0230, 0.004], [-0.1120, y - 0.0230, 0.004], [-0.1120, BED - 0.0040, 0.002]], 0.003, 5), 0.0300, { bevel: 0.0024 });
    m.mirror(() => { for (const z of [0.0540, -0.0230, -0.1000]) hexX(m, 0.0150, BED + 0.0040, z, 1, 0.0044, STEEL_RAW); });
    for (const z of [0.0540, -0.1000]) {
      m.use(OXIDE);
      m.at([0, y, z], null, () => m.lathe([[R, 0.0110, 0], [R + 0.0048, 0.0110], [R + 0.0048, -0.0110], [R, -0.0110, 0]], 24, { chamfer: 0.0012 }));
      m.mirror(() => {
        m.at([R + 0.0040, y, z], null, () => m.box(0.0100, 0.0110, 0.0200, 0.0014, 0.0020));
        m.use(STEEL_RAW);
        for (const dz of [-0.0055, 0.0055]) m.at([R + 0.0052, y + 0.0062, z + dz], AX_UP, () => m.cyl(0.0024, 0.0022, 6, 0.0005));
        m.use(OXIDE);
      });
    }
    m.at([0, y, 0], null, () => {
      m.use(OXIDE);
      m.lathe([[R, 0.0860, 0], [R, -0.1500, 0]], 26);
      // Hide round the tube between the rings and the drums, stitched along the bottom of its left side.
      m.use(LEATHER);
      m.lathe([[R, 0.0400, 0], [R + 0.0018, 0.0390], [R + 0.0018, 0.0020], [R, 0.0010, 0]], 24, { chamfer: 0.0012 });
      m.lathe([[R, -0.0480, 0], [R + 0.0018, -0.0490], [R + 0.0018, -0.0860], [R, -0.0870, 0]], 24, { chamfer: 0.0012 });
      m.use(THREAD);
      for (const [a, b] of [[0.0060, 0.0360], [-0.0820, -0.0530]] as const) for (let z = a; z < b; z += 0.0060) m.at([Math.cos(2.6) * (R + 0.0020), Math.sin(2.6) * (R + 0.0020), z], [0, 0, 2.6], () => m.box(0.0008, 0.0034, 0.0010, 0));
      // The drums: range on top, line on the right, brass over black, a pointer for each.
      m.use(OXIDE);
      m.at([0, 0, -0.0240], null, () => m.front(rounded([[0.0140, -0.0230, 0.005], [0.0244, -0.0130, 0.005], [0.0244, 0.0140, 0.005], [0.0130, 0.0244, 0.005]]), 0.0460, { bevel: 0.0024, smooth: 45 }));
      const drum = (at: V3, rot: V3, r: number, h: number): void => m.at(at, rot, () => {
        m.use(OXIDE_DEEP);
        m.at([0, 0, h * 0.18], null, () => m.cyl(r * 0.9, h * 0.36, 20, 0.0008));
        m.use(BRASS);
        m.at([0, 0, h * 0.52], null, () => m.cyl(r, h * 0.40, 24, 0.0008));
        m.use(BLACK);
        for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; m.at([Math.cos(a) * r, Math.sin(a) * r, h * (i % 3 ? 0.44 : 0.50)], [0, 0, a], () => m.box(0.0006, 0.0007, h * (i % 3 ? 0.12 : 0.24), 0)); }
        m.at([0, 0, h * 0.86], null, () => knurl(m, r * 0.86, h * 0.24, OXIDE_DEEP, 18, 0.0010));
        m.use(OXIDE);
        m.at([0, 0, h * 0.99], null, () => m.cyl(r * 0.80, h * 0.06, 18, 0.0006));
      });
      drum([0, 0.0236, -0.0240], AX_UP, 0.0160, 0.0240);
      drum([0.0236, 0, -0.0240], AX_RIGHT, 0.0130, 0.0180);
      m.at([-0.0240, 0, -0.0240], AX_LEFT, () => { m.use(BRASS_OLD); m.cyl(0.0100, 0.0050, 18, 0.0010); m.use(OXIDE); m.cyl(0.0060, 0.0090, 6, 0.0010); });
    });
    // The front bell, cut back under, its glass deep in it, a leather cap hanging open under a strap.
    const ringAt = (z: number, rr: number, cut = 0): V3[] => Array.from({ length: 40 }, (_, i): V3 => { const a = (i / 40) * Math.PI * 2; return [Math.cos(a) * rr, y + Math.sin(a) * rr, z - cut * Math.sin(a)]; });
    m.use(COAT);
    m.loft([ringAt(-0.2700, 0.0338, 0.0100), ringAt(-0.2690, 0.0350, 0.0100), ringAt(-0.2140, 0.0350, 0.0020), ringAt(-0.1980, 0.0338), ringAt(-0.1560, R + 0.0014), ringAt(-0.1500, R)], { edge: (_, j) => (j <= 1 ? 1 : 0) });
    m.use(BLACK);
    m.loft([ringAt(-0.2696, 0.0334, 0.0100), ringAt(-0.2300, 0.0318)], { flip: true });
    m.use(LENS);
    m.at([0, y, -0.2304], null, () => m.lathe([[0, -0.0080, 0], [0.0170, -0.0060, 0], [0.0320, 0, 0]], 26));
    m.use(OXIDE_DEEP);
    for (const z of [-0.2120, -0.2050]) m.at([0, y, z], null, () => m.cyl(0.0358, 0.0030, 28, 0.0008));
    // The eyepiece: a focus ring, and a bellows of five folds.
    m.at([0, y, 0], null, () => {
      m.use(OXIDE);
      m.lathe([[0.0200, 0.0990, 0], [0.0236, 0.0980], [0.0236, 0.0800], [0.0196, 0.0740, 0]], 26, { chamfer: 0.0012 });
      m.at([0, 0, 0.0890], null, () => knurl(m, 0.0244, 0.0110, BRASS_OLD, 24, 0.0011));
      m.use(F.rubber);
      m.lathe([
        [0.0180, 0.1310, 0], [0.0262, 0.1340, 0], [0.0276, 0.1326, 0], [0.0252, 0.1260, 0], [0.0266, 0.1225, 0], [0.0236, 0.1185, 0], [0.0252, 0.1150, 0], [0.0224, 0.1110, 0],
        [0.0238, 0.1075, 0], [0.0214, 0.1035, 0], [0.0226, 0.1005, 0], [0.0206, 0.0980, 0],
      ], 28, { chamfer: 0, smooth: 20 });
      m.use(BLACK);
      m.at([0, 0, 0.1200], null, () => m.pipe(0.0190, 0.0172, 0.0220, 24));
      m.use(LENS);
      m.at([0, 0, 0.1120], null, () => m.cyl(0.0176, 0.0010, 24, 0));
    });
    void LEATHER_DARK; void COAT_DARK; void circle;
  });
}

/**
 * The fuze director (mod `augerDirector`): a gunner's rangefinder lying across the gun, a window at each end for its two eyes, a brass
 * fuze wheel under it, and the glass the player looks into behind.
 */
export function director(m: Mesher): void {
  m.part('director', [0, 0, 0], () => {
    const y = SCOPE_Y - 0.0080, z = -0.0520, half = 0.1120;
    m.use(COAT);
    m.side(poly([[0.0260, BED - 0.0040, 0.002], [0.0180, y - 0.0140, 0.006], [-0.1160, y - 0.0140, 0.006], [-0.1240, BED - 0.0040, 0.002]], 0.003, 4), 0.0300, { bevel: 0.0024 });
    m.mirror(() => { for (const at of [0.0060, -0.1040]) hexX(m, 0.0150, BED + 0.0040, at, 1, 0.0044, STEEL_RAW); });
    // The cross tube: hide in the hand's place, a steel collar and a hooded window at each end.
    m.at([0, y, z], AX_RIGHT, () => {
      m.use(OXIDE);
      m.cyl(0.0180, half * 2 - 0.0360, 26, 0.0012);
      m.use(LEATHER);
      for (const at of [0.0570, -0.0570]) m.at([0, 0, at], null, () => m.cyl(0.0196, 0.0420, 26, 0.0014));
      m.use(BRASS_OLD);
      for (const at of [0.0320, -0.0320, 0.0820, -0.0820]) m.at([0, 0, at], null, () => m.cyl(0.0204, 0.0050, 26, 0.0010));
    });
    m.mirror(() => m.at([half - 0.0120, y, z], null, () => {
      m.use(COAT);
      m.front(rounded([[0.0120, -0.0200, 0.005], [0.0180, -0.0120, 0.005], [0.0180, 0.0140, 0.005], [0.0110, 0.0210, 0.005]]), 0.0480, { bevel: 0.0026, smooth: 45 });
      m.use(OXIDE_DEEP);
      m.at([0, 0, -0.0300], null, () => m.pipe(0.0140, 0.0112, 0.0140, 22));
      m.use(LENS);
      m.at([0, 0, -0.0286], null, () => m.cyl(0.0114, 0.0010, 20, 0));
    }));
    // The fuze wheel on the left, numbered in ticks, and the crank handle on it.
    m.at([-0.0260, y - 0.0220, z + 0.0360], AX_LEFT, () => {
      m.use(BRASS);
      m.cyl(0.0190, 0.0080, 28, 0.0014);
      m.use(BLACK);
      for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; m.at([Math.cos(a) * 0.0160, Math.sin(a) * 0.0160, 0.0041], [0, 0, a], () => m.box(i % 5 ? 0.0024 : 0.0048, 0.0007, 0.0004, 0)); }
      m.use(OXIDE);
      m.at([0.0100, 0, 0.0090], null, () => m.cyl(0.0032, 0.0130, 12, 0.0010));
    });
    // The eyepiece.
    m.at([0, SCOPE_Y, 0], null, () => {
      m.use(OXIDE);
      m.lathe([[0.0150, 0.0560, 0], [0.0216, 0.0540], [0.0216, 0.0200], [0.0180, 0.0080], [0.0180, -0.0400], [0.0100, -0.0420, 0]], 28, { chamfer: 0.0012 });
      m.at([0, 0, 0.0380], null, () => knurl(m, 0.0224, 0.0130, BRASS_OLD, 26, 0.0011));
      m.use(F.rubber);
      m.lathe([[0.0180, 0.0860, 0], [0.0262, 0.0890, 0], [0.0274, 0.0874, 0], [0.0246, 0.0780, 0], [0.0254, 0.0720, 0], [0.0222, 0.0640, 0], [0.0230, 0.0600, 0], [0.0206, 0.0550, 0]], 28, { chamfer: 0, smooth: 20 });
      m.use(BLACK);
      m.at([0, 0, 0.0740], null, () => m.pipe(0.0190, 0.0170, 0.0240, 24));
      m.use(LENS);
      m.at([0, 0, 0.0660], null, () => m.cyl(0.0174, 0.0010, 24, 0));
    });
  });
}
