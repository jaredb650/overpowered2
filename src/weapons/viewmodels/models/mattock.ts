/**
 * MATTOCK. The KS-23M's rolled receiver, moulded furniture and single-rod stock
 * around the game's oversized barrel, magazine and interchangeable loads.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, slot, type V2 } from '../kit/shapes';
import { hexX, knurl, screw, screwX, screwY } from '../kit/details';
import { hold, inOut, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { MATTOCK_GREASE } from '../../mods';
import { EMPTY_RACK, PUMP, RELOAD } from '../../mattock';
import { HANDS } from '../poses';
import { drawCount, pullTrigger } from './common';
import { TORCH } from './light';
import { LAM_EMIT_Z, LASER_GLOW, lamSocket } from './laser';
import { OPTIC_GLOWS, openReflex } from './optics';

/** The barrel's axis over the tube's. */
const BORE = 0.048;
const TUBE = 0;
const BARREL_R = 0.0222;
const BORE_R = 0.0125;
const TUBE_R = 0.0185;
/**
 * Where each barrel ends (the owner, 2026-12-02: three clearly different lengths). The plain barrel runs 0.56 m out of the
 * receiver; the sawn-off is cut back to 0.48 m (the gun's first, shorter barrel); the long barrel runs 0.88 m, half as long
 * again as the plain one, with its choke a short sleeve at the tip.
 */
const MUZZLE = -0.75;
const MUZZLE_SAWN = -0.668;
const MUZZLE_LONG = -1.07;
/** The long barrel's front post sits behind its choke sleeve. */
const LONG_POST = MUZZLE_LONG + 0.085;
const BAND = -0.548;
/** Where the forend sits at rest, along the tube. */
const PUMP_Z = -0.37;

// Oil-blue stampings, heat-browned trigger housing and dark, slightly plum phenolic furniture.
const BLUE: Finish = { ...F.blued, color: 0x424650, rough: 0.37, metal: 0.78, wear: 0.42 };
const BROWN_STEEL: Finish = { ...F.steelDark, color: 0x68524a };
const PLUM: Finish = { ...F.polymer, color: 0x3e3031, rough: 0.39, wear: 0.065 };
const GRIP: Finish = { ...F.polymerStipple, color: 0x372f30, rough: 0.54, wear: 0.085 };

/** The 23 mm hull: solid drawn brass, as the real gun's, warm and a little rough from handling. */
const BRASS: Finish = { color: 0xb8904c, rough: 0.36, metal: 1, wear: 0.08 };
/** The mark a load wears on its mouth (buckshot none: plain brass). The hull stays brass whatever is in it. */
const MARK = {
  buck: null,
  slug: { color: 0x8394a7, rough: 0.3, metal: 1, wear: 0.2 },
  rubber: { color: 0x1d3f78, rough: 0.5, metal: 0.05, wear: 0.4 },
  dragon: { color: 0xb0261a, rough: 0.4, metal: 0.05, wear: 0.4 },
  flechette: { color: 0xd8dde2, rough: 0.4, metal: 0.1, wear: 0.4 },
  flash: { color: 0xffde1a, rough: 0.4, metal: 0.05, wear: 0.4 },
} as const satisfies Record<string, Finish | null>;
type Load = keyof typeof MARK;
const LOADS: readonly Load[] = ['buck', 'slug', 'rubber', 'dragon', 'flechette', 'flash'];
/** The ammo mod that puts each load in the gun, buckshot's none. */
const LOAD_MOD = { slug: 'mattockSlug', rubber: 'mattockRubber', dragon: 'mattockDragon', flechette: 'mattockFlechette', flash: 'mattockFlash' } as const;

/**
 * A 23 mm shell lying along Z, head at the origin and the mouth toward -Z: all brass, a rim and an extractor groove, a drawn
 * body, and a rolled mouth closed by a card. A load's `mark` is a band round the mouth and the card's colour.
 */
export function shell23(m: Mesher, mark: Finish | null = null): void {
  m.use(BRASS);
  m.lathe([
    [0, 0.0007, 0], [0.0142, 0.0007], [0.0142, -0.0024], [0.0122, -0.003], [0.0122, -0.0052], [0.0128, -0.0058],
    [0.0128, -0.072], [0.0118, -0.0752], [0.0096, -0.0762, 0],
  ], 20, { chamfer: 0.0004 });
  // Primer pocket and primer.
  m.use(F.copper);
  m.at([0, 0, 0.0004], null, () => m.cyl(0.0034, 0.0012, 12, 0.0002));
  // The mouth's card, and the load's band.
  m.use(mark ?? F.walnutDark);
  m.lathe([[0.0097, -0.0758, 0], [0.0097, -0.0766], [0, -0.0766, 0]], 18);
  if (mark) {
    // A wide lacquer seal and a narrow stripe, both inside the receiver windows.
    m.lathe([[0.01295, -0.056], [0.01295, -0.0695]], 20);
    if (mark === MARK.flash) m.use(F.black);
    m.lathe([[0.01295, -0.05], [0.01295, -0.053]], 20);
  }
}

/** A rolled roof over straight flanks. The last few sections turn down into the grip socket. */
function shoulder(m: Mesher): void {
  // Cross sections in mm, ordered from the barrel back to the wrist. The narrow flats at
  // the spring of the arch keep the highlight running unbroken along the rolled edge.
  const section = (z: number, half: number, floor: number, spring: number, top: number) => {
    const points: [number, number, number][] = [];
    const point = (x: number, y: number) => points.push([x / 1000, y / 1000, z / 1000]);
    point(-half + 7, floor);
    point(half - 7, floor);
    point(half - 2, floor + 2);
    point(half, floor + 3);
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * i / 16;
      point(half * Math.cos(a), spring + (top - spring) * Math.sin(a));
    }
    point(-half, floor + 3);
    point(-half + 2, floor + 2);
    return points;
  };
  m.use(BLUE);
  m.loft([
    section(-192, 27, 54, 58, 76), section(-189, 29.85, 54, 58, 79),
    section(-180, 29.85, 54, 58, 79), section(0, 29.85, 54, 58, 79),
  ], { capStart: true });
  m.loft([
    section(0, 29.85, -24, 58, 79), section(15, 30, -24, 58, 78.8),
    section(37, 29.8, -24, 52, 75.5), section(52, 29.6, -23, 45, 69),
    section(56, 29, -22, 42, 67), section(59, 25, -16, 38, 61),
  ], { capEnd: true });
  // Both stocks seat against the same pressed ferrule.
  m.use(F.steelDark);
  m.loft([
    section(50, 29, -22, 46, 70), section(54, 31, -24, 45, 70),
    section(57, 31, -24, 43, 68), section(60, 29, -23, 40, 65),
  ], { capStart: true, capEnd: true });
  m.part('heel', [0, 0, 0], () => {
    m.use(PLUM);
    m.loft([
      section(56, 30, -23, 43, 68), section(63, 30, -23, 39, 65),
      section(78, 29, -23, 30, 57), section(93, 26, -24, 19, 43),
      section(101, 23, -28, 9, 30), section(105, 20, -30, 1, 19),
      section(108, 16, -31, -3, 12), section(110, 11, -33, -9, 4),
      section(111, 9, -35, -15, -7),
    ], { capEnd: true });
    m.mirror(() => screwX(m, 0.029, 0.001, 0.077, 1, 0.0045, F.blued));
    // The tang follows the curve over the wrist. Its slotted fastener faces the player.
    m.use(BROWN_STEEL);
    m.side(poly([[0.056, 0.066], [0.058, 0.069], [0.078, 0.059, 0.014], [0.092, 0.046, 0.006],
      [0.093, 0.04], [0.079, 0.046]], 0.002), 0.015, { bevel: 0.0014 });
    m.at([0, 0.056, 0.082], [-0.82, 0, -0.45], () => {
      m.use(F.steelDark);
      m.cyl(0.0048, 0.002, 16, 0.0007);
      m.use(F.black);
      m.at([0, 0, 0.001], null, () => m.box(0.007, 0.001, 0.0002, 0));
    });
  });
}

function receiver(m: Mesher): void {
  shoulder(m);
  // The port and the shell windows are cut into the walls themselves. A dark web
  // behind the bolt is all that shows through the open port at full stroke.
  const wall = poly([
    [0.001, -0.024], [0.001, 0.058], [-0.191, 0.058], [-0.191, 0.027, 0.005],
    [-0.146, 0.022, 0.005], [-0.146, -0.018, 0.005], [-0.127, -0.024, 0.009],
  ], 0.004);
  const port = rect(-0.142, 0.025, -0.032, 0.054, 0.007);
  m.use(F.black);
  m.side(wall, 0.027, { bevel: 0.001 });
  m.use(BLUE);
  m.at([-0.0215, 0, 0], null, () => m.side(wall, 0.017, { bevel: 0.0008, holes: [
    slot(-0.151, 0.046, -0.097, 0.046, 0.008), slot(-0.073, 0.046, -0.022, 0.046, 0.008),
  ] }));
  m.at([0.0215, 0, 0], null, () => m.side(wall, 0.017, { bevel: 0.0008,
    holes: [port, slot(-0.128, 0.002, -0.085, 0.002, 0.007)],
  }));
  // Swaged lower rails with a recessed counter on the near side.
  m.mirror(() => {
    m.use(BLUE);
    m.at([0.03, 0, 0], null, () => m.side(rect(-0.14, -0.019, 0.007, -0.01, 0.004), 0.006, { bevel: 0.002 }));
    screwX(m, 0.0299, -0.01, 0.026, 1, 0.0038, F.steel);
    screwX(m, 0.0299, 0.032, -0.158, 1, 0.0038, F.steel);
  });
  m.at([-0.03, 0.009, -0.08], [0, -Math.PI / 2, 0], () => {
    m.use(F.blued);
    m.prism(rect(-0.057, -0.01, 0.057, 0.01, 0.006), 0.006, { bevel: 0.002 });
    m.use(F.black);
    m.at([0, 0, 0.003], null, () => m.box(0.101, 0.012, 0.001, 0.0004));
    m.at([0, 0, 0.0036], null, () => m.screen('ammo', 0.098, 0.0092));
  });
  m.at([-0.0301, 0.026, 0.009], [0, -Math.PI / 2, 0], () => m.decal('mattock', 0.068, 0.01, 0xcebea2));
  m.at([-0.0301, 0.016, 0.014], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.049, 0.0055, 0xa7a9a6));
  m.at([0.0301, 0.011, -0.023], [0, Math.PI / 2, 0], () => m.decal('crucible', 0.065, 0.009, 0xbcc1c5));
  // Magazine socket at the shoulder, then the rolled mouth and dished loading gate underneath.
  m.use(F.blued);
  m.at([0, 0, -0.193], null, () => {
    m.lathe([[0.021, 0.054], [0.024, 0.047], [0.024, -0.005], [0.021, -0.012],
      [0.021, -0.039], [TUBE_R, -0.042]], 24);
    m.use(BLUE);
    m.front(rect(-0.027, -0.02, 0.027, 0.037, 0.011), 0.016, { bevel: 0.002 });
    m.mirror(() => screwX(m, 0.027, 0.013, 0, 1, 0.0035, F.steelDark));
  });
  m.use(F.steelDark);
  m.at([0, -0.025, 0], null, () => m.top(rect(-0.025, -0.144, 0.025, 0.042, 0.012), 0.009, {
    bevel: 0.0015, holes: [rect(-0.017, -0.137, 0.017, -0.043, 0.009)],
  }));
  m.use(F.black);
  m.at([0, -0.024, -0.09], null, () => m.box(0.035, 0.002, 0.095, 0));
  m.use(F.steelDark);
  m.at([0, -0.025, -0.089], null, () => m.top(rect(-0.014, -0.043, 0.014, 0.043, 0.008), 0.003, {
    bevel: 0.0007, holes: [slot(0, -0.032, 0, 0.016, 0.005)],
  }));
  // Compact iron sight. Each barrel adjusts the two leaves to leave a sliver
  // of daylight beside the front bead at its own sight radius.
  m.part('rearSight', [0, 0.0835, 0.045], () => {
    m.use(F.blued);
    m.at([0, -0.005, -0.004], null, () => {
      m.front(poly([[-0.0095, -0.008], [-0.006, 0.008], [0.006, 0.008], [0.0095, -0.008]], 0.0015), 0.021, { bevel: 0.0007 });
    });
    m.at([0, -0.002, 0.0065], null, () => screw(m, 0.0019, F.steelDark));
    m.use(BLUE);
    m.at([0, 0.003, 0], null, () => m.box(0.018, 0.0036, 0.006, 0.0007));
    for (const side of [-1, 1]) {
      m.part(side < 0 ? 'notchL' : 'notchR', [side * 0.001, 0, 0], () => {
        m.use(F.steelDark);
        m.front(poly([[0, 0.004], [side * 0.0076, 0.004], [side * 0.007, 0.0066],
          [side * 0.0048, 0.0095], [0, 0.0095]], 0.00035), 0.004, { bevel: 0.00017 });
        m.use(F.white);
        m.at([side * 0.0023, 0.008, 0.002], null, () => m.cyl(0.00065, 0.0002, 12, 0));
      });
    }
  });
  // Rounded guard with a broad root, the release tucked behind it.
  m.use(BROWN_STEEL);
  const guard = poly([[-0.056, -0.028], [-0.039, -0.04, 0.012], [-0.031, -0.065, 0.017],
    [0.026, -0.065, 0.017], [0.04, -0.037, 0.016], [0.058, -0.024], [0.01, -0.024]], 0.003);
  m.side(guard, 0.016, { bevel: 0.0012, holes: [rect(-0.032, -0.06, 0.031, -0.031, 0.014)] });
  m.use(F.blued);
  m.side(poly([[0.039, -0.029], [0.047, -0.044], [0.055, -0.047], [0.05, -0.03]], 0.0015), 0.012);
  screwX(m, -0.008, -0.034, -0.037, -1, 0.003);
}

/** Curved, flared bakelite grip. The walnut alternative carries the hand on its wrist. */
function grip(m: Mesher): void {
  m.part('pistolGrip', [0, 0, 0], () => {
    const back = curve([[0.079, 0.012], [0.101, -0.005], [0.107, -0.035], [0.128, -0.077], [0.142, -0.117], [0.146, -0.15]], 5);
    const front = curve([[0.085, -0.145], [0.09, -0.134], [0.08, -0.092], [0.066, -0.057], [0.053, -0.04], [0.039, -0.022]], 5);
    m.use(PLUM);
    m.side([...back, [0.142, -0.154], [0.089, -0.151], ...front], 0.042, { bevel: 0.009, smooth: 45 });
    m.mirror(() => {
      m.use(GRIP);
      for (let i = 0; i < 5; i++) {
        const z = 0.095 + i * 0.008;
        m.tube([[0.0206, -0.134, z + 0.006], [0.0206, -0.103, z], [0.0206, -0.068, z - 0.014]],
          0.0016, { seg: 7, samples: 6, caps: true });
      }
      screwX(m, 0.022, -0.093, 0.108, 1, 0.0055, F.steelDark);
    });
    m.use(F.rubber);
    m.at([0, -0.15, 0.116], [0.07, 0, 0], () => m.box(0.041, 0.009, 0.062, 0.004, 0.009));
  });
}

/** Where the stock's rod leaves its mount behind the grip, and where it meets the pad, in (z, y). */
const ROD_FROM: V2 = [0.128, -0.047];
const ROD_TO: V2 = [0.386, -0.058];
const ROD_R = 0.0065;

/**
 * The base stock, the KS-23's (the owner's reference, configuration 2): one straight round steel rod running back from a
 * small mount block behind the pistol grip, nearly level and only a little under the receiver's bottom line, to a big separate
 * rubber butt pad: tall (taller than the receiver), thick, rounded, curved and concave on the shoulder side.
 */
function rodStock(m: Mesher): void {
  m.part('rodStock', [0, 0, 0], () => {
    // The mount: a bevelled steel block on the grip's back, a lock screw through it and a collar the rod seats in.
    m.use(F.parkerized);
    m.side(poly([[0.094, -0.031], [0.122, -0.034, 0.005], [0.13, -0.044, 0.004], [0.13, -0.054, 0.004], [0.114, -0.064, 0.005], [0.1, -0.062, 0.004]], 0.002), 0.028, { bevel: 0.0024 });
    m.use(F.steel);
    m.mirror(() => screwX(m, 0.0142, -0.048, 0.112, 1, 0.0026));
    const len = Math.hypot(ROD_TO[0] - ROD_FROM[0], ROD_TO[1] - ROD_FROM[1]);
    const tilt = Math.atan2(ROD_FROM[1] - ROD_TO[1], ROD_TO[0] - ROD_FROM[0]);
    m.at([0, ROD_FROM[1], ROD_FROM[0]], [tilt, 0, 0], () => {
      // The collar, then the rod, chamfered at both ends: the profile walks from the pad end (+Z) to the mount (-Z).
      m.use(F.steelDark);
      m.lathe([[0, 0.012, 0], [ROD_R + 0.0026, 0.012], [ROD_R + 0.0026, -0.004], [ROD_R + 0.0012, -0.006], [0, -0.006, 0]], 18, { chamfer: 0.0007 });
      m.use(BLUE);
      m.lathe([[0, len + 0.004, 0], [ROD_R - 0.0008, len + 0.004], [ROD_R, len + 0.002], [ROD_R, 0.002], [0, 0.002, 0]], 18, { chamfer: 0.0006 });
      // Where it meets the pad: a steel flange and its nut.
      m.use(F.steelDark);
      m.at([0, 0, len - 0.004], null, () => m.lathe([[0, 0.004, 0], [0.016, 0.004], [0.017, 0.002], [0.017, -0.003], [0.0085, -0.006], [0, -0.006, 0]], 22, { chamfer: 0.0008 }));
    });
    // The pad: tall, thick, rounded, a crescent in side view: convex toward the gun, concave where the shoulder goes.
    const pad = poly([
      [0.397, 0.016, 0.012], [0.388, -0.02, 0.02], [0.385, -0.06, 0.02], [0.388, -0.1, 0.02], [0.397, -0.138, 0.012],
      [0.41, -0.152, 0.01], [0.432, -0.144, 0.014], [0.421, -0.1, 0.03], [0.418, -0.06, 0.03], [0.421, -0.02, 0.03], [0.432, 0.024, 0.014],
      [0.41, 0.032, 0.01],
    ], 0.004, 4);
    m.use(F.rubber);
    m.side(pad, 0.05, { bevel: 0.008, smooth: 50 });
    // A steel insert moulded into the pad's face, where the rod's flange bolts on, and grip ribs across the back.
    m.use(F.steelDark);
    m.side(poly([[0.3835, -0.03, 0.004], [0.389, -0.032, 0.004], [0.389, -0.088, 0.004], [0.3835, -0.09, 0.004]], 0.002), 0.03, { bevel: 0.0012 });
    m.use(F.polymer);
    for (let i = -6; i <= 6; i++) {
      const dy = i * 0.011;
      m.at([0, -0.06 + dy, 0.419 + dy * dy * 1.7], null, () => m.box(0.038, 0.0035, 0.005, 0.0014));
    }
  });
}

/** Oil-finished walnut. Each station describes the wrist, comb and toe in mm.
 * A short flat on the nose fits the stamped receiver. Farther back the cheek
 * swells above the centreline and the toe narrows into the butt plate. */
function walnutStock(m: Mesher): void {
  const section = (z: number, w: number, top: number, bottom: number, flat = 0, rake = 0) => {
    const points: [number, number, number][] = [];
    for (let i = 0; i < 28; i++) {
      const a = Math.PI * i / 14;
      const c = Math.cos(a), s = Math.sin(a);
      const y = Math.sign(s) * Math.abs(s) ** (0.84 - flat * 0.24);
      const power = 0.79 - flat * (s < 0 ? 0.64 : 0.38);
      const x = Math.sign(c) * Math.abs(c) ** power * (1 + (1 - flat) * 0.13 * y);
      points.push([w * x / 1000, (top + bottom + (top - bottom) * y) / 2000, (z - rake * y) / 1000]);
    }
    return points;
  };
  m.part('walnutStock', [0, 0, 0], () => {
    m.use({ ...F.walnut, color: 0x754027, rough: 0.34, wear: 0.045 });
    m.loft([
      section(60, 29.8, 65, -24, 1), section(66, 30, 63, -25, 1),
      section(75, 29.5, 58, -28, 0.94), section(82, 29, 53, -36, 0.8),
      section(90, 28, 46, -58, 0.52), section(97, 27, 37, -71, 0.25),
      section(108, 24.5, 24, -77), section(119, 23.5, 14, -77),
      section(132, 24, 7, -71), section(145, 23.8, 4, -65),
      section(158, 24, 5, -63), section(171, 24.5, 11, -64),
      section(184, 25.5, 23, -67), section(195, 26.5, 29, -71),
      section(209, 27, 31, -76), section(239, 28, 32, -87, 0, 2),
      section(302, 29, 32, -110, 0, 6), section(357, 29.5, 31, -131, 0, 10),
      section(360, 29, 30, -131, 0, 10),
    ], { capStart: true });
    // Wrap the wood nose with a fitted socket. The tang follows the comb
    // down to its screw, immediately below the player’s sight line.
    m.use(F.steelDark);
    m.loft([section(54, 29, 68, -22, 1), section(58, 31, 68, -25, 1),
      section(63, 31, 66, -26, 1), section(65, 30, 63, -25, 1)], { capEnd: true });
    m.use(BROWN_STEEL);
    m.side(poly([[0.06, 0.064], [0.062, 0.068], [0.078, 0.059, 0.01],
      [0.093, 0.045, 0.003], [0.094, 0.039], [0.076, 0.052]], 0.0015), 0.014, { bevel: 0.001 });
    m.at([0, 0.053, 0.084], [-Math.PI / 4, 0, 0], () => screw(m, 0.0047, BLUE));
    // A flush steel escutcheon at the head of the stock.
    m.mirror(() => {
      m.use(BROWN_STEEL);
      m.at([0.0277, -0.002, 0.088], [0, Math.PI / 2 - 0.12, 0], () => {
        m.cyl(0.0078, 0.003, 20, 0.0007);
        m.at([0, 0, 0.0013], null, () => screw(m, 0.0049, BLUE));
      });
    });
    // The ebonite spacer, narrow fibre line and rubber pad follow the same rake.
    const heel = (z: number, inset: number) => section(z, 29 - inset, 30 - inset, -131 + inset, 0, 10);
    m.use(F.blued);
    m.loft([heel(360, 0), heel(364, 0)]);
    m.use({ ...F.walnutDark, color: 0xc28b54 });
    m.loft([heel(364, 0), heel(365.6, 0)]);
    m.use(F.rubber);
    m.loft([heel(365.6, 0), heel(369, -1), heel(382, -1), heel(386, 0), heel(389, 3), heel(390, 6)], { capEnd: true });
    m.use(F.polymer);
    for (let i = -7; i <= 7; i++) {
      const dy = i * 0.009;
      const w = 0.019 * Math.sqrt(1 - (i / 8) ** 2) * (1 + i * 0.016);
      m.at([0, -0.0505 + dy, 0.39 - dy * 10 / 80.5], [0.124, 0, 0], () => m.front(slot(-w, 0, w, 0, 0.0017, 3), 0.003, { bevel: 0.0007 }));
    }
    // Swivel let into the underside just ahead of the toe.
    m.at([0, -0.111, 0.313], [0.34, 0, 0], () => {
      m.use(F.blued);
      m.at([0, -0.003, 0], [Math.PI / 2, 0, 0], () => m.cyl(0.007, 0.014, 16, 0.0015));
      m.use(BLUE);
      m.tube([[-0.013, -0.007, 0], [0.013, -0.007, 0], [0.017, -0.017, 0.006], [-0.017, -0.017, 0.006]],
        0.0019, { closed: true, samples: 20, seg: 8 });
    });
  });
}

/** A tall front post on a ramp, its bead lit, standing on the barrel at `z`. */
function frontPost(m: Mesher, z: number): void {
  m.at([0, 0, z], null, () => {
    m.use(F.blued);
    m.lathe([[0.021, 0.027], [0.024, 0.023], [0.024, -0.014], [0.021, -0.017]], 28, { chamfer: 0.0008 });
  });
  m.at([0, BARREL_R - 0.001, z], null, () => {
    m.use(F.steelDark);
    m.side(poly([[0.026, 0], [-0.012, 0], [-0.016, 0.012, 0.003], [-0.006, 0.019, 0.002], [0.004, 0.019, 0.002], [0.006, 0.01, 0.004]], 0.0012), 0.0085, { bevel: 0.0008 });
    m.at([0, 0.0223, 0], null, () => {
      m.use(F.blued);
      m.cyl(0.0045, 0.009, 16, 0.0006);
      m.glow('sight', () => m.cyl(0.0026, 0.01, 12, 0));
    });
  });
}

/**
 * The barrel steps down from a reinforced chamber to a long uninterrupted swell.
 * All three lengths share the same shoulder and seat for the magazine band.
 */
function barrelRun(m: Mesher, muzzle: number, crown: 'crown' | 'longChoke' | 'sawnCrown', post: number): void {
  m.use(F.barrel);
  m.lathe([
    [0.026, -0.186], [0.026, -0.208], [0.0245, -0.211], [0.0245, -0.25],
    [BARREL_R, -0.287], [BARREL_R, muzzle + 0.04], [BARREL_R - 0.0012, muzzle + 0.012],
  ], 32, { chamfer: 0.0008 });
  m.use(F.barrelBlack);
  m.lathe([[0.025, -0.192], [0.0278, -0.193], [0.0278, -0.202], [0.025, -0.204]], 32, { chamfer: 0.001 });
  m.part(crown, [0, 0, 0], () => {
    if (crown === 'longChoke') {
      m.use(BLUE);
      m.lathe([[BARREL_R, muzzle + 0.059], [0.024, muzzle + 0.055], [0.024, muzzle + 0.03],
        [0.0225, muzzle + 0.022], [0.0215, muzzle + 0.012], [0.021, muzzle + 0.009], [0.021, muzzle + 0.003],
        [0.018, muzzle], [0.012, muzzle]], 32, { chamfer: 0.0007 });
      lockingRing(m, muzzle + 0.041, 0.025, 0.016);
      m.use(BROWN_STEEL);
      m.lathe([[0.0208, muzzle + 0.009], [0.0215, muzzle + 0.008], [0.0215, muzzle + 0.006], [0.0208, muzzle + 0.005]], 32);
      m.use(F.black);
      m.lathe([[0.012, muzzle], [0.0108, muzzle + 0.003], [BORE_R, muzzle + 0.05], [0, muzzle + 0.05]], 24);
      return;
    }
    if (crown === 'sawnCrown') {
      // Heavy cut end with a bright, recessed face.
      m.use(BLUE);
      m.lathe([[BARREL_R, muzzle + 0.025], [0.0245, muzzle + 0.022], [0.0245, muzzle + 0.004],
        [0.0235, muzzle + 0.001], [0.02, muzzle], [0.018, muzzle + 0.001]], 32);
      m.use(F.steel);
      m.lathe([[0.018, muzzle + 0.001], [BORE_R + 0.002, muzzle]], 32);
    } else {
      m.use(F.steelDark);
      m.lathe([[BARREL_R - 0.0012, muzzle + 0.012, 0], [BARREL_R + 0.0004, muzzle + 0.01], [BARREL_R + 0.0004, muzzle + 0.002], [BARREL_R - 0.003, muzzle], [BORE_R + 0.002, muzzle, 0]], 28, { chamfer: 0.0008 });
    }
    m.use(F.black);
    m.lathe([[BORE_R + 0.002, muzzle, 0], [BORE_R, muzzle + 0.003], [BORE_R, muzzle + 0.06, 0], [0, muzzle + 0.0605, 0]], 22);
  });
  frontPost(m, post);
}

/** The plain barrel, shared magazine tube and sling band. */
function barrel(m: Mesher): void {
  m.at([0, BORE, 0], null, () => m.part('baseBarrel', [0, 0, 0], () => barrelRun(m, MUZZLE, 'crown', MUZZLE + 0.04)));
  // The tube, nearly as thick as the barrel, and its knurled cap.
  m.part('tubeStd', [0, 0, 0], () => m.at([0, TUBE, 0], null, () => tubeBody(m, -0.585)));
  // The band that ties barrel and tube, with a sling loop under it.
  bandAt(m, BAND);
}

function tubeBody(m: Mesher, end: number): void {
  m.use(F.blued);
  m.lathe([[TUBE_R, -0.186, 0], [TUBE_R, end + 0.012, 0]], 26);
  m.use(F.steelDark);
  m.at([0, 0, end + 0.004], null, () => knurl(m, TUBE_R + 0.0028, 0.014, F.steelDark, 28, 0.0007));
  m.lathe([[TUBE_R, end + 0.012, 0], [TUBE_R + 0.003, end + 0.011], [TUBE_R + 0.003, end - 0.004, 0], [TUBE_R + 0.0005, end - 0.008], [0, end - 0.008, 0]], 26);
}

function bandAt(m: Mesher, z: number): void {
  m.use(F.parkerized);
  m.at([0, 0, z], null, () => {
    // A figure-eight band hugs the two cylinders. The flats between them take the light and laser.
    const outer: V2[] = [];
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * i / 16;
      outer.push([0.0265 * Math.cos(a), BORE + 0.0265 * Math.sin(a)]);
    }
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * i / 16;
      outer.push([-0.023 * Math.cos(a), -0.023 * Math.sin(a)]);
    }
    m.front(outer, 0.021, { bevel: 0.0013, holes: [circle(0, BORE, BARREL_R, 28), circle(0, TUBE, TUBE_R, 26)] });
    m.use(BLUE);
    m.at([0, 0.023, -0.014], null, () => m.box(0.053, 0.016, 0.038, 0.0025));
    m.mirror(() => hexX(m, 0.027, 0.023, 0, 1, 0.0032, F.steelDark));
    m.use(F.blued);
    m.at([0, -0.023, 0], null, () => m.box(0.013, 0.011, 0.012, 0.003));
    m.use(F.steelDark);
    m.tube([[-0.012, -0.026, 0], [0.012, -0.026, 0], [0.016, -0.039, 0.005], [-0.016, -0.039, 0.005]],
      0.0018, { closed: true, samples: 20, seg: 8 });
  });
}

/** Rolled grooves on a locking collar. Keep the ribs part of the surface
 * so the lands catch the light even when viewed almost end-on. */
function lockingRing(m: Mesher, z: number, radius: number, length: number, teeth = 32): void {
  m.use(F.steelDark);
  m.surface(teeth * 3, 3, (u, v, out) => {
    const a = u * Math.PI * 2;
    const shoulder = v === 0 || v === 1;
    const r = radius - (shoulder ? 0.0018 : Math.round(u * teeth * 3) % 3 === 0 ? 0.00095 : 0);
    const dz = (v < 0.5 ? -1 : 1) * (length / 2 - (shoulder ? 0 : 0.0016));
    out.set(r * Math.cos(a), r * Math.sin(a), z + dz);
  }, { wrapU: true });
}

/** Full-length extension with a threaded union and a dished steel cap.
 * The narrow tie sits behind the sight band, clear of every muzzle device. */
function tubeExt(m: Mesher): void {
  m.part('tubeExt', [0, TUBE, 0], () => {
    m.use(F.blued);
    m.lathe([[TUBE_R, -0.186], [TUBE_R, -0.569], [0.021, -0.571], [0.021, -0.595], [0.019, -0.599]], 28);
    lockingRing(m, -0.583, 0.0225, 0.016);
    m.use(BLUE);
    // Shortening the barrel removes the centre section and shifts the cap
    // back by exactly its length, keeping the extension visible on both.
    const capStart = -0.708;
    const tie = -0.656;
    const joint = capStart + MUZZLE_SAWN - MUZZLE;
    m.lathe([[0.019, -0.599], [0.019, joint]], 32);
    m.part('tubeCap', [0, 0, 0], () => {
      m.lathe([[0.019, capStart], [0.019, -0.711], [0.0203, -0.714], [0.0203, -0.72], [0.019, -0.721]], 32);
      m.use(F.steelDark);
      m.lathe([[0.019, -0.721], [0.021, -0.723], [0.021, -0.733], [0.02, -0.737], [0.017, -0.74],
        [0.014, -0.741], [0.0125, -0.74], [0.011, -0.738], [0, -0.738]], 32, { chamfer: 0.0006 });
      m.at([0, 0, -0.738], [0, Math.PI, 0], () => screw(m, 0.005, F.blued));
    });
    m.part('tubeLink', [0, 0, tie], () => {
      m.use(BLUE);
      m.lathe([[0.019, joint - tie], [0.019, capStart - tie]], 32);
      const strap: V2[] = [];
      // Two circular lobes relieved at the waist for the cross bolt.
      for (let i = 0; i <= 24; i++) {
        const a = (-46 + 272 * i / 24) * Math.PI / 180;
        strap.push([0.025 * Math.cos(a), BORE + 0.025 * Math.sin(a)]);
      }
      strap.push([-0.0135, 0.024], [-0.014, 0.02]);
      for (let i = 0; i <= 24; i++) {
        const a = (133 + 274 * i / 24) * Math.PI / 180;
        strap.push([0.022 * Math.cos(a), 0.022 * Math.sin(a)]);
      }
      strap.push([0.014, 0.02], [0.0135, 0.024]);
      m.use(F.steelDark);
      m.front(strap, 0.014, { bevel: 0.0008, holes: [circle(0, BORE, 0.022, 28), circle(0, 0, 0.0188, 28)] });
      m.mirror(() => {
        m.use(F.blued);
        m.at([0.014, 0.023, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0062, 0.01, 16, 0.001));
        screwX(m, 0.019, 0.023, 0, 1, 0.004);
      });
    });
  });
}

/** The compact barrel keeps the same magazine mounting point. */
function sawn(m: Mesher): void {
  m.part('sawn', [0, BORE, 0], () => barrelRun(m, MUZZLE_SAWN, 'sawnCrown', MUZZLE_SAWN + 0.04));
}

/** The long barrel carries a short, recessed choke in place of the crown. */
function longBarrel(m: Mesher): void {
  m.part('longBarrel', [0, BORE, 0], () => {
    barrelRun(m, MUZZLE_LONG, 'longChoke', LONG_POST);
  });
}

/** Common blued collar and paired retaining screws on the three muzzle devices. */
function muzzleCollar(m: Mesher): void {
  m.use(BLUE);
  m.lathe([[0.021, 0.004], [0.024, 0.003], [0.0255, 0], [0.0255, -0.015],
    [0.024, -0.017], [0.024, -0.022]], 32, { chamfer: 0.0007 });
  m.mirror(() => screwX(m, 0.0253, 0, -0.007, 1, 0.0038, F.steelDark));
}

/** Three pairs of open side ports under a continuous rounded bridge.
 * The head flares beyond the end of the extended tube. */
function brake(m: Mesher): void {
  m.part('brake', [0, BORE, MUZZLE + 0.012], () => {
    muzzleCollar(m);
    m.use(F.steelDark);
    m.lathe([[0.024, -0.022], [0.03, -0.029], [0.03, -0.036], [0.014, -0.036],
      [BORE_R, -0.034], [BORE_R, 0], [0, 0]], 32, { chamfer: 0.001 });
    // Curved top and bottom webs join the rings without closing off the ports.
    const web: V2[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = (36 + i * 9) * Math.PI / 180;
      web.push([0.03 * Math.cos(a), 0.03 * Math.sin(a)]);
    }
    web.push([-0.019, 0.0145], [0.019, 0.0145]);
    m.use(BLUE);
    for (const roll of [0, Math.PI]) m.at([0, 0, -0.064], [0, 0, roll], () => m.front(web, 0.062, { bevel: 0.001 }));
    for (const z of [-0.05, -0.071, -0.092]) {
      const end = z === -0.092;
      m.use(end ? F.steelDark : BLUE);
      m.at([0, 0, z], null, () => m.lathe([
        [0.014, -0.002], [0.028, 0.002], [0.0305, 0.001], [0.0305, -0.006],
        [end ? 0.026 : 0.029, end ? -0.011 : -0.008], [0.015, end ? -0.011 : -0.008], [0.014, -0.006], [0.014, -0.002],
      ], 32, { chamfer: 0.00065 }));
    }
  });
}

/** A superellipse loop of `n` points at `z`, half-width `a`, half-height `b`: `p` 2 is an ellipse, higher squarer. */
function superRing(z: number, a: number, b: number, p: number, n = 32): [number, number, number][] {
  const pts: [number, number, number][] = [];
  const e = 2 / p;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push([a * Math.sign(c) * Math.abs(c) ** e, b * Math.sign(s) * Math.abs(s) ** e, z]);
  }
  return pts;
}

/** The duckbill transitions from a round throat to a broad, rolled slot.
 * Both loops run toward -Z, so only the outside needs reversed winding. */
const DUCK_MOUTH = -0.1;

function duckbill(m: Mesher): void {
  m.part('duckbill', [0, BORE, MUZZLE + 0.012], () => {
    muzzleCollar(m);
    const outer = [], inner = [];
    for (let i = 0; i <= 9; i++) {
      const t = i / 9;
      const z = -0.022 + (DUCK_MOUTH + 0.022) * t;
      const f = t * t * (3 - 2 * t);
      const p = 2 + 1.6 * f;
      outer.push(superRing(z, 0.024 + 0.018 * f, 0.024 - 0.013 * f, p));
      inner.push(superRing(z, BORE_R + 0.0255 * f, BORE_R - 0.0055 * f, p));
    }
    m.use(BLUE);
    m.loft(outer, { flip: true });
    m.use(F.black);
    m.loft(inner, { capStart: true });
    m.use(F.steelDark);
    m.loft([
      superRing(-0.094, 0.041, 0.011, 3.6), superRing(-0.096, 0.043, 0.0125, 3.6),
      superRing(-0.102, 0.043, 0.0125, 3.6), superRing(-0.104, 0.041, 0.011, 3.6),
      superRing(-0.104, 0.039, 0.008, 3.6), superRing(DUCK_MOUTH, 0.038, 0.007, 3.6),
    ], { flip: true });
  });
}

/** Long full choke with a narrow waist, fine index band and flared lip. */
const POUND_LIP = -0.164;

function poundChoke(m: Mesher): void {
  m.part('pound', [0, BORE, MUZZLE + 0.012], () => {
    muzzleCollar(m);
    m.use(BLUE);
    m.lathe([
      [0.024, -0.022], [0.0245, -0.025], [0.0245, -0.043], [0.0225, -0.048],
      [0.0205, -0.055], [0.019, -0.068], [0.0158, -0.129], [0.0158, -0.141],
      [0.0168, -0.146], [0.017, -0.15],
    ], 32, { chamfer: 0.001 });
    lockingRing(m, -0.034, 0.0258, 0.015);
    m.use(F.brass);
    m.lathe([[0.0168, -0.147], [0.0174, -0.148], [0.0174, -0.15], [0.017, -0.151]], 32);
    m.use(F.steelDark);
    m.lathe([[0.017, -0.15], [0.018, -0.153], [0.018, -0.16], [0.016, POUND_LIP],
      [0.011, POUND_LIP], [0.009, -0.162]], 32, { chamfer: 0.0007 });
    m.use(F.black);
    m.lathe([[0.009, -0.162], [0.009, -0.132], [BORE_R, -0.03], [0, -0.03]], 24);
  });
}

/**
 * The shells in the magazine as the left flank's two windows show them: brass, with the load's mark at the mouth. One set a
 * load; the ammo mods show theirs (`mods` below).
 */
function windowShells(m: Mesher): void {
  for (const load of LOADS) {
    m.part(`window_${load}`, [0, 0, 0], () => {
      // Far enough in that the rim stays behind the receiver wall: only the body shows, in the windows.
      m.at([-0.015, 0.046, -0.006], null, () => shell23(m, MARK[load]));
      m.at([-0.015, 0.046, -0.084], null, () => shell23(m, MARK[load]));
      m.at([0.015, 0.002, -0.063], null, () => shell23(m, MARK[load]));
    });
  }
}

/** The forend, on the tube, with its action bars: the plain one, and the two the shop sells (`mattockRibbed`, `mattockSlick`). */
function pump(m: Mesher): void {
  m.part('pump', [0, TUBE, PUMP_Z], () => {
    // Twin action bars back into the receiver, and the collar round the tube.
    m.use(F.steelDark);
    m.mirror(() => m.at([0.021, 0.004, 0.155], null, () => m.box(0.0028, 0.014, 0.16, 0.0007)));
    m.use(F.steelDark);
    m.at([0, 0, 0.098], null, () => m.lathe([[TUBE_R, 0.005, 0], [TUBE_R + 0.004, 0.005], [TUBE_R + 0.004, -0.005], [TUBE_R, -0.005, 0]], 24));
    m.part('forendStd', [0, 0, 0], () => forendGrooved(m));
    m.part('forendRibbed', [0, 0, 0], () => forendRibbed(m));
    m.part('forendSlick', [0, 0, 0], () => forendSlick(m));
    // Polished rails with oil channels and a bronze bushing visible behind any pump.
    m.part('greaseBars', [0, 0, 0], () => {
      m.mirror(() => {
        m.use(F.steel);
        m.at([0.021, 0.004, 0.155], null, () => m.side(rect(-0.081, -0.008, 0.081, 0.008, 0.003), 0.0045, { bevel: 0.001 }));
        m.use(F.steelDark);
        m.at([0.0232, 0.004, 0.155], null, () => m.side(slot(-0.046, 0, 0.046, 0, 0.0018), 0.0006, { bevel: 0.0002 }));
      });
      m.use(BLUE);
      m.lathe([[TUBE_R, 0.117], [0.023, 0.116], [0.0245, 0.112], [0.0245, 0.092], [0.022, 0.09]], 28);
      m.use({ ...F.brass, color: 0x99704c });
      m.lathe([[0.024, 0.112], [0.025, 0.111], [0.025, 0.106], [0.024, 0.105]], 28);
    });
  });
}

/** Moulded handguard. A high saddle around the magazine falls away under the
 * barrel. The grip swells at the rear stop and blends into a long smooth nose. */
function forendGrooved(m: Mesher): void {
  const ring = (z: number, w: number, bottom: number) => {
    const pts: [number, number, number][] = [];
    const point = (x: number, y: number) => pts.push([x / 1000, y / 1000, z / 1000]);
    // Follow the barrel seat from the right, then wrap around the palm.
    point(w, 19);
    point(w - 2, 27);
    point(22, 31);
    point(18, 30);
    point(11, 23);
    point(0, 21);
    point(-11, 23);
    point(-18, 30);
    point(-22, 31);
    point(-w + 2, 27);
    point(-w, 19);
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI * i / 12;
      point(-w * Math.cos(a), -9 - (bottom - 9) * Math.sin(a));
    }
    return pts;
  };
  m.use(GRIP);
  m.loft([
    ring(-161, 26, 26), ring(-159, 29, 30), ring(-151, 30, 31),
    ring(-67, 30, 31), ring(-53, 32, 34), ring(-40, 34, 36),
    ring(73, 34, 36), ring(82, 36, 38), ring(87, 39, 41),
    ring(98, 39, 41), ring(103, 36, 38), ring(105, 32, 34),
  ], { capStart: true, capEnd: true });
  m.use(PLUM);
  m.mirror(() => {
    // Tapered ribs moulded into the sides, with a smooth strip below the barrel.
    for (let i = 0; i < 12; i++) {
      const z = 0.072 - 0.01 * i;
      m.at([0.034, 0, z], null, () => m.side(slot(0, -0.012, 0, 0.021, 0.0027, 4), 0.004, { bevel: 0.0015 }));
    }
    m.at([0.03, 0.006, -0.112], null, () => m.side(slot(-0.035, 0, 0.035, 0, 0.0012), 0.0016, { bevel: 0.0006 }));
  });
}

/** Both replacement pumps wrap around the magazine, with scalloped upper
 * edges under the barrel. Stations in mm. The side flute on the slick grip
 * and the raised ribs fade out before the barrel seat. */
function pumpSection(z: number, w: number, depth: number, rib = 0, flute = 0) {
  const pts: [number, number, number][] = [];
  const point = (x: number, y: number) => pts.push([x / 1000, y / 1000, z / 1000]);
  const flank = [
    [w + rib, -7], [w + rib - flute * 0.35, -2], [w + rib - flute, 4],
    [w + rib - flute, 9], [w + rib * 0.85 - flute * 0.3, 15],
    [w - 1 + rib * 0.4, 21], [w - 4, 26], [20, 29], [16, 28], [10, 23],
  ] as const;
  for (const [x, y] of flank) point(x, y);
  point(0, 21);
  for (const [x, y] of [...flank].reverse()) point(-x, y);
  for (let i = 1; i < 12; i++) {
    const a = Math.PI * i / 12;
    point(-(w + rib) * Math.cos(a), -7 - (depth + rib - 7) * Math.sin(a));
  }
  return pts;
}

/** A heavy blued slide. The corrugations roll continuously under the palm. */
function forendRibbed(m: Mesher): void {
  const ring = pumpSection;
  const grip = [ring(-148, 26, 27), ring(-145, 33, 34), ring(-140, 37, 38),
    ring(-134, 38, 39), ring(-128, 37, 38), ring(-123, 33, 34)];
  for (let i = 0; i < 14; i++) {
    const z = -120 + i * 14;
    grip.push(ring(z, 32, 33), ring(z + 2.5, 32, 33, 4.2), ring(z + 6.5, 32, 33, 4.6),
      ring(z + 10.5, 32, 33, 4.2), ring(z + 13, 32, 33));
  }
  grip.push(ring(78, 33, 34), ring(84, 38, 39), ring(91, 39, 40), ring(96, 37, 38), ring(100, 29, 30));
  m.use({ ...BLUE, color: 0x53545a, rough: 0.38 });
  m.loft(grip, { capStart: true, capEnd: true });
  m.use(F.blued);
  m.lathe([[0.024, -0.147], [0.025, -0.15], [0.024, -0.155], [TUBE_R, -0.156]], 28);
  m.mirror(() => {
    screwX(m, 0.0376, 0.002, -0.134, 1, 0.0048, BROWN_STEEL);
    screwX(m, 0.0384, 0.002, 0.09, 1, 0.0048, BROWN_STEEL);
  });
}

/** Short phenolic grip, with a flared finger stop and a thumb hollow on each side. */
function forendSlick(m: Mesher): void {
  const ring = pumpSection;
  m.use({ ...PLUM, color: 0x583931, rough: 0.32 });
  m.loft([
    ring(-89, 26, 26), ring(-86, 33, 36), ring(-81, 36, 40), ring(-76, 36, 40),
    ring(-71, 34, 37), ring(-64, 32, 34), ring(-55, 31, 33, 0, 2),
    ring(-41, 31, 33, 0, 5), ring(-18, 31, 33, 0, 5.5), ring(39, 31, 32, 0, 5.5),
    ring(57, 31, 32, 0, 4), ring(71, 32, 33, 0, 1), ring(81, 32, 33),
    ring(88, 30, 31), ring(92, 26, 27),
  ], { capStart: true, capEnd: true });
  m.use(F.blued);
  m.lathe([[0.023, -0.088], [0.024, -0.09], [0.024, -0.094], [TUBE_R, -0.096]], 28);
  m.mirror(() => screwX(m, 0.0316, 0.002, 0.078, 1, 0.0036, BLUE));
}

/** Cylindrical lamp and laser clamped to opposite flats of the barrel band.
 * Both have a recessed lens and a rubber tail switch. */
function sideMount(m: Mesher, laser: boolean): void {
  const side = laser ? 1 : -1;
  const r = laser ? 0.0105 : 0.012;
  m.part(laser ? 'lam' : 'light', [side * 0.042, 0.023, BAND - 0.03], () => {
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

function buildMattock(kit: Kit): { model: Model; dotLook: NonNullable<ViewDef['mods']>['mattockDot'] } {
  const m = kit.mesher();
  m.bevel = 0.0016;
  receiver(m);
  grip(m);
  rodStock(m);
  walnutStock(m);
  barrel(m);
  tubeExt(m);
  sawn(m);
  longBarrel(m);
  brake(m);
  duckbill(m);
  poundChoke(m);
  windowShells(m);
  pump(m);

  // Low saddle that wraps the receiver arch and supports the entire optic deck.
  m.part('rmrBase', [0, 0.0845, -0.075], () => {
    m.use(BLUE);
    m.front(poly([[-0.023, -0.016], [-0.021, -0.004, 0.005], [-0.016, 0.004, 0.003],
      [0.016, 0.004, 0.003], [0.021, -0.004, 0.005], [0.023, -0.016]], 0.0015), 0.057, { bevel: 0.0012 });
    m.use(F.blued);
    m.at([0, 0.0037, 0], null, () => m.top(rect(-0.017, -0.026, 0.017, 0.026, 0.004), 0.003, { bevel: 0.0008 }));
    m.mirror(() => {
      for (const z of [-0.017, 0.017]) screwX(m, 0.0215, -0.008, z, 1, 0.0035, BROWN_STEEL);
    });
  });
  const dotLook = openReflex(m, [0, 0.0895, -0.075], { name: 'rmr', scale: 1.22, relief: 0.25, finish: BLUE, accent: BROWN_STEEL });

  // The bolt, seen through the port: rides with the forend.
  m.part('bolt', [0.019, BORE - 0.008, -0.088], () => {
    m.use(F.steel);
    m.box(0.013, 0.034, 0.11, 0.003);
    m.use(F.steelDark);
    m.at([0.0065, -0.007, -0.003], null, () => m.side(slot(-0.045, 0, 0.038, 0, 0.0018), 0.001, { bevel: 0.0004 }));
    m.use(F.blued);
    m.at([0.007, 0.009, -0.035], null, () => m.side(rect(-0.02, -0.004, 0.02, 0.004, 0.002), 0.003, { bevel: 0.001 }));
    screwX(m, 0.0085, 0.009, -0.024, 1, 0.002, F.steel);
    m.part('greaseBolt', [0, 0, 0], () => {
      m.use(F.steel);
      m.at([0.004, 0, 0], null, () => m.side(rect(-0.055, -0.018, 0.055, 0.018, 0.007), 0.01, { bevel: 0.0014 }));
      m.use(BLUE);
      m.at([0.009, 0, 0], null, () => {
        m.side(slot(-0.043, -0.01, 0.042, -0.01, 0.0014), 0.0007, { bevel: 0.00025 });
        for (let i = 0; i < 5; i++) {
          const z = -0.012 + i * 0.009;
          m.side(slot(z, -0.004, z + 0.006, 0.012, 0.0018), 0.0009, { bevel: 0.0004 });
        }
      });
      screwX(m, 0.009, 0.004, -0.032, 1, 0.004, BROWN_STEEL);
    });
  });
  m.part('trigger', [0, -0.03, 0.006], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.004, 0.002], [0.004, 0.002], [0.003, -0.012, 0.003], [0.005, -0.026, 0.002], [0.0005, -0.0275, 0.0012], [-0.004, -0.012, 0.004]], 0.001), 0.008, { bevel: 0.0008 });
  });
  // The shell in the hand during a reload, one a load. Its part origin is the shell's head.
  for (const load of LOADS) m.part(`shell_${load}`, [0, -0.06, -0.06], () => shell23(m, MARK[load]));

  // Light and laser on the band's flanks, ahead of the forend's travel.
  sideMount(m, false);
  sideMount(m, true);

  const model = new Model(m, kit.mats, {
    glows: { sight: [0x9cff3a, 6], dot: OPTIC_GLOWS.dot, torch: TORCH, laser: LASER_GLOW },
    screens: { ammo: [240, 22] },
  });
  lamSocket(model);
  model.socket('muzzle', [0, BORE, MUZZLE - 0.002]);
  model.socket('muzzleLong', [0, BORE, MUZZLE_LONG - 0.002]);
  model.socket('muzzleSawn', [0, BORE, MUZZLE_SAWN - 0.002]);
  model.socket('muzzleBrake', [0, 0, -0.106], [0, 0, 0], 'brake');
  model.socket('muzzleDuckbill', [0, 0, DUCK_MOUTH - 0.006], [0, 0, 0], 'duckbill');
  model.socket('muzzlePound', [0, 0, POUND_LIP - 0.004], [0, 0, 0], 'pound');
  model.socket('eject', [0.031, BORE + 0.004, -0.09]);
  // On the pistol grip's part, so the walnut stock can move the hand onto its own wrist (`mods` below).
  model.hand('gripR', [0.022, -0.074, 0.092], [0, -0.96, 0.27], [-0.3, -0.25, -0.92], 'pistolGrip');
  // On the near flank of the deep forend, a little forward of its middle, so the hand shows round it at the hip.
  model.support('pumpL', [-0.016, -0.033, -0.04], 'pump');
  model.hand('shellHold', [-0.02, -0.008, 0.01], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'shell_buck');
  // Barrel mods also change the sight point, but only the optic replaces the rear notch.
  return { model, dotLook: { ...dotLook, also: 'rmrBase', hides: 'rearSight' } };
}

/** The load the gun has in it, by its fitted ammo mod. */
function loadOf(a: Anim): Load {
  for (const load of LOADS) if (load !== 'buck' && a.mods?.has(LOAD_MOD[load])) return load;
  return 'buck';
}

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.08, 0.36);
  // The pump: straight back along the tube and home, at weapons/mattock.ts `PUMP`, or MATTOCK_GREASE of it greased. The gun
  // dips its muzzle a touch as the hand hauls the forend, and comes back level: no roll, no twist.
  const cycle = a.mods?.has('mattockGrease') ? MATTOCK_GREASE : 1;
  const t = a.sinceFire / cycle;
  let rack = t < PUMP.home + 0.05 ? hold(t, PUMP.start, PUMP.back, PUMP.turn, PUMP.home) : 0;
  a.gunP.z += rack * 0.016;
  a.gunR.x -= rack * 0.02;
  a.glow('sight', 1);
  a.glow('dot', 1);

  if (a.draw < 1) rack = Math.max(rack, hold(a.draw, 0.3, 0.56, 0.62, 0.94));

  // The shell in the hand is the load fitted (the saddle shows it too, by `mods` below). All move together; one shows.
  const load = loadOf(a);
  for (const l of LOADS) P[`shell_${l}`]!.visible = false;
  const shell = P[`shell_${load}`]!;
  const p = a.reload;
  if (p >= 0) {
    const dynamic = a.reloadShells > 0;
    const count = dynamic ? a.reloadShells : 4;
    const step = dynamic ? a.reloadStep : 0.17;
    const start = dynamic ? a.reloadStart : 0.1;
    const fetch = step * 0.7;
    const presentIn = Math.min(0.1, start * 0.85);
    const presentEnd = start + count * step;
    const presentOut = Math.min(1, presentEnd + (a.reloadFromEmpty ? 0.05 : Math.max(0.04, 1 - presentEnd)));
    // Tipped muzzle-up and drawn in to show the loading port underneath, never rolled.
    const present = hold(p, 0, presentIn, presentEnd, presentOut);
    const pushOut = step * 0.18;
    const seatDur = step * 0.35;
    let seat = 0;
    let hand = 0;
    for (let i = 0; i < count; i++) {
      // The shell seats at 0.72 of its step: where the owner's recording lands its clunk (`shellLead`, data.ts).
      const at = start + (i + 0.72) * step;
      const k = seg(p, at - fetch, at);
      if (p > at - fetch && p < at + pushOut) {
        const pushEnd = pushOut * 0.3;
        shell.visible = p < at + pushEnd;
        const u = inOut(k);
        // Up from the belt to under the port, then pushed up and forward into the tube.
        for (const l of LOADS) {
          const sh = P[`shell_${l}`]!;
          sh.position.x += (1 - u) * -0.14;
          sh.position.y += (1 - u) * -0.24 + u * 0.018;
          sh.position.z += (1 - u) * 0.1 + (p > at ? seg(p, at, at + pushEnd) * -0.06 : 0);
          sh.rotation.x += (1 - u) * 1.1;
          sh.rotation.y += (1 - u) * -0.45;
        }
        hand = Math.max(hand, hold(p, at - fetch, at - fetch + fetch * 0.38, at + pushOut * 0.6, at + pushOut * 1.4));
      }
      seat = Math.max(seat, p >= at ? thud(seg(p, at, at + seatDur)) : 0);
    }
    a.gunR.x += present * 0.22 + seat * 0.024;
    a.gunP.x -= present * 0.03;
    a.gunP.y += present * 0.04 + seat * 0.006;
    a.gunP.z += present * 0.05;

    if (a.reloadFromEmpty) {
      // The rack from empty, in the reload's last `RELOAD.emptyRack` s: back by `EMPTY_RACK.back`, home by `EMPTY_RACK.home`.
      const tail = 1 - presentEnd;
      const w = (s: number) => presentEnd + (s / RELOAD.emptyRack) * tail;
      const last = hold(p, w(EMPTY_RACK.back - 0.11), w(EMPTY_RACK.back), w(EMPTY_RACK.back + 0.06), w(EMPTY_RACK.home));
      rack = Math.max(rack, last);
      a.gunR.x -= last * 0.03;
      a.gunP.z += last * 0.012;
    }

    a.left.fingerRate = 42;
    a.left.to('shellHold', hand);
    a.left.shape(HANDS.pinch, hand);
  }
  P.pump!.position.z += rack * PUMP.travel;
  P.bolt!.position.z += rack * PUMP.travel;
}

export function mattockDef(kit: Kit): ViewDef {
  const { model, dotLook } = buildMattock(kit);
  return {
    id: 'mattock',
    model,
    pos: [0.15, -0.122, -0.4],
    rot: [0.03, 0.08, 0],
    // ADS: the post's bead through the notch.
    // Each barrel keeps the eye about 0.15 m behind the notch.
    sight: [0, 0.0915, MUZZLE + 0.04], rear: [0, 0.0915, 0.045], relief: 0.9,
    // A big shove back and up, no roll and no yaw (the owner's rule for gun animations).
    recoil: { back: 0.092, lift: 0.02, pitch: 0.17, yaw: 0, roll: 0, omega: 24, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'pumpL', pose: HANDS.support },
    // Times the shot's recoil (1.8): about the pump's 0.09 a shot.
    heatPerShot: 0.05,
    animate: clip,
    readout: a => drawCount(a, 'ammo', 0, a.magSize, '#9cff3a'),
    mods: {
      mattockDot: dotLook,
      // The brake takes the place of whichever crown or choke is on the barrel fitted, and the long and sawn-off barrels move it.
      mattockBrake: { part: 'brake', hides: ['crown', 'sawnCrown', 'longChoke'], muzzle: 'muzzleBrake' },
      // The duckbill takes the brake's place (one muzzle device), over whichever crown or choke is on.
      mattockDuckbill: { part: 'duckbill', hides: ['crown', 'sawnCrown', 'longChoke'], muzzle: 'muzzleDuckbill' },
      // The Pound of Flesh likewise: a muzzle device, over whichever crown or choke is on.
      mattockPound: { part: 'pound', hides: ['crown', 'sawnCrown', 'longChoke'], muzzle: 'muzzlePound' },
      mattockLong: {
        part: 'longBarrel', hides: 'baseBarrel', muzzle: 'muzzleLong',
        sight: [0, 0.0915, LONG_POST], rear: [0, 0.0915, 0.045], relief: 1.18,
        moves: { part: 'brake', z: MUZZLE_LONG - MUZZLE },
        alsoMoves: [{ part: 'duckbill', z: MUZZLE_LONG - MUZZLE }, { part: 'pound', z: MUZZLE_LONG - MUZZLE },
          { part: 'notchL', x: 0.00022 }, { part: 'notchR', x: -0.00022 }],
      },
      mattockTube: { part: 'tubeExt', hides: 'tubeStd' },
      // The short barrel brings the extension cap back and omits the middle section.
      mattockSawn: {
        part: 'sawn', hides: ['baseBarrel', 'tubeLink'], muzzle: 'muzzleSawn',
        sight: [0, 0.0915, MUZZLE_SAWN + 0.04], rear: [0, 0.0915, 0.045], relief: 0.82,
        moves: { part: 'brake', z: MUZZLE_SAWN - MUZZLE },
        alsoMoves: [{ part: 'duckbill', z: MUZZLE_SAWN - MUZZLE }, { part: 'pound', z: MUZZLE_SAWN - MUZZLE },
          { part: 'tubeCap', z: MUZZLE_SAWN - MUZZLE }, { part: 'notchL', x: -0.00008 }, { part: 'notchR', x: 0.00008 }],
      },
      mattockGrease: { part: 'greaseBars', also: 'greaseBolt' },
      // The wooden stock has its own wrist: the pistol grip comes off, and the firing hand moves onto the wrist.
      mattockWalnut: { part: 'walnutStock', hides: ['rodStock', 'pistolGrip', 'heel'], alsoMoves: [{ part: 'pistolGrip', y: 0.02, z: 0.012 }] },
      mattockRibbed: { part: 'forendRibbed', hides: 'forendStd' },
      mattockSlick: { part: 'forendSlick', hides: 'forendStd' },
      mattockLight: { part: 'light' },
      mattockLam: { part: 'lam', laser: 'lam' },
      // The loads: the shells in the flank windows wear the load's mark (the shell in the hand follows, in the clip).
      mattockSlug: { part: 'window_slug', hides: 'window_buck' },
      mattockRubber: { part: 'window_rubber', hides: 'window_buck' },
      mattockDragon: { part: 'window_dragon', hides: 'window_buck' },
      mattockFlechette: { part: 'window_flechette', hides: 'window_buck' },
      mattockFlash: { part: 'window_flash', hides: 'window_buck' },
    },
  };
}
