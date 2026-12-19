/**
 * The Piledriver: a heavy machine gun, carried, and the second gun on key 8. A long slab of receiver under a hinged feed
 * cover, a fluted barrel as thick as the Trommel's whole spindle running out through a pierced jacket to a brake the size
 * of a fist, a steel belt box hung on the left with the belt climbing out of it into the feed, and a charging handle
 * that takes the whole hand. Parkerized steel and olive, nothing bright but the brass.
 *
 * The barrel is recoil operated, so it is a part and jumps back in the jacket on every round, and the belt steps a link
 * with it. Origin at the top of the grip.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, slot, slotRow } from '../kit/shapes';
import { hexBolt, hexX, knurl, rail, rivet, screwX, screwY, serrations } from '../kit/details';
import { OPTIC_GLOWS, acog, acogShade, holoSight, redDot } from './optics';
import { PILEDRIVER_BRAKE } from '../../piledriver';
import { bakeModAo } from './modAo';
import { animatePiledriver, CHARGE_TRAVEL, LINK_NAMES, PATH, WINDOW } from './piledriverMotion';
import type { ViewDef } from '../def';
import { HANDS } from '../poses';

const BORE = 0.056;
/** Half width of the receiver. */
const HALF = 0.029;
const RECEIVER_FRONT = -0.2;
const JACKET_FRONT = -0.4;
const MUZZLE = -0.98;
const POST = -0.545;
const PLATE = { ...F.parkerized, color: 0x535454, metal: 0.49, wear: 0.3 };
const DARK = { ...F.parkerized, color: 0x303133, wear: 0.23 };
const BRIGHT = { ...F.steel, color: 0x908e84, metal: 0.72, rough: 0.4 };
const ENAMEL = { ...F.olive, color: 0x565b3b, metal: 0.28, wear: 0.32 };
const PAINT = 0xc6bda0;
const PAINT_STEEL = { ...F.parkerized, color: PAINT, wear: 0 };
const REAR = 0.1;
const SIGHT = 0.138;
const PEEP = 0.005;
const BOX_X = -0.084;
const FEED_Z = -0.085;
/** The optics' rail: its foot on the receiver's top, its front clear of the feed cover's swing. Optics sit on its teeth. */
const RAIL_BASE = 0.096;
const RAIL_FRONT = -0.005;
const RAIL_TOP = RAIL_BASE + 0.0074;

function receiver(m: Mesher): void {
  m.use(DARK);
  // The box: riveted side plates as long as a forearm, square at the back where the buffer sits.
  m.side(poly([[0.17, 0.012], [0.174, 0.086, 0.006], [0.16, 0.096, 0.006], [RECEIVER_FRONT, 0.096, 0.004], [RECEIVER_FRONT, 0.012, 0.004]], 0.003), HALF * 2, { bevel: 0.0026 });
  // Trunnion block the barrel screws into, proud of the box on every side.
  m.use(F.steelDark);
  m.at([0, BORE, RECEIVER_FRONT - 0.012], null, () => m.box(HALF * 2 + 0.012, 0.094, 0.036, 0.003, 0.006));
  // Raised rails frame the charging slot. The rivets sit on the flanges, clear of the moving shoe.
  m.mirror(() => {
    for (const y of [0.019, 0.087]) {
      m.use(PLATE);
      m.at([HALF, y, -0.015], null, () => m.side(rect(-0.181, -0.006, 0.182, 0.006, 0.004), 0.005, { bevel: 0.001 }));
      for (let i = 0; i < 7; i++) m.at([HALF + 0.0025, y, 0.154 - i * 0.056], [0, Math.PI / 2, 0], () => rivet(m, 0.0033, BRIGHT));
    }
    m.use(PLATE);
    for (const z of [-0.181, 0.157]) {
      m.at([HALF, 0.053, z], null, () => m.side(poly([[-0.011, -0.029], [0.011, -0.029], [0.01, 0.027],
        [-0.012, 0.027], [-0.017, 0.009], [-0.017, -0.009]], 0.004), 0.008));
      hexX(m, HALF + 0.004, 0.054, z, 1, 0.006, BRIGHT);
      m.use(PLATE);
    }
  });
  m.use(PLATE);
  m.at([-HALF, 0, 0], null, () => m.side(poly([[-0.145, 0.025], [0.147, 0.025], [0.147, 0.081],
    [-0.025, 0.081], [-0.042, 0.062], [-0.145, 0.062]], 0.005), 0.005,
    { holes: [slot(0.011, 0.043, 0.126, 0.043, 0.009)], bevel: 0.0012 }));
  m.use(F.black);
  m.at([-0.0292, 0, 0], null, () => m.side(slot(0.011, 0.043, 0.126, 0.043, 0.009), 0.0007, { bevel: 0 }));
  m.use(DARK);
  m.at([-0.032, 0.068, 0.07], null, () => m.side(rect(-0.066, -0.011, 0.066, 0.011, 0.004), 0.003, { bevel: 0.0008 }));
  for (const z of [0.011, 0.129]) screwX(m, -0.0335, 0.068, z, -1, 0.0028, BRIGHT);
  m.at([-0.0337, 0.068, 0.07], [0, -Math.PI / 2, 0], () => m.decal('piledriver', 0.096, 0.016, PAINT));
  m.at([-0.0317, 0.051, -0.087], [0, -Math.PI / 2, 0], () => m.decal('cal127', 0.068, 0.011, PAINT));
  m.at([-0.0317, 0.035, -0.087], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.054, 0.006, PAINT));
  m.use(F.black);
  // The bolt runs behind the port surround and into the rear pocket.
  m.at([HALF + 0.0003, 0.05, -0.04], null, () => m.side(rect(-0.05, -0.014, 0.05, 0.014, 0.005), 0.001, { bevel: 0 }));
  m.use(PLATE);
  m.at([0.034, 0.05, 0], null, () => m.side(poly([[-0.104, -0.021], [0.114, -0.021], [0.13, -0.006],
    [0.13, 0.017], [0.116, 0.024], [-0.104, 0.024]], 0.005), 0.004,
    { holes: [rect(-0.089, -0.012, 0.009, 0.012, 0.004)], bevel: 0.001 }));
  for (const z of [0.028, 0.101]) hexX(m, 0.036, 0.051, z, 1, 0.0045, BRIGHT);

  // The buffer nut, lock ring and two retaining bolts are right under the eye at hip height.
  m.use(PLATE);
  m.at([0, 0.054, 0.177], null, () => {
    m.front(poly([[-0.034, -0.035], [-0.025, -0.046], [0.025, -0.046], [0.034, -0.035],
      [0.034, 0.031], [0.022, 0.044], [-0.022, 0.044], [-0.034, 0.031]], 0.005), 0.017, { bevel: 0.002 });
    m.mirror(() => {
      for (const y of [-0.031, 0.031]) m.at([0.021, y, 0.0086], null, () => hexBolt(m, 0.0045, BRIGHT));
    });
  });
  m.use({ ...F.blued, wear: 0.12, rough: 0.39 });
  m.at([0, 0.056, 0], null, () => {
    m.lathe([[0.021, 0.244], [0.021, 0.211], [0.024, 0.207], [0.024, 0.196],
      [0.028, 0.193], [0.028, 0.184]], 32);
    m.at([0, 0, 0.201], null, () => knurl(m, 0.025, 0.01, BRIGHT, 30, 0.001));
    m.use(PLATE);
    m.at([0, 0, 0.236], null, () => m.pipe(0.023, 0.019, 0.011, 24));
  });
  m.use(F.rubber);
  m.at([0, 0.056, 0.25], null, () => m.front(rect(-0.026, -0.05, 0.026, 0.05, 0.014), 0.026, { bevel: 0.005 }));

  m.use(F.polymerStipple);
  m.at([0, 0.056, 0.262], null, () => m.front(rect(-0.021, -0.044, 0.021, 0.044, 0.012), 0.005));
  m.use(F.rubber);
  for (let i = -4; i <= 4; i++) m.at([0, 0.056 + i * 0.008, 0.265], null, () =>
    m.front(slot(-0.014, 0, 0.014, 0, 0.002, 3), 0.003, { bevel: 0.0007 }));

  // Guides stop short of the round noses and rims. The feed pawl traverses beneath the lid.
  m.use(PLATE);
  m.at([-0.018, 0.094, FEED_Z], null, () => m.top(rect(-0.044, -0.055, 0.045, 0.055, 0.006), 0.006));
  m.use(BRIGHT);
  for (const z of [-0.137, -0.033]) m.at([-0.013, 0.1, z], null, () => m.box(0.089, 0.008, 0.005, 0.0012));
  m.part('pawl', [0, 0.097, FEED_Z], () => {
    m.use(F.blued);
    for (const z of [-0.023, 0.02]) m.at([0, 0, z], null, () => m.box(0.032, 0.003, 0.008, 0.0009));
  });

  // A rail on the receiver behind the feed cover, for the shop's optics (weapons/mods.ts), clear of the cover's swing.
  m.at([0, RAIL_BASE, 0], null, () => rail(m, RAIL_FRONT, 0.142, 0.0212, F.parkerized));
  // M1919-style ladder. Keep the windage drum down at the pivot, out of the sight picture.
  m.part('ladder', [0, RAIL_TOP, REAR], () => {
    m.use(DARK);
    m.front(poly([[-0.012, -0.004], [0.012, -0.004], [0.012, 0.005], [0.008, 0.009],
      [-0.008, 0.009], [-0.012, 0.005]], 0.0014), 0.022, { bevel: 0.0008 });
    m.at([0, 0.007, 0], [0, Math.PI / 2, 0], () => {
      m.use(PLATE);
      m.cyl(0.0038, 0.027, 18, 0.0004);
      m.at([0, 0, 0.015], null, () => {
        m.cyl(0.0051, 0.005, 20, 0.0004);
        knurl(m, 0.0056, 0.004, DARK, 20, 0.00055);
      });
    });
    screwX(m, -0.0135, 0.007, 0, -1, 0.0027, BRIGHT);
    // A thin graduated left limb and an exposed elevation screw on the right.
    m.use(PLATE);
    m.front(poly([[-0.01, 0.006], [-0.007, 0.006], [-0.007, 0.063],
      [0.011, 0.063], [0.011, 0.066], [-0.01, 0.066]], 0.0008), 0.004, { bevel: 0.00042 });
    m.use(PAINT_STEEL);
    for (let i = 0; i < 17; i++) {
      const wide = i % 4 === 0;
      m.at([wide ? -0.0085 : -0.00805, 0.012 + i * 0.003, 0.00204], null, () =>
        m.box(wide ? 0.0023 : 0.0014, 0.00036, 0.00014, 0));
    }
    m.at([0.0086, 0, 0], [-Math.PI / 2, 0, 0], () => {
      m.use(F.steelDark);
      m.at([0, 0, 0.037], null, () => m.cyl(0.0014, 0.059, 12, 0));
      m.at([0, 0, 0.068], null, () => {
        m.use(PLATE);
        m.cyl(0.0042, 0.0046, 16, 0.0004);
        knurl(m, 0.0046, 0.0032, DARK, 16, 0.0005);
      });
    });
    // Open peep in the sliding carriage, enlarged slightly for the gameplay camera.
    m.at([0, SIGHT - RAIL_TOP, 0], null, () => {
      m.use(DARK);
      m.front(poly([[-0.011, -0.004], [-0.006, -0.004], [-0.003, -0.0065], [0.003, -0.0065],
        [0.006, -0.004], [0.011, -0.004], [0.011, 0.004], [0.006, 0.004], [0.003, 0.0065],
        [-0.003, 0.0065], [-0.006, 0.004], [-0.011, 0.004]], 0.0012), 0.005,
        { holes: [circle(0, 0, PEEP, 32)], bevel: 0.00045 });
      m.use({ ...F.blued, rough: 0.54, wear: 0.12 });
      m.at([0, 0, 0.003], null, () => m.lathe([[PEEP, 0.001], [0.0063, 0.001], [0.0063, -0.001],
        [PEEP, -0.001], [PEEP, 0.001]], 32, { chamfer: 0.00022 }));
      m.use(PAINT_STEEL);
      m.at([-0.0086, 0, 0.00254], null, () => m.box(0.003, 0.00045, 0.00014, 0));
    });
  });

  // Fire control housing, pistol grip and the guard.
  m.use(DARK);
  m.side(poly([[0.11, 0.0125], [0.112, 0.0, 0.004], [0.092, -0.01, 0.004], [-0.05, -0.01, 0.003], [-0.056, 0.0125]], 0.002), 0.04, { bevel: 0.0018 });
  const front = curve([[0.02, 0.0], [0.021, -0.024], [0.027, -0.042], [0.03, -0.06], [0.037, -0.08], [0.044, -0.1], [0.047, -0.116]], 4);
  const back = curve([[0.105, -0.116], [0.099, -0.082], [0.09, -0.048], [0.085, -0.022], [0.078, 0.0]], 4);
  m.use(F.polymerStipple);
  m.side([...front, [0.048, -0.122], [0.103, -0.122], ...back], 0.035, { bevel: 0.0045, smooth: 50 });
  m.use(F.steelDark);
  m.at([0, -0.1245, 0.076], null, () => m.box(0.035, 0.005, 0.058, 0.0013, 0.003));
  const guardOut = poly([[-0.04, -0.0085], [-0.044, -0.032, 0.006], [-0.026, -0.046, 0.008], [0.03, -0.046, 0.008], [0.052, -0.014, 0.004], [0.052, -0.008]], 0.002);
  const guardIn = poly([[-0.036, -0.0105], [-0.039, -0.031, 0.005], [-0.024, -0.0425, 0.005], [0.027, -0.0425, 0.005], [0.047, -0.0135, 0.003], [0.047, -0.0105]], 0.002);
  m.side(guardOut, 0.014, { bevel: 0.0009, holes: [guardIn] });
}

function jacket(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    // Barrel support: eight slotted plates in a cage round the barrel, between two collars. The barrel is seen through it.
    m.use(DARK);
    const rear = RECEIVER_FRONT - 0.03;
    const len = rear - JACKET_FRONT;
    m.at([0, 0, rear - 0.008], null, () => m.pipe(0.0345, 0.0225, 0.016, 24));
    for (let i = 0; i < 8; i++) {
      // Each plate's own Y is the way out from the bore, so its slots are cut through to the barrel.
      const a = (i / 8) * Math.PI * 2;
      m.at([Math.cos(a) * 0.03, Math.sin(a) * 0.03, rear - len / 2], [0, 0, a - Math.PI / 2], () => {
        m.top(rect(-0.0126, -len / 2, 0.0126, len / 2, 0.002), 0.004, { bevel: 0.0012, holes: slotRow(0, -len / 2 + 0.03, 0, len / 2 - 0.03, 4, 0.028, 0.013, Math.PI / 2) });
      });
    }
    m.use(F.steelDark);
    m.at([0, 0, JACKET_FRONT + 0.008], null, () => m.pipe(0.037, 0.0225, 0.016, 24));
    m.use(BRIGHT);
    for (const z of [-0.247, -0.383]) m.at([0, 0, z], null, () => m.pipe(0.034, 0.028, 0.005, 28));
    m.mirror(() => hexX(m, 0.0365, 0, -0.392, 1, 0.005, BRIGHT));
    // Carry handle on the front collar, folded to the left.
    m.use(F.steelDark);
    m.tube([[-0.02, 0.03, JACKET_FRONT + 0.008], [-0.052, 0.056, JACKET_FRONT + 0.008], [-0.058, 0.058, JACKET_FRONT + 0.07], [-0.03, 0.036, JACKET_FRONT + 0.078]], 0.005, { seg: 8, samples: 16, tension: 0.4 });
    for (const z of [-0.392, -0.322]) {
      m.use(PLATE);
      m.at([-0.025, 0.026, z], [0, 0, 0.75], () => m.box(0.016, 0.023, 0.016, 0.002));
      hexX(m, -0.034, 0.032, z, -1, 0.0045, BRIGHT);
    }
    m.use(F.walnut);
    m.tube([[-0.0565, 0.058, JACKET_FRONT + 0.018], [-0.0585, 0.059, JACKET_FRONT + 0.062]], 0.0105, { seg: 16, samples: 4 });
  });
  // Front grip hung under the jacket, for the hand that holds the muzzle down.
  m.use(F.steelDark);
  m.at([0, BORE - 0.038, -0.31], null, () => m.box(0.036, 0.021, 0.06, 0.002, 0.004));
  m.mirror(() => {
    for (const z of [-0.328, -0.292]) screwX(m, 0.018, 0.017, z, 1, 0.003, BRIGHT);
    m.use(F.rubber);
    for (let i = 0; i < 6; i++) m.at([0.0165, -0.017 - i * 0.011, -0.31], null, () =>
      m.side(slot(-0.015, 0, 0.015, 0, 0.002, 3), 0.003, { bevel: 0.0006 }));
  });
  m.use(F.polymerStipple);
  m.at([0, BORE - 0.047, -0.31], null, () => {
    const f = curve([[-0.02, 0], [-0.0235, -0.03], [-0.0245, -0.06], [-0.02, -0.098]], 4);
    const b = curve([[0.024, -0.098], [0.026, -0.06], [0.024, -0.03], [0.02, 0]], 4);
    m.side([...f, ...b], 0.033, { bevel: 0.0036, smooth: 50 });
  });
  m.use(F.steelDark);
  m.at([0, BORE - 0.148, -0.308], null, () => m.box(0.035, 0.006, 0.05, 0.0014, 0.003));
}

/** The old short, square brake. The sides are continuous around the windows, with the webs recessed inside. */
function brake(m: Mesher): void {
  const { half, back } = PILEDRIVER_BRAKE;
  const length = 0.072;
  const black = { ...F.barrelBlack, wear: 0.22, rough: 0.49 };
  m.use(black);
  const windows = back.map(z => rect(z - 0.006, -0.013, z + 0.006, 0.013, 0.0028));
  m.mirror(() => m.at([half - 0.003, 0, 0], null, () =>
    m.side(rect(0, -0.018, length, 0.018, 0.004), 0.006, { holes: windows, bevel: 0.001 })));
  const deck = rect(-0.026, 0, 0.026, length, 0.003);
  m.at([0, 0.017, 0], null, () => m.top(deck, 0.006, {
    holes: back.map(z => rect(-0.015, z - 0.0045, 0.015, z + 0.0045, 0.002)), bevel: 0.001,
  }));
  m.at([0, -0.017, 0], null, () => m.top(deck, 0.006, { bevel: 0.0012 }));
  const bore = circle(0, 0, 0.008, 24);
  for (let i = 0; i <= back.length; i++) {
    const start = i === 0 ? 0 : back[i - 1]! + 0.006;
    const end = i === back.length ? length : back[i]! - 0.006;
    m.use(i === 0 || i === back.length ? black : F.black);
    m.at([0, 0, (start + end) / 2], null, () =>
      m.front(rect(-0.0235, -0.0145, 0.0235, 0.0145, 0.002), end - start, { holes: [bore], bevel: 0.0009 }));
  }
  // Turned bore lip, faceted locknut and a thin steel witness ring.
  m.use(F.blued);
  m.lathe([[0.008, 0.001], [0.008, -0.0008], [0.009, -0.0015], [0.011, -0.0015],
    [0.012, 0.0006]], 32, { chamfer: 0.00025 });
  m.at([0, 0, 0.079], null, () => m.front(poly([[-0.021, -0.009], [-0.011, -0.02], [0.011, -0.02],
    [0.021, -0.009], [0.021, 0.009], [0.011, 0.02], [-0.011, 0.02], [-0.021, 0.009]], 0.002), 0.015));
  m.use(BRIGHT);
  m.at([0, 0, 0.088], null, () => m.pipe(0.0195, 0.016, 0.004, 32));
}

function barrel(m: Mesher): void {
  // The barrel is its own part: it runs back in the jacket on every round.
  m.part('barrel', [0, BORE, 0], () => {
    m.use(F.barrel);
    const shoulder = MUZZLE + 0.114;
    const breech = POST - 0.027;
    m.lathe([[0.0215, -0.19], [0.0215, -0.42], [0.0185, -0.434], [0.0185, breech + 0.003],
      [0.015, breech - 0.005], [0.015, shoulder + 0.005], [0.019, shoulder - 0.002],
      [0.019, MUZZLE + 0.095], [0.017, MUZZLE + 0.092], [0.017, MUZZLE + 0.081]], 32);
    // Ten flutes run out into smooth shoulders at the post and the locknut.
    m.surface(100, 8, (u, v, out) => {
      const a = u * Math.PI * 2;
      const r = 0.0185 - 0.0025 * Math.max(0, Math.cos(10 * a)) * Math.min(1, 5 * v, 5 * (1 - v));
      out.set(r * Math.cos(a), r * Math.sin(a), shoulder - 0.002 + (breech + 0.005 - shoulder) * v);
    }, { wrapU: true });
    m.use(PLATE);
    m.at([0, 0, POST], null, () => m.pipe(0.024, 0.017, 0.026, 28));
    m.part('post', [0, 0, POST], () => {
      m.use(DARK);
      const tip = SIGHT - BORE;
      m.side(poly([[-0.014, 0.02], [0.014, 0.02], [0.007, 0.052], [0.006, 0.065],
        [-0.005, 0.065], [-0.005, 0.052]], 0.003), 0.009);
      m.mirror(() => hexX(m, 0.0045, 0.035, 0, 1, 0.0036, BRIGHT));
      m.use(F.blued);
      m.side(poly([[-0.005, 0.063], [0.005, 0.063], [0.0035, tip], [-0.002, tip]], 0.00035), 0.0032, { bevel: 0.00025 });
      m.glow('sight', () => m.at([0, tip - 0.002, 0.0038], null, () => m.box(0.0018, 0.0036, 0.0005, 0)));
    });
    m.at([0, 0, MUZZLE], null, () => brake(m));
  });
}

/** A stamped can with a rolled seam, over-centre latch and webbing keeper. Both share a feed mouth. */
function beltBox(m: Mesher, depth: number, length: number, big: boolean): void {
  const rear = 0.078;
  const z = rear - length / 2;
  m.use(ENAMEL);
  m.at([0, -depth / 2, z], null, () => m.top(rect(-0.04, -length / 2, 0.04, length / 2, 0.009), depth, { bevel: 0.003 }));
  m.use({ ...F.oliveDark, wear: 0.32 });
  for (const y of [-depth + 0.005, -0.004]) m.at([0, y, z], null, () =>
    m.top(rect(-0.042, -length / 2 - 0.002, 0.042, length / 2 + 0.002, 0.009), 0.009, { bevel: 0.0016 }));
  for (const at of [rear - 0.022, rear - length + 0.022]) {
    m.at([-0.04, 0, at], null, () => m.side(slot(0, -depth + 0.025, 0, -0.021, 0.007), 0.006, { bevel: 0.0018 }));
  }
  // Pressed X stiffens the broad panel below the stencil. Two raised folds meet at the centre.
  const half = (length - 0.088) / 2;
  const fold = 0.5 * (depth - 0.096);
  m.at([-0.04, -0.068 - fold, z], null, () => {
    m.side(poly([[-half, fold - 0.011], [-half, fold], [-half + 0.009, fold], [0, 0.008],
      [half - 0.009, fold], [half, fold], [half, fold - 0.011], [0.013, 0],
      [half, -fold + 0.011], [half, -fold], [half - 0.009, -fold], [0, -0.008],
      [-half + 0.009, -fold], [-half, -fold], [-half, -fold + 0.011], [-0.013, 0]], 0.004, 2), 0.008, { bevel: 0.002 });
  });
  m.at([-0.0404, -0.032, z], [0, -Math.PI / 2, 0], () => {
    m.decal('cal127', 0.094, 0.015, PAINT);
    m.at([0, -0.017, 0], null, () => m.decal('serial', 0.073, 0.008, PAINT));
  });
  m.at([0, -0.032, rear - length - 0.0004], [0, Math.PI, 0], () => m.decal('cal127', 0.059, 0.009, PAINT));
  m.use(PLATE);
  m.at([0, -0.014, rear - length - 0.002], [0, Math.PI / 2, 0], () => m.cyl(0.004, 0.06, 14));
  m.use(F.webbing);
  m.at([0.022, 0.002, z], null, () => m.box(0.017, 0.004, length, 0.0008));
  m.at([0.022, -depth / 2, rear + 0.002], null, () => m.box(0.017, depth, 0.004, 0.0008));
  m.use(PLATE);
  m.at([0.022, -0.032, rear + 0.005], null, () => {
    m.front(rect(-0.014, -0.02, 0.014, 0.018, 0.004), 0.004, { holes: [
      rect(-0.01, -0.016, 0.01, -0.004), rect(-0.01, 0.002, 0.01, 0.014),
    ], bevel: 0.0007 });
    m.at([0, -0.001, 0.003], null, () => rivet(m, 0.003, BRIGHT));
  });
  m.use(DARK);
  m.at([-0.013, -0.015, rear + 0.003], null, () => m.front(rect(-0.016, -0.016, 0.016, 0.016, 0.004), 0.005));
  m.use(BRIGHT);
  m.at([-0.013, -0.008, rear + 0.007], [0, Math.PI / 2, 0], () => m.cyl(0.0036, 0.032, 12));
  m.at([-0.013, -0.02, rear + 0.01], [0.13, 0, 0], () => m.front(rect(-0.009, -0.011, 0.009, 0.011), 0.003, { bevel: 0.0007 }));
  m.at([-0.013, -0.048, rear + 0.0005], null, () => m.decal('cal127', 0.044, 0.008, PAINT));
  m.at([-0.013, -0.06, rear + 0.0005], null, () => m.decal('serial', 0.038, 0.005, PAINT));
  if (!big) {
    m.use(F.oliveDark);
    for (const x of [-0.026, -0.003]) m.at([x, 0, rear], null, () => m.front(slot(0, -0.113, 0, -0.079, 0.006), 0.006));
    return;
  }
  // The longer can has a sight glass showing the cartridges after the exposed run.
  m.use(F.black);
  m.at([-0.013, -0.121, rear], null, () => m.front(rect(-0.015, -0.05, 0.015, 0.05, 0.006), 0.004));
  m.use(DARK);
  m.at([-0.013, -0.121, rear + 0.003], null, () => m.front(rect(-0.018, -0.053, 0.018, 0.053, 0.008), 0.005,
    { holes: [rect(-0.012, -0.048, 0.012, 0.048, 0.005)], bevel: 0.001 }));
  WINDOW.forEach((name, i) => m.part(name, [-0.013, -0.082 - 0.0195 * i, rear + 0.003], () => head(m)));
}

function head(m: Mesher): void {
  m.use(F.brass);
  m.lathe([[0.0028, 0], [0.0074, 0], [0.008, -0.0006], [0.008, -0.0023], [0.0068, -0.003]], 16, { chamfer: 0 });
  m.use(BRIGHT);
  m.cyl(0.0028, 0.0008, 12, 0);
}

function cartridge(m: Mesher, marked: boolean): void {
  head(m);
  m.use({ ...F.brass, color: 0xc3a35d, metal: 0.79 });
  m.lathe([[0.0068, -0.0029], [0.0068, -0.004], [0.008, -0.005], [0.0072, -0.054],
    [0.0055, -0.061], [0.0055, -0.068]], 14, { chamfer: 0 });
  m.use(F.copper);
  m.lathe([[0.0053, -0.068], [0.0053, -0.075], [0.0037, -0.085], [0, -0.096]], 12, { chamfer: 0 });
  // Paired rolled jaws joined by a flat spring and a tongue under the next case.
  m.use(marked ? BRIGHT : F.blued);
  for (const z of [-0.016, -0.046]) m.at([0, 0, z], null, () => m.cyl(0.0087, 0.009, 14, 0.00055));
  m.at([0, -0.0078, -0.031], null, () => m.box(0.008, 0.002, 0.032, 0.0005));
  m.use(PLATE);
  m.at([-0.009, -0.0045, -0.031], null, () => m.box(0.022, 0.003, 0.008, 0.0006));
  m.at([-0.01, 0, -0.031], null, () => m.box(0.008, 0.011, 0.008, 0.001));
}

function feed(m: Mesher): void {
  m.use(PLATE);
  m.at([0, 0.101, -0.152], null, () => m.box(0.026, 0.021, 0.017, 0.002));
  m.at([0, 0.11, -0.152], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.073, 16));
  m.part('cover', [0, 0.11, -0.154], () => {
    m.use(PLATE);
    m.at([0, 0.011, 0], null, () => m.top(poly([[-0.025, -0.007], [0.025, -0.007], [0.035, 0.014],
      [0.035, 0.112], [0.025, 0.138], [-0.025, 0.138], [-0.035, 0.112], [-0.035, 0.014]], 0.006), 0.006, { bevel: 0.0018 }));
    m.use(DARK);
    m.at([0, 0.015, 0.066], null, () => m.top(rect(-0.026, -0.05, 0.026, 0.05, 0.009), 0.005, {
      holes: [slot(0, -0.036, 0, 0.036, 0.009)], bevel: 0.0012,
    }));
    m.mirror(() => {
      m.use(DARK);
      m.at([0.019, 0, 0.002], [0, Math.PI / 2, 0], () => m.cyl(0.009, 0.028, 16));
      hexX(m, 0.033, 0, 0.002, 1, 0.0054, BRIGHT);
      for (const z of [0.028, 0.104]) screwY(m, 0.018, 0.0176, z, 0.003, BRIGHT);
      m.use(BRIGHT);
      m.at([0.02, 0.006, 0.066], null, () => m.box(0.004, 0.005, 0.076, 0.001));
    });
    // Feed cam and spring shoe exposed as the lid comes up.
    m.use(DARK);
    m.at([0, 0.007, 0.07], [0, 0.23, 0], () => m.top(rect(-0.009, -0.042, 0.009, 0.042, 0.004), 0.005,
      { holes: [slot(0, -0.027, 0, 0.028, 0.003, 4)], bevel: 0.0009 }));
    m.use(BRIGHT);
    for (const z of [0.036, 0.102]) m.at([0, 0.005, z], [Math.PI / 2, 0, 0], () => m.cyl(0.004, 0.003, 12));
    m.part('catch', [0, 0.006, 0.132], () => {
      m.use(DARK);
      m.front(rect(-0.026, -0.012, 0.026, 0.01, 0.004), 0.012);
      m.use(BRIGHT);
      for (let i = 0; i < 4; i++) m.at([0, i * 0.004 - 0.008, 0.006], null, () => m.box(0.034, 0.002, 0.002, 0.0005));
      m.part('latch', [0, 0, 0], () => {});
    });
  });
  m.part('box', [BOX_X, 0.047, FEED_Z], () => {
    m.part('boxStd', [0, 0, 0], () => beltBox(m, 0.134, 0.168, false));
    m.part('boxExt', [0, 0, 0], () => beltBox(m, 0.2, 0.22, true));
    m.use(PLATE);
    m.at([0.047, -0.028, 0], null, () => m.box(0.019, 0.05, 0.095, 0.003));
    m.use(F.black);
    m.at([-0.014, 0.001, 0], null, () => m.box(0.03, 0.003, 0.105, 0.001));
    m.use(DARK);
    m.at([-0.014, 0.005, 0], null, () => m.top(rect(-0.019, -0.058, 0.019, 0.058, 0.006),
      0.009, { holes: [rect(-0.015, -0.052, 0.015, 0.052, 0.004)], bevel: 0.0014 }));
    m.part('belt', [-BOX_X, -0.047, 0.048], () => {
      PATH.forEach(([x, y], i) => m.part(LINK_NAMES[i]!, [x, y, 0], () => cartridge(m, i % 4 === 2)));
      m.part('leader', [0, 0, 0], () => {});
    });
  });
}

function buildPiledriver(kit: Kit): { model: Model; mods: NonNullable<ViewDef['mods']> } {
  const m = kit.mesher();
  m.bevel = 0.0016;
  receiver(m);
  jacket(m);
  barrel(m);
  feed(m);
  // The red dot ahead of where the ladder stood; the ACOG further back, its objective out of the cover's way as it opens.
  // Held further off the eye than a rifle's: at 0.26 m the buttpad under the eye fills the bottom of the picture.
  const dot = { ...redDot(m, [0, RAIL_TOP, 0.075]), relief: 0.42 };
  const holo = { ...holoSight(m, [0, RAIL_TOP, 0.075]), relief: 0.42 };
  const scope = acog(m, [0, RAIL_TOP, 0.095]);

  m.part('bolt', [0.0305, 0.05, -0.04], () => {
    m.use(F.steel);
    m.box(0.002, 0.026, 0.098, 0.0006);
    m.at([0.0016, 0, 0.02], null, () => serrations(m, 5, 0.007, 0.0008, 0.016, 0.0012, F.steelDark));
  });
  // Charging handle on the left, low on the box: a bar the whole fist goes round.
  m.part('charge', [-0.032, 0.043, 0.022], () => {
    m.use(F.steelDark);
    m.at([0.0, 0, 0], null, () => m.box(0.005, 0.01, 0.03, 0.001));
    m.at([-0.012, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.03, 16));
    m.at([-0.043, 0, 0], [0, -Math.PI / 2, 0], () => {
      m.use(PLATE);
      m.lathe([[0, 0.025], [0.012, 0.025], [0.014, 0.022], [0.014, 0.017], [0.01, 0.015],
        [0.01, -0.014], [0.012, -0.017], [0.012, -0.021], [0, -0.021]], 20);
      knurl(m, 0.011, 0.03, F.blued, 26, 0.001);
      m.at([0, 0, 0.025], null, () => hexBolt(m, 0.005, BRIGHT));
    });
  });
  m.part('trigger', [0, -0.0095, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0225, 0.0015], [0.0005, -0.0235, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0072, { bevel: 0.0007 });
  });

  const body = ['cover', 'catch', 'barrel', 'bolt', 'charge', 'pawl', 'trigger'];
  bakeModAo(m.tree, [{ on: body, shade: [
    ['', ...body], ['ladder', 'post'], ['reddot'], ['holo'], ['acog', 'acogFront'], ['box', 'boxStd'],
    ['boxExt', ...WINDOW], LINK_NAMES,
  ] }], 0.0045, 0.86);
  const model = new Model(m, kit.mats, { ao: false, glows: { sight: [0xffb43a, 5], ...OPTIC_GLOWS } });
  acogShade(model);
  model.socket('muzzle', [0, 0, MUZZLE], [0, 0, 0], 'barrel');
  model.socket('eject', [HALF + 0.004, 0.05, -0.04]);
  model.hand('gripR', [0.018, -0.056, 0.074], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.foregrip('gripL', [-0.018, BORE - 0.1, -0.31]);
  model.grasp('boxHold', [-0.045, -0.054, 0.027], [1, 0, 0], [0.1, 0.13, -0.98], 'box');
  model.grasp('boxHoldExt', [-0.045, -0.078, 0.017], [1, 0, 0], [0.1, 0.12, -0.98], 'box');
  model.grasp('coverHold', [-0.02, 0.009, 0.005], [0.63, -0.7, 0.1], [0.44, 0.26, -0.85], 'latch');
  model.grasp('beltHold', [-0.045, 0.005, 0.005], [0.74, -0.55, -0.17], [0.62, 0.19, -0.77], 'leader');
  const handle = model.grasp('chargeHold', [-0.05, 0.011, 0.008], [0.4, -0.92, -0.13], [0.46, 0.1, -0.87], 'charge');
  const release = model.socket('chargeRelease', [0, 0, 0]);
  release.position.copy(handle.position).add(model.parts.charge!.position);
  release.position.z += CHARGE_TRAVEL;
  release.quaternion.copy(handle.quaternion);
  return { model, mods: {
    piledriverBox: { part: 'boxExt', hides: 'boxStd' },
    piledriverDot: { ...dot, hides: 'post' }, piledriverHolo: { ...holo, hides: 'post' }, piledriverAcog: { ...scope, hides: 'post' },
  } };
}

export function piledriverDef(kit: Kit): ViewDef {
  const { model, mods } = buildPiledriver(kit);
  return {
    id: 'piledriver',
    model,
    pos: [0.175, -0.168, -0.42],
    rot: [0.026, 0.075, 0],
    // The blade tip and the centre of the peep share one axis.
    sight: [0, SIGHT, POST + 0.0035], rear: [0, SIGHT, REAR], relief: 0.795,
    // The hardest kick of any automatic, straight back into the shoulder and not tipping up (owner, 2026-11-15): eight a
    // second is eight blows.
    recoil: { back: 0.075, lift: 0, pitch: 0.006, yaw: 0, roll: 0, omega: 34, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.foregrip },
    heatPerShot: 0.03,
    mods,
    irons: 'ladder',
    animate: animatePiledriver,
  };
}
