/** Gimlet rear assembly. Shared by the carbine, long and retro front ends. */
import { F } from '../kit/finishes';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { Solid } from '../kit/solid';
import { curve, poly, rect, slot } from '../kit/shapes';

export const BORE = 0.046;
export const RAIL = 0.082;
export const GUARD_REAR = -0.15;
const RAIL_BACK = 0.104;
const PORT = -0.079;
export const EJECT: V3 = [0.021, BORE, PORT];

const FORGING: Finish = { ...F.anodized, wear: 0.16 };
const HARDWARE: Finish = { ...F.steelDark, color: 0x292b30, metal: 0.62, wear: 0.12 };
const NYLON: Finish = { ...F.polymer, wear: 0 };
const RIGHT = [0, Math.PI / 2, 0] as const;
const LEFT = [0, -Math.PI / 2, 0] as const;

/** The slots go down into the rail. Every lug has the same dovetail section right up to the front sight. */
export function gimletRail(m: Mesher, front: number, back: number): void {
  m.use(FORGING);
  const length = back - front;
  m.at([0, RAIL - 0.006, (front + back) / 2], null, () => m.box(0.0158, 0.0046, length, 0.0005));
  const tooth = [
    [-0.0078, -0.004], [-0.0106, -0.0027], [-0.0106, -0.0016], [-0.0086, 0],
    [0.0086, 0], [0.0106, -0.0016], [0.0106, -0.0027], [0.0078, -0.004],
  ] as const;
  for (let z = front + 0.005; z < back - 0.0025; z += 0.01) {
    m.at([0, RAIL, z], null, () => m.front(tooth, 0.0054, { bevel: 0.00032, smooth: 25 }));
  }
}

function upper(m: Mesher): void {
  // One continuous forging. Cut only the ejection side, leaving the other wall uninterrupted.
  const section = [
    [-0.012, 0.03], [0.012, 0.03], [0.016, 0.034], [0.016, 0.058],
    [0.014, 0.062], [0.0098, 0.0665], [0.0098, 0.075], [-0.0098, 0.075],
    [-0.0098, 0.0665], [-0.014, 0.062], [-0.016, 0.058], [-0.016, 0.034],
  ] as const;
  const ring = (z: number) => section.map(([x, y]): V3 => [x, y, z]);
  const front = ring(GUARD_REAR);
  const rear = ring(0.09);
  const body = new Solid().face(front, [0, 0, -1]).face(rear, [0, 0, 1]);
  const port = rect(PORT - 0.036, 0.037, PORT + 0.036, 0.055, 0.004)
    .map(([z, y]): V3 => [0.016, y, z]);
  for (let i = 0; i < section.length; i++) {
    const j = (i + 1) % section.length;
    const right = front[i]![0] === 0.016 && front[j]![0] === 0.016;
    body.face([front[i]!, front[j]!, rear[j]!, rear[i]!], undefined,
      right ? [{ loop: port, depth: 0.009, rim: 0.001 }] : []);
  }
  body.build(m, FORGING, 0.00085);
  m.at([0, 0.0715, 0.094], null, () => m.box(0.0196, 0.007, 0.021, 0.001));
  gimletRail(m, GUARD_REAR, RAIL_BACK);
  m.at([0, BORE, GUARD_REAR + 0.003], null, () => m.cyl(0.021, 0.006, 24));

  // The forging swells around the cam pin above the bolt catch.
  m.at([-0.016, 0, 0], null, () => m.side(poly([
    [-0.078, 0.054], [-0.072, 0.065], [-0.032, 0.065], [-0.023, 0.053],
    [-0.023, 0.047], [-0.067, 0.047],
  ], 0.003), 0.006, { bevel: 0.0022 }));
  m.at([-0.0161, 0.046, 0.029], LEFT, () => m.decal('gimlet', 0.063, 0.0126, 0xb9bec4));
  ejectionPort(m);
  chargingHandle(m);
}

function ejectionPort(m: Mesher): void {
  // Only the carrier behind the window travels on a shot.
  m.part('bolt', [0.01, BORE, PORT], () => {
    m.use(F.steelDark);
    m.box(0.005, 0.021, 0.078, 0.0016);
    m.use(F.steel);
    m.at([0.0025, 0.005, 0], null, () => m.box(0.0006, 0.0011, 0.074, 0.0002));
    m.use(F.black);
    for (const z of [-0.022, -0.016]) m.at([0.0025, 0, z], RIGHT, () => m.cyl(0.0016, 0.0005, 10, 0));
    m.at([0.0025, 0, 0.012], null, () => m.side(slot(-0.005, 0, 0.005, 0, 0.0045), 0.0005));
  });

  // Open dust cover, rolled hinge and latch.
  m.use(HARDWARE);
  m.at([0.018, 0.033, PORT], null, () => {
    m.cyl(0.0016, 0.092, 12, 0.0002);
    for (const z of [-0.033, 0, 0.033]) m.at([0, 0, z], null, () => m.cyl(0.0025, 0.017, 12, 0.0003));
    m.at([0.002, -0.009, 0], [0, 0, 0.19], () => {
      m.side(rect(-0.038, -0.009, 0.038, 0.009, 0.002), 0.002, { bevel: 0.0006 });
      m.use(F.parkerized);
      m.at([0.001, 0, 0], null, () => m.box(0.002, 0.011, 0.065, 0.0009));
      m.at([0.002, -0.003, 0], null, () => m.box(0.003, 0.011, 0.014, 0.001));
    });
  });
  // Wedge behind the port, then the swept-back forward assist and its serrated thumb pad.
  m.use(FORGING);
  m.at([0, 0.047, 0], null, () => m.top(poly([
    [0.012, -0.042], [0.029, -0.033], [0.029, -0.028], [0.014, -0.011],
  ], 0.0018), 0.026, { bevel: 0.003 }));
  m.at([0.019, BORE, 0.051], [0, 0.48, 0], () => {
    m.lathe([[0.008, 0.018], [0.0096, 0.016], [0.0096, -0.01], [0.007, -0.029]], 16);
    m.use(HARDWARE);
    m.lathe([[0, 0.027], [0.0078, 0.027], [0.008, 0.022], [0.0058, 0.021], [0.0058, 0.015]], 16);
    m.use(F.parkerized);
    for (let i = -2; i <= 2; i++) m.at([0, i * 0.0024, 0.027], null, () => m.box(0.012 - i * i * 0.0009, 0.001, 0.001, 0.0002));
  });
}

function chargingHandle(m: Mesher): void {
  m.part('charge', [0, 0.067, RAIL_BACK + 0.004], () => {
    m.use(HARDWARE);
    m.at([0, -0.001, -0.014], null, () => m.box(0.014, 0.006, 0.04, 0.001));
    m.use(FORGING);
    m.top(poly([
      [-0.01, -0.009], [-0.016, -0.003], [-0.028, -0.006], [-0.03, 0.006],
      [-0.013, 0.012], [0.013, 0.012], [0.03, 0.006], [0.028, -0.006],
      [0.016, -0.003], [0.01, -0.009],
    ], 0.002), 0.01, { bevel: 0.0013 });
    m.mirror(() => {
      // Each latch wraps around the front edge of its wing. The ridges face the camera.
      m.use(HARDWARE);
      m.top(poly([[0.012, -0.003], [0.02, -0.013], [0.035, -0.009], [0.034, 0.006],
        [0.028, 0.008], [0.025, -0.002], [0.018, 0.001]], 0.0014), 0.008, { bevel: 0.0008 });
      m.at([0.019, 0, 0.002], [Math.PI / 2, 0, 0], () => m.cyl(0.0017, 0.0106, 10, 0.0002));
      m.at([0.021, 0, 0.009], [0, 0.34, 0], () => {
        for (let i = -2; i <= 2; i++) m.at([i * 0.0028, 0, 0], null, () => m.box(0.0014, 0.0078, 0.0016, 0.00035));
      });
    });
    m.use(F.black);
    m.at([0, 0, 0.012], null, () => m.front(slot(-0.008, 0, 0.008, 0, 0.0022), 0.0007));
    m.at([0, 0, 0.0125], null, () => m.decal('op2', 0.014, 0.0035, 0xb9bec4));
  });
}

function lower(m: Mesher): void {
  m.use(FORGING);
  m.side(poly([
    [-0.142, 0.03], [-0.144, 0.021, 0.005], [-0.136, 0.013], [-0.054, 0.013],
    [-0.043, -0.004], [0.064, -0.004], [0.072, 0.006, 0.007], [0.092, 0.014, 0.009],
    [0.105, 0.016], [0.105, 0.048], [0.091, 0.048], [0.083, 0.03, 0.008],
  ], 0.002), 0.026, { bevel: 0.0017 });
  // Receiver extension tower and the raised land around the rear takedown pin.
  m.at([0, BORE, 0.096], null, () => m.cyl(0.017, 0.019, 24));
  m.side(poly([[0.062, 0.029], [0.07, 0.012], [0.081, 0.009], [0.104, 0.017],
    [0.104, 0.047], [0.09, 0.047], [0.083, 0.03]], 0.005), 0.0305, { bevel: 0.002 });

  // Hollow skirt around the magazine. The wider rim also seats the optional funnel.
  m.at([0, -0.004, -0.086], null, () => {
    const throat = rect(-0.0128, -0.036, 0.0128, 0.035, 0.0025);
    m.top(poly([[-0.016, 0.041], [-0.016, -0.038], [-0.011, -0.045],
      [0.011, -0.045], [0.016, -0.038], [0.016, 0.041]], 0.002), 0.052, { bevel: 0.0016, holes: [throat] });
    m.at([0, -0.025, 0], null, () => m.top(rect(-0.018, -0.046, 0.018, 0.042, 0.005),
      0.006, { bevel: 0.0016, holes: [throat] }));
    m.mirror(() => m.at([0.016, 0.003, -0.028], null, () => m.box(0.003, 0.054, 0.006, 0.0012)));
  });
  m.at([-0.0162, -0.006, -0.084], LEFT, () => m.decal('cal556', 0.042, 0.0066, 0xb1b4b8));
  m.at([-0.0162, -0.013, -0.084], LEFT, () => m.decal('serial', 0.035, 0.004, 0x94989e));

  // Paired push pins and smaller flush trigger and hammer pins.
  m.mirror(() => {
    m.use(HARDWARE);
    for (const [x, y, z, r] of [
      [0.013, 0.022, -0.134, 0.0046], [0.0153, 0.021, 0.081, 0.0046],
      [0.013, 0.014, -0.012, 0.0022], [0.013, 0.006, 0.012, 0.0022],
    ] as const) m.at([x, y, z], RIGHT, () => m.cyl(r, r * 0.6, 14, r * 0.16));
  });
  controls(m);
  trigger(m);
}

function controls(m: Mesher): void {
  // Magazine catch bar on the left and the fenced button opposite.
  m.use(HARDWARE);
  m.at([-0.015, 0.006, -0.047], null, () => m.side(slot(-0.018, 0, 0.012, 0, 0.004), 0.005));
  m.at([-0.0175, 0.006, -0.035], LEFT, () => m.cyl(0.0048, 0.002, 14, 0.0004));
  m.use(FORGING);
  m.at([0.014, 0, 0], null, () => m.side(poly([
    [-0.049, 0.017], [-0.021, 0.017], [-0.021, -0.003], [-0.025, -0.003],
    [-0.025, 0.013], [-0.049, 0.013],
  ], 0.0018), 0.006, { bevel: 0.001 }));
  m.use(HARDWARE);
  m.at([0.016, 0.005, -0.035], null, () => {
    m.side(slot(0, -0.002, 0, 0.002, 0.005), 0.007, { bevel: 0.0008 });
    m.use(F.parkerized);
    for (let i = -2; i <= 2; i++) m.at([0.0035, i * 0.002, 0], null, () => m.box(0.0008, 0.001, 0.008, 0.0002));
  });

  m.use(FORGING);
  for (const z of [-0.053, -0.035]) m.at([-0.015, 0.023, z], null, () => m.box(0.009, 0.014, 0.005, 0.0015));
  m.part('boltCatch', [-0.018, 0.022, -0.044], () => {
    m.use(HARDWARE);
    m.box(0.005, 0.023, 0.008, 0.001);
    m.at([-0.002, 0.012, 0], [0, 0, 0.15], () => {
      m.side(rect(-0.008, -0.007, 0.008, 0.007, 0.003), 0.004, { bevel: 0.0008 });
      m.use(F.parkerized);
      for (let i = -2; i <= 2; i++) m.at([-0.002, i * 0.0023, 0], null, () => m.box(0.001, 0.001, 0.013, 0.00025));
    });
  });
  m.at([-0.0132, 0.022, 0.041], LEFT, () => m.decal('fire', 0.043, 0.0085, 0xd8d8d8));
  m.use(HARDWARE);
  m.at([0.013, 0.009, 0.042], RIGHT, () => m.cyl(0.006, 0.002, 16, 0.0004));
  m.part('selector', [-0.014, 0.009, 0.042], () => {
    m.use(HARDWARE);
    m.at([0, 0, 0], LEFT, () => m.cyl(0.0068, 0.004, 18, 0.0007));
    m.at([-0.0022, 0, 0], null, () => {
      m.side(poly([[-0.022, -0.004], [-0.022, 0.004], [0.002, 0.002], [0.002, -0.002]], 0.0015),
        0.004, { bevel: 0.0009 });
      m.use(F.parkerized);
      for (let i = 0; i < 5; i++) m.at([-0.002, 0, -0.019 + i * 0.0024], null, () => m.box(0.001, 0.005, 0.0012, 0.0002));
    });
    m.use({ ...F.red, wear: 0 });
    m.at([-0.0022, 0.004, 0], null, () => m.box(0.0006, 0.003, 0.0016, 0.0002));
  });
}

function trigger(m: Mesher): void {
  m.use(FORGING);
  m.side(poly([
    [-0.046, 0.001], [-0.046, -0.028], [-0.036, -0.039], [-0.005, -0.044],
    [0.028, -0.041], [0.036, -0.032], [0.03, -0.029], [0.024, -0.036],
    [-0.005, -0.039], [-0.034, -0.034], [-0.041, -0.026], [-0.038, 0.001],
  ], 0.005), 0.014, { bevel: 0.0011 });
  m.at([0, -0.025, -0.044], RIGHT, () => m.use(HARDWARE).cyl(0.002, 0.016, 10));
  m.part('trigger', [0, -0.006, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.006, 0.004], [0.004, 0.004], [0.005, -0.012], [0.002, -0.021],
      [-0.005, -0.027], [-0.008, -0.025], [-0.003, -0.019], [0, -0.011]], 0.003),
    0.007, { bevel: 0.0008 });
  });
}

function grip(m: Mesher): void {
  const front = curve([[0.024, 0], [0.023, -0.025], [0.029, -0.042], [0.041, -0.07],
    [0.055, -0.105], [0.057, -0.116]], 4);
  const back = curve([[0.109, -0.116], [0.104, -0.102], [0.09, -0.062], [0.073, -0.029],
    [0.072, -0.017], [0.078, -0.008], [0.094, 0.002], [0.1, 0.014]], 4);
  m.use(NYLON);
  m.side([...front, ...back, [0.083, 0.017], [0.061, 0.001]], 0.031, { bevel: 0.0052, smooth: 55 });
  // Inset stipple inside a smooth border. Leave the web of the thumb on smooth polymer.
  m.use(F.polymerStipple);
  m.side(poly([[0.032, -0.029], [0.059, -0.037], [0.079, -0.059], [0.098, -0.107],
    [0.061, -0.107], [0.058, -0.094]], 0.006), 0.0324, { bevel: 0.0011 });
  m.use(NYLON);
  for (let i = 0; i < 7; i++) m.at([0, -0.05 - i * 0.008, 0.032 + i * 0.0033],
    [0.39, 0, 0], () => m.box(0.022, 0.0024, 0.004, 0.001));
  m.use(F.rubber);
  m.at([0, -0.117, 0.083], null, () => m.box(0.031, 0.006, 0.053, 0.0018, 0.005));
  m.use(NYLON);
  m.at([0, -0.12, 0.082], null, () => m.box(0.02, 0.002, 0.035, 0.0008, 0.005));
}

function slingCup(m: Mesher, x: number, y: number, z: number): void {
  m.at([x, y, z], RIGHT, () => {
    m.use(HARDWARE);
    m.pipe(0.008, 0.005, 0.004, 16);
    m.use(F.black);
    m.cyl(0.0052, 0.001, 16, 0);
  });
}

/** Heel, toe and ribbed rubber face. The reload pivots stay inside the two pads. */
function buttpad(m: Mesher, z: number): void {
  m.at([0, 0, z], null, () => {
    m.use(HARDWARE);
    m.at([0, 0.0105, 0], null, () => m.box(0.041, 0.113, 0.004, 0.0015));
    m.use(F.rubber);
    m.side(poly([[-0.001, 0.067], [-0.001, -0.046], [0.011, -0.042],
      [0.014, -0.026], [0.014, 0.055], [0.01, 0.065]], 0.004), 0.04, { bevel: 0.004 });
    for (let i = 0; i < 13; i++) m.at([0, -0.026 + i * 0.0066, 0.014], null, () => m.box(0.033, 0.0026, 0.002, 0.0007));
  });
}

function carbineStock(m: Mesher): void {
  m.part('stockStd', [0, 0, 0], () => {
    // Round extension, locking rail underneath, end plate and notched castle nut.
    m.use(HARDWARE);
    m.at([0, BORE, 0.106], null, () => {
      m.cyl(0.0175, 0.004, 24);
      m.at([0, -0.016, 0], null, () => m.box(0.026, 0.025, 0.004, 0.0014));
    });
    m.use(FORGING);
    m.at([0, BORE, 0.157], null, () => m.cyl(0.0145, 0.104, 24));
    m.at([0, 0.03, 0.159], null, () => m.box(0.011, 0.009, 0.094, 0.001));
    m.at([0, BORE, 0.115], null, () => {
      m.use(HARDWARE);
      m.cyl(0.0169, 0.014, 24, 0.0007);
      m.use(F.black);
      for (let i = 0; i < 8; i++) m.at([0, 0, 0], [0, 0, i * Math.PI / 4], () => {
        m.at([0, 0.0166, 0.005], null, () => m.box(0.004, 0.001, 0.004, 0.0002));
      });
    });

    // A rounded comb above a thin triangular web. Both the sling slot and the window go through.
    m.use(NYLON);
    m.at([0, 0, 0.264], null, () => m.front(poly([
      [-0.012, 0.021], [-0.023, 0.035], [-0.023, 0.047], [-0.015, 0.06],
      [-0.007, 0.066], [0.007, 0.066], [0.015, 0.06], [0.023, 0.047],
      [0.023, 0.035], [0.012, 0.021],
    ], 0.006), 0.174, { bevel: 0.003, smooth: 52 }));
    m.side(poly([
      [0.177, 0.04], [0.177, 0.019], [0.191, 0.003], [0.234, 0.003],
      [0.323, -0.045], [0.352, -0.045], [0.352, 0.046],
    ], 0.005), 0.026, { bevel: 0.0025, holes: [
      poly([[0.247, 0.016], [0.309, 0.016], [0.309, -0.019]], 0.005),
      slot(0.33, -0.026, 0.33, -0.001, 0.0037),
    ] });
    m.mirror(() => {
      m.use(NYLON);
      m.at([0.013, 0, 0], null, () => {
        m.side(slot(0.233, 0.007, 0.324, -0.041, 0.004), 0.006, { bevel: 0.0014 });
        m.side(slot(0.345, -0.039, 0.345, 0.034, 0.006), 0.009, { bevel: 0.002 });
      });
      slingCup(m, 0.014, 0.009, 0.325);
    });
    // Adjustment lever and cross pin underneath the nose.
    m.use(FORGING);
    m.side(poly([[0.193, 0.002], [0.201, -0.005], [0.246, -0.013], [0.248, -0.006],
      [0.218, 0.001], [0.213, 0.01], [0.198, 0.01]], 0.002), 0.02, { bevel: 0.0016 });
    m.at([0, 0.009, 0.207], RIGHT, () => m.use(HARDWARE).cyl(0.0043, 0.03, 14));
    buttpad(m, 0.351);
  });
}

function rifleStock(m: Mesher): void {
  m.part('stockPoly', [0, 0, 0], () => {
    m.use(HARDWARE);
    m.at([0, BORE, 0.107], null, () => m.cyl(0.017, 0.005, 24));
    m.use(NYLON);
    m.side(poly([
      [0.108, 0.062], [0.108, 0.019], [0.15, 0.014, 0.02], [0.338, -0.045],
      [0.357, -0.045], [0.357, 0.067], [0.189, 0.066],
    ], 0.004), 0.037, { bevel: 0.0075, smooth: 55 });
    m.reflected(() => slingCup(m, 0.019, 0.038, 0.136));
    m.at([0, -0.04, 0.332], [0.25, 0, 0], () => {
      m.use(HARDWARE);
      m.box(0.012, 0.012, 0.018, 0.0016);
      m.front(rect(-0.014, -0.016, 0.014, -0.003, 0.003), 0.0035, {
        bevel: 0.0008, holes: [rect(-0.011, -0.013, 0.011, -0.006, 0.002)],
      });
    });
    buttpad(m, 0.357);
  });
}

export function gimletReceiver(m: Mesher): void {
  upper(m);
  lower(m);
  grip(m);
  carbineStock(m);
  rifleStock(m);
}
