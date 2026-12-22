/** Side-loading handheld 105. The fixed spine carries the shoulder pad and optics.
 * The barrel slides through two guides, leaving the whole loading side free. */
import { bump, hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { hexX, knurl } from '../kit/details';
import { F } from '../kit/finishes';
import type { Kit } from '../kit/kit';
import type { Finish, Mesher, V3 } from '../kit/mesher';
import { Model } from '../kit/model';
import { circle, poly, slotRow } from '../kit/shapes';
import { HANDS } from '../poses';
import { pullTrigger } from './common';

const AXIS = 0.182;
const EYE: V3 = [-0.233, 0.373, -0.105];
const DOOR_HINGE: V3 = [-0.102, 0.081, -0.086];
const PIVOT_Z = -0.3;
const ROUND_BASE = 0.409; // Relative to the vertical breech pin.
const RAM_STROKE = 0.176;
const RAM_CLEARANCE = 0.033;
const TRAVEL = 0.508;
const LIP = -2.503;
const ceramic = { ...F.anodizedGrey, color: 0xd4c9ab, rough: 0.48, metal: 0.12 };
const oxide = { ...F.enamelRed, color: 0xe05421 };
const slate = { ...F.anodized, color: 0x364754 };

function block(m: Mesher, finish: Finish, centre: V3, size: V3, bevel = 0.002): void {
  m.use(finish);
  m.at(centre, null, () => m.box(...size, bevel));
}

/** Open rings, including the throat visible through the loading port. */
function collar(m: Mesher, finish: Finish, z: number, length: number, r: number, bore: number, sides = 24): void {
  const a = z + length / 2;
  const b = z - length / 2;
  m.use(finish);
  m.lathe([[bore, a, 0], [r, a], [r, b], [bore, b], [bore, a, 0]], sides,
    { chamfer: Math.min(0.002, length / 5, (r - bore) / 4) });
}

function forwardFrame(m: Mesher): void {
  // Only the far side carries a cheek plate. Leave the slide open on the left.
  m.at([0, AXIS, 0], null, () => {
    // The barrel slides over this liner without entering the loading port.
    collar(m, F.barrelBlack, -0.612, 0.58, 0.059, 0.0525, 32);
    collar(m, F.blued, -0.49, 0.338, 0.081, 0.063);
    for (const z of [-0.617, -0.58, -0.543]) collar(m, F.steelDark, z, 0.015, 0.087, 0.079);
  });
  for (const z of [-0.36, -1.082]) {
    m.at([0, AXIS, z], null, () => {
      collar(m, F.steelDark, 0, 0.074, 0.121, 0.084, 12);
      collar(m, oxide, -0.038, 0.014, 0.11, 0.084, 12);
    });
  }
  m.use(slate);
  m.at([0.098, 0, 0], null, () => m.side(poly([
    [-1.135, 0.16], [-1.052, 0.092], [-0.8, 0.057], [-0.465, 0.028],
    [-0.31, 0.065], [-0.31, 0.253], [-0.406, 0.292], [-0.81, 0.266], [-1.135, 0.214],
  ], 0.012), 0.033, { bevel: 0.004, holes: [
    poly([[-1.028, 0.175], [-0.802, 0.116], [-0.772, 0.218], [-0.99, 0.2]], 0.012),
    poly([[-0.66, 0.106], [-0.45, 0.079], [-0.41, 0.219], [-0.634, 0.219]], 0.014),
  ] }));
  m.use(ceramic);
  m.at([0.117, 0, 0], null, () => m.side(poly([
    [-1.124, 0.197], [-0.83, 0.242], [-0.748, 0.24], [-0.666, 0.114],
    [-0.612, 0.115], [-0.665, 0.254], [-0.436, 0.25], [-0.354, 0.28],
    [-0.414, 0.317], [-0.816, 0.292], [-1.074, 0.24],
  ], 0.008), 0.017, { bevel: 0.003, holes: slotRow(-0.619, 0.278, -0.47, 0.284, 5, 0.021, 0.011, 1.08) }));
  for (const [z, y] of [[-1.048, 0.226], [-0.735, 0.265], [-0.692, 0.19], [-0.408, 0.284]] as const) {
    hexX(m, 0.126, y, z, 1, 0.009, F.blued);
  }
  m.use(F.copper);
  m.tube([[0.095, 0.078, -0.405], [0.135, 0.071, -0.47], [0.134, 0.098, -0.79],
    [0.122, 0.12, -0.877], [0.09, 0.152, -0.92]], 0.008, { seg: 10, samples: 18 });
  m.at([0, 0.319, 0], null, () => {
    collar(m, F.carbon, -0.614, 0.612, 0.05, 0.027);
    for (const z of [-0.338, -0.868, -0.92]) collar(m, F.steel, z, 0.03, 0.055, 0.027);
    collar(m, oxide, -0.898, 0.018, 0.052, 0.027);
    m.use(F.blued);
    m.at([0, 0, -0.311], null, () => m.cyl(0.03, 0.009, 16));
    m.use(F.steel);
    m.at([0, 0, -0.305], null, () => m.cyl(0.017, 0.009, 6));
  });
  block(m, slate, [0, 0.284, -0.398], [0.13, 0.091, 0.116], 0.012);
  m.part('clusterFuze', [0, 0.32, -0.5], () => {
    block(m, F.anodized, [0, 0.033, 0], [0.127, 0.058, 0.165], 0.009);
    for (const z of [-0.054, 0, 0.054]) block(m, F.yellow, [-0.064, 0.033, z], [0.004, 0.037, 0.023]);
    m.glow('fuze', () => block(m, F.white, [0, 0.04, 0.083], [0.077, 0.007, 0.003], 0));
  });
}

function cannon(m: Mesher): void {
  m.part('barrel', [0, AXIS, 0], () => {
    // At full travel the inner tube still ends ahead of the loading port.
    const rear = -0.351 - TRAVEL;
    const nose = LIP + 0.268;
    collar(m, F.barrel, (rear + nose) / 2, rear - nose, 0.062, 0.060, 32);
    collar(m, F.barrelBlack, -1.455, 0.544, 0.078, 0.061, 16);
    // The bright band passes through the forward guide and stops short of the rear sleeve.
    collar(m, F.steel, -1.228, 0.068, 0.079, 0.077);
    collar(m, oxide, -1.224, 0.036, 0.08, 0.078);
    // A travelling crosshead connects the tube to the single overhead recuperator.
    block(m, F.steelDark, [0, 0.097, -1.692], [0.084, 0.136, 0.085], 0.012);
    m.at([0, 0.137, 0], null, () => {
      collar(m, F.chrome, -1.261, 0.854, 0.026, 0.012);
      collar(m, F.blued, -1.692, 0.104, 0.043, 0.011, 12);
      collar(m, oxide, -1.727, 0.022, 0.046, 0.038);
    });
    collar(m, F.steelDark, -1.692, 0.095, 0.104, 0.077, 12);
    collar(m, F.barrelBlack, -1.822, 0.163, 0.088, 0.061, 12);
    collar(m, F.steelDark, LIP + 0.344, 0.091, 0.076, 0.061, 16);
    m.part('clusterBand', [0, 0, -1.799], () => {
      for (const z of [-0.032, 0, 0.032]) collar(m, F.yellow, z, 0.016, 0.092, 0.084, 12);
    });
    // Wide, swept muzzle with two open side windows and a recessed crown.
    for (const z of [LIP + 0.283, LIP + 0.147, LIP + 0.027]) {
      m.use(F.steelDark);
      m.at([0, 0, z], null, () => m.front(poly([
        [-0.166, -0.04], [-0.109, -0.108], [0.109, -0.108], [0.166, -0.04],
        [0.166, 0.04], [0.109, 0.108], [-0.109, 0.108], [-0.166, 0.04],
      ], 0.013), 0.046, { bevel: 0.005, holes: [circle(0, 0, 0.056, 32)] }));
    }
    for (const sign of [-1, 1]) {
      block(m, F.anodized, [0, sign * 0.096, LIP + 0.151], [0.185, 0.047, 0.294], 0.009);
      block(m, oxide, [0, sign * 0.12, LIP + 0.086], [0.141, 0.006, 0.039]);
    }
    collar(m, F.blued, LIP + 0.006, 0.012, 0.084, 0.055, 16);
  });
}

function shoulder(m: Mesher): void {
  // Deep continuous arch behind the firing grip, with a soft stop on either side
  // of the shoulder. The rear mass stays planted throughout the load cycle.
  m.use(F.rubber);
  m.side(poly([[0.14, 0.096], [0.695, 0.096], [0.729, -0.103], [0.627, -0.124],
    [0.557, -0.022], [0.492, 0.015], [0.344, 0.015], [0.28, -0.028], [0.193, -0.101],
    [0.133, -0.06]], 0.027), 0.174, { bevel: 0.01 });
  for (let i = 0; i < 5; i++) block(m, F.fabricDark, [0, 0.017, 0.34 + i * 0.039], [0.185, 0.026, 0.031], 0.005);
  m.use(slate);
  m.side(poly([[0.128, 0.064], [0.152, 0.3], [0.342, 0.344], [0.568, 0.31],
    [0.733, 0.242], [0.733, 0.071], [0.665, -0.062], [0.56, 0.057]], 0.024), 0.215, { bevel: 0.007 });
  m.mirror(() => {
    m.use(ceramic);
    m.at([0.113, 0, 0], null, () => m.side(poly([
      [0.151, 0.125], [0.236, 0.273], [0.33, 0.301], [0.551, 0.27], [0.659, 0.198],
      [0.591, 0.108], [0.345, 0.082], [0.245, 0.024],
    ], 0.015), 0.02, { bevel: 0.004, holes: slotRow(0.378, 0.155, 0.536, 0.172, 5, 0.081, 0.019, 1.07) }));
    block(m, oxide, [0.125, 0.105, 0.295], [0.005, 0.016, 0.096]);
    for (const z of [0.251, 0.317, 0.588]) hexX(m, 0.123, 0.151, z, 1, 0.011);
    block(m, F.carbon, [0.115, 0.249, 0.398], [0.051, 0.087, 0.284], 0.016);
    m.at([0.079, 0.171, 0.73], [0, 0.095, 0], () => {
      collar(m, F.anodized, 0.009, 0.167, 0.081, 0.057, 10);
      collar(m, oxide, 0.072, 0.028, 0.086, 0.057, 10);
      collar(m, F.steel, 0.099, 0.027, 0.076, 0.057, 10);
      collar(m, F.black, 0.023, 0.146, 0.057, 0.053, 20);
      for (const dy of [-0.026, 0, 0.026]) block(m, F.blued, [0, dy, 0.069], [0.103, 0.006, 0.022]);
    });
  });
  for (const side of [-1, 1]) {
    m.at([side * 0.124, 0.187, 0.304], [0, side * Math.PI / 2, 0], () => m.decal('he', 0.08, 0.026, 0x202931));
  }
  block(m, F.polymerStipple, [0, 0.317, 0.419], [0.165, 0.067, 0.29], 0.018);
  for (const z of [0.316, 0.521]) block(m, F.webbing, [0, 0.309, z], [0.186, 0.092, 0.038], 0.008);
}

function receiver(m: Mesher): void {
  // The receiver stays fixed around the swinging chamber.
  block(m, F.blued, [0.101, AXIS, -0.087], [0.03, 0.198, 0.484], 0.009);
  block(m, slate, [0, 0.064, -0.085], [0.193, 0.065, 0.482], 0.012);
  block(m, F.anodized, [0, 0.284, -0.085], [0.204, 0.038, 0.49], 0.009);
  for (const y of [AXIS - 0.083, AXIS + 0.083]) {
    m.at([0, y, PIVOT_Z], [Math.PI / 2, 0, 0], () => {
      m.use(F.steel);
      m.cyl(0.026, 0.038, 16);
    });
  }
  m.at([0, AXIS, 0], null, () => {
    collar(m, F.copper, -0.312, 0.026, 0.081, 0.054);
    collar(m, F.steel, 0.148, 0.012, 0.08, 0.043);
  });
  // The pressure foot parks behind the swing radius. Its shaft telescopes
  // out of the stock and the orange collar travels with the face.
  m.part('rammer', [0, AXIS, PIVOT_Z + ROUND_BASE + 0.004 + RAM_CLEARANCE], () => {
    m.use(F.steelDark);
    m.at([0, 0, 0.009], null, () => m.cyl(0.053, 0.018, 24));
    collar(m, oxide, 0.026, 0.022, 0.05, 0.024);
    collar(m, F.blued, 0.043, 0.012, 0.041, 0.024);
    m.use(F.chrome);
    m.at([0, 0, 0.136], null, () => m.cyl(0.031, 0.232, 24));
    for (const z of [0.073, 0.092, 0.111]) collar(m, F.blued, z, 0.005, 0.032, 0.03);
  });

  // Overhead carry bridge and a pair of recessed catches.
  m.use(ceramic);
  m.at([0.041, 0, 0], null, () => m.side(poly([
    [-0.31, 0.28], [-0.267, 0.378], [-0.217, 0.4], [0.085, 0.4],
    [0.205, 0.29], [0.139, 0.28], [0.059, 0.361], [-0.209, 0.361], [-0.25, 0.28],
  ], 0.011), 0.048, { bevel: 0.004 }));
  block(m, F.rubber, [0.041, 0.381, -0.078], [0.056, 0.051, 0.217], 0.01);
  for (const z of [-0.264, 0.092]) {
    block(m, F.steelDark, [-0.091, 0.273, z], [0.054, 0.06, 0.071], 0.006);
    hexX(m, -0.119, 0.274, z, -1, 0.013, F.steel);
  }
  m.part('door', DOOR_HINGE, () => {
    m.use(F.steelDark);
    m.cyl(0.015, 0.466, 18);
    block(m, F.anodized, [0.006, 0.085, 0], [0.044, 0.17, 0.416], 0.008);
    for (const z of [-0.165, -0.043, 0.144]) {
      block(m, F.steel, [0.031, 0.096, z], [0.01, 0.128, 0.023]);
      collar(m, oxide, z, 0.024, 0.018, 0.014);
    }
    m.use(ceramic);
    m.at([-0.025, 0, 0], null, () => m.side(poly([
      [-0.205, 0.057], [-0.171, 0.026], [0.113, 0.026], [0.201, 0.083],
      [0.201, 0.136], [0.178, 0.149], [-0.114, 0.149], [-0.205, 0.11],
    ], 0.008), 0.024, { bevel: 0.003, holes: slotRow(-0.156, 0.077, -0.06, 0.077, 4, 0.049, 0.014, 1.05) }));
    for (const z of [-0.184, 0.178]) hexX(m, -0.038, 0.092, z, -1, 0.008, F.blued);
    m.at([-0.038, 0.095, 0.05], [0, -Math.PI / 2, 0], () => m.decal('crucible', 0.145, 0.02, 0x252b32));
    m.at([-0.038, 0.068, 0.047], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.135, 0.014, 0x36373a));
    // The automatic ejector and the loading hand operate the same door.
    for (const z of [-0.08, 0.099]) block(m, F.blued, [-0.056, 0.133, z], [0.051, 0.034, 0.031], 0.005);
    block(m, oxide, [-0.078, 0.133, 0.01], [0.031, 0.032, 0.211], 0.006);
    for (let i = -2; i <= 2; i++) block(m, F.rubber, [-0.078, 0.133, i * 0.019], [0.034, 0.035, 0.009]);
  });
  m.part('lock', [-0.115, 0.27, 0.047], () => {
    block(m, F.blued, [0, 0, 0], [0.031, 0.054, 0.069], 0.006);
    m.glow('breech', () => block(m, F.white, [-0.016, 0, 0], [0.002, 0.009, 0.044], 0));
  });
}

function grips(m: Mesher): void {
  // The whole trigger guard sweeps into the heel of the rear grip.
  m.use(slate);
  m.side(poly([[-0.142, 0.048], [0.127, 0.048], [0.12, -0.119], [0.035, -0.126],
    [-0.116, -0.068]], 0.014), 0.046, { bevel: 0.004,
    holes: [poly([[-0.111, 0.014], [0.007, 0.014], [0.036, -0.098], [-0.096, -0.048]], 0.009)] });
  m.at([0, -0.05, 0.075], [-0.25, 0, 0], () => {
    block(m, F.polymerStipple, [0, 0, 0], [0.055, 0.136, 0.079], 0.01);
    block(m, F.steelDark, [0, -0.069, 0], [0.063, 0.02, 0.086], 0.004);
  });
  m.part('trigger', [0, 0.015, -0.024], () => {
    m.use(oxide);
    m.side(poly([[-0.012, 0.004], [0.01, 0.004], [0.003, -0.024], [-0.013, -0.047],
      [-0.022, -0.044], [-0.011, -0.018]], 0.003), 0.016, { bevel: 0.001 });
  });
  // Anchor the grip to the fixed sleeve below the moving tube.
  block(m, F.steelDark, [-0.022, 0.086, -0.475], [0.084, 0.068, 0.104], 0.006);
  hexX(m, -0.064, 0.085, -0.475, -1, 0.009, F.blued);
  block(m, slate, [-0.042, 0.035, -0.477], [0.12, 0.066, 0.155], 0.009);
  m.at([-0.074, -0.053, -0.484], [0.19, 0, -0.19], () => {
    block(m, F.rubber, [0, 0, 0], [0.048, 0.157, 0.071], 0.009);
    for (let i = -3; i <= 3; i++) block(m, F.polymerGrey, [0, i * 0.018, 0], [0.052, 0.008, 0.075]);
    block(m, ceramic, [0, -0.078, 0], [0.063, 0.024, 0.091], 0.005);
  });
}

function sight(m: Mesher): void {
  m.at(EYE, null, () => {
    // Compact offset ring on a narrow cantilever. Keep the bore below the aiming point.
    block(m, F.steelDark, [0.097, -0.056, 0], [0.143, 0.018, 0.043], 0.004);
    block(m, F.anodized, [0.031, -0.037, 0], [0.018, 0.044, 0.032], 0.004);
    block(m, slate, [0.163, -0.076, 0], [0.061, 0.068, 0.065], 0.006);
    for (const x of [0.066, 0.11]) {
      m.at([x, -0.056, 0.022], null, () => {
        m.use(F.blued);
        m.cyl(0.006, 0.005, 6);
        m.use(F.steel);
        m.cyl(0.0025, 0.006, 10);
      });
    }
    collar(m, F.blued, 0, 0.016, 0.035, 0.031, 40);
    collar(m, ceramic, -0.005, 0.013, 0.038, 0.034, 12);
    collar(m, F.steel, 0.008, 0.002, 0.033, 0.031, 40);
    m.sightGlass(() => m.at([0, 0, -0.004], null, () => m.cyl(0.032, 0.001, 40, 0)));
    m.glow('reticle', () => {
      m.lathe([[0.0075, 0.001, 0], [0.0081, 0.001, 0]], 36,
        { a0: -0.24, a1: Math.PI + 0.24, chamfer: 0 });
      m.mirror(() => {
        m.front(poly([[0, 0], [0.0032, -0.0026], [0.0032, -0.0037], [0, -0.0011]]), 0.0003, { bevel: 0 });
        block(m, F.white, [0.014, 0, 0], [0.006, 0.0006, 0.0004], 0);
      });
      for (let i = 0; i < 3; i++) block(m, F.white, [0, -0.007 - 0.0035 * i, 0], [0.004 - i * 0.001, 0.0006, 0.0003], 0);
    });
    m.at([-0.037, -0.006, 0], [0, -Math.PI / 2, 0], () => knurl(m, 0.008, 0.009, F.steelDark, 20));
  });
}

function swingBreech(m: Mesher): void {
  m.part('breech', [0, AXIS, PIVOT_Z], () => {
    // A full forward socket, a half-cylinder cut away on the ejection side,
    // and a flared rear mouth. The spent brass clears the cutout laterally.
    collar(m, slate, 0.086, 0.162, 0.076, 0.057, 16);
    collar(m, F.steel, 0.025, 0.031, 0.081, 0.057, 16);
    collar(m, oxide, 0.132, 0.026, 0.078, 0.074, 16);
    // Roll the window toward the player as the breech swings out.
    m.part('cradle', [0, 0, 0], () => {
      m.use(F.steelDark);
      m.lathe([[0.065, 0.422, 0], [0.073, 0.422], [0.073, 0.158],
        [0.065, 0.158], [0.065, 0.422, 0]], 18, { a0: -Math.PI / 2, a1: Math.PI / 2 });
      // The inner sleeve retracts under the outer wall to expose the round.
      m.part('sleeve', [0, 0, 0], () => {
        m.use(F.blued);
        m.lathe([[0.057, 0.415, 0], [0.064, 0.415], [0.064, 0.167], [0.057, 0.167], [0.057, 0.415, 0]],
          20, { a0: Math.PI / 2, a1: 1.5 * Math.PI });
      });
      for (const y of [-0.069, 0.069]) {
        block(m, F.steel, [0, y, 0.291], [0.016, 0.009, 0.253]);
        block(m, oxide, [-0.009, y, 0.291], [0.003, 0.008, 0.212], 0.001);
      }
    });
    m.use(F.anodized);
    m.lathe([[0.068, 0.441, 0], [0.082, 0.441], [0.082, 0.415],
      [0.058, 0.415], [0.058, 0.429], [0.068, 0.441, 0]], 28);
    collar(m, oxide, 0.425, 0.012, 0.083, 0.079, 28);
    collar(m, F.steel, 0.441, 0.004, 0.079, 0.068, 28);
    ammunition(m);
  });
}

function ammunition(m: Mesher): void {
  for (const name of ['shell', 'spent']) {
    m.part(name, [0, 0, ROUND_BASE], () => {
      m.use(F.brass);
      m.lathe([[0, 0, 0], [0.056, 0], [0.056, -0.013], [0.049, -0.017], [0.052, -0.025],
        [0.049, -0.221], [0.046, -0.232], [0.042, -0.232], [0.042, -0.012], [0, -0.012, 0]], 28);
      collar(m, F.copper, 0, 0.006, 0.025, 0.014);
      collar(m, F.blued, 0, 0.003, 0.047, 0.045);
      m.at([0, 0, 0.001], null, () => {
        m.use(name === 'spent' ? F.black : F.steel);
        m.cyl(0.013, 0.004, 18);
      });
      for (let i = 0; i < 8; i++) {
        m.at([0, 0, 0], [0, 0, i * Math.PI / 4], () =>
          block(m, F.steelDark, [0.035, 0, 0.0005], [0.009, 0.003, 0.001], 0));
      }
      if (name === 'spent') {
        collar(m, F.black, -0.226, 0.014, 0.046, 0.042);
        return;
      }
      m.use(slate);
      m.lathe([[0, -0.213, 0], [0.047, -0.213], [0.052, -0.246], [0.052, -0.299],
        [0.043, -0.343], [0.022, -0.388], [0.01, -0.404], [0, -0.405, 0]], 28);
      collar(m, oxide, -0.276, 0.039, 0.053, 0.05);
      collar(m, F.copper, -0.242, 0.011, 0.054, 0.048);
      m.part('clusterShell', [0, 0, -0.321], () => collar(m, F.yellow, 0, 0.033, 0.053, 0.043));
    });
  }
}

function build(kit: Kit): Model {
  const m = kit.mesher();
  forwardFrame(m);
  cannon(m);
  shoulder(m);
  receiver(m);
  grips(m);
  sight(m);
  swingBreech(m);
  const model = new Model(m, kit.mats, {
    glows: { reticle: [0xff6327, 3.4], breech: [0x6ef2fa, 2.1], fuze: [0xffb22b, 2.5] },
  });
  model.socket('muzzle', [0, 0, LIP], [0, 0, 0], 'barrel');
  model.socket('eject', [-0.132, AXIS, 0.016]);
  model.hand('gripR', [0.027, -0.048, 0.066], [0.02, -1, 0.21], [-0.34, -0.17, -0.93]);
  model.foregrip('gripL', [-0.1, -0.047, -0.484]);
  model.hand('latch', [-0.097, 0.127, 0.014], [0, 1, 0], [0.62, 0.28, -0.73], 'door');
  model.hand('feed', [-0.045, -0.024, -0.163], [0, 1, 0], [0.28, 0.47, -0.84], 'shell');
  model.hand('push', [-0.018, -0.012, 0.029], [-0.55, 0.83, 0], [0.27, 0.55, -0.79], 'shell');
  model.hand('underDoor', [-0.313, 0.023, -0.065], [-0.6, 0.79, 0], [0.61, 0.58, -0.55]);
  model.hand('rim', [-0.081, -0.012, 0.397], [0, 1, 0], [0.22, 0.51, -0.83], 'breech');
  return model;
}

/** Close the small gap first. Once in contact, case and piston move as a pair. */
function ram(a: Anim, approach: number, stroke: number, round: 'shell' | 'spent'): void {
  const travel = stroke * RAM_STROKE;
  a.parts.rammer!.position.z -= approach * RAM_CLEARANCE + travel;
  a.parts[round]!.position.z -= travel;
}

function eject(a: Anim, t: number): void {
  // Independent of reload. The last round still kicks out with no reserve.
  const { door, spent, lock } = a.parts;
  a.parts.sleeve!.rotation.z = Math.PI * hold(t, 0, 0.052, 0.102, 0.168);
  door!.rotation.z = 1.78 * hold(t, 0.008, 0.062, 0.124, 0.189);
  lock!.position.y += 0.045 * hold(t, 0, 0.026, 0.176, 0.207);
  spent!.visible = t < 0.32;
  ram(a, 1 - seg(t, 0.043, 0.052), 1 - outCubic(seg(t, 0, 0.043)), 'spent');
  const flight = seg(t, 0.052, 0.32);
  const tumble = seg(t, 0.094, 0.32);
  spent!.position.x -= 1.34 * flight;
  spent!.position.y += 0.073 * bump(t, 0.078, 0.241) - 0.4 * inQuad(tumble);
  spent!.position.z -= 0.182 * tumble;
  spent!.rotation.y += 3.83 * tumble;
  spent!.rotation.x -= 1.7 * tumble;
}

function load(a: Anim, p: number): void {
  const { door, lock, breech, shell } = a.parts;
  // Hand opens the door on the bolt cue. Only after the lip clears does
  // the chamber pivot left, bringing its rear opening past the stock.
  const open = outCubic(seg(p, 0.12, 0.208));
  const close = inQuad(seg(p, 0.806, 0.84));
  const snap = p >= 0.84 ? thud(seg(p, 0.84, 0.933)) : 0;
  door!.rotation.z += 1.92 * (open - close) + 0.026 * snap;
  lock!.position.y += 0.046 * hold(p, 0.089, 0.12, 0.819, 0.848);
  const swing = outCubic(seg(p, 0.204, 0.324)) - inOut(seg(p, 0.603, 0.684));
  const catchStop = p >= 0.324 ? thud(seg(p, 0.324, 0.405)) : 0;
  breech!.rotation.y = -1.32 * swing + 0.025 * catchStop;
  a.glow('breech', p > 0.84 ? 1 + snap : 0.03);

  // The shell inherits the chamber's frame. Lift it fully behind the mouth,
  // align before entry, then push along the local bore and carry it home.
  shell!.visible = p >= 0.275;
  const low = 1 - inOut(seg(p, 0.282, 0.452));
  const insert = inOut(seg(p, 0.458, 0.564));
  shell!.position.z += 0.465 * (1 - insert);
  shell!.position.y -= 0.565 * low;
  shell!.position.x -= 0.105 * low;
  shell!.rotation.x += 0.29 * low;
  shell!.rotation.y += 0.24 * low;

  // Show the last 176 mm of powered feed through the open side before the
  // hand shuts the door. Hold the piston against the primer until firing.
  const drive = inOut(seg(p, 0.709, 0.786));
  const impact = p >= 0.786 ? thud(seg(p, 0.786, 0.841)) : 0;
  a.parts.cradle!.rotation.z = -2.36 * swing;
  a.parts.sleeve!.rotation.z += Math.PI * hold(p, 0.175, 0.314, 0.827, 0.895);
  ram(a, inOut(seg(p, 0.684, 0.709)), drive, 'shell');
  a.gunP.z -= 0.018 * impact;
  a.gunR.x -= 0.014 * impact;

  const present = hold(p, 0.012, 0.238, 0.833, 1);
  const offer = hold(p, 0.158, 0.342, 0.604, 0.696);
  const seat = bump(p, 0.546, 0.629);
  // Keep the muzzle forward. Shift the receiver just enough to clear the stock.
  a.gunP.x += 0.067 * present - 0.078 * offer + 0.016 * seat;
  a.gunP.y += 0.028 * present - catchStop * 0.009 + snap * 0.014;
  a.gunP.z -= 0.177 * present + 0.186 * offer + 0.014 * seat;
  a.gunR.z -= 0.205 * present - 0.04 * snap;
  a.gunR.x -= 0.054 * offer;

  const h = a.left;
  h.fingerRate = 39;
  h.to('latch', inOut(seg(p, 0.032, 0.111)));
  h.to('feed', inOut(seg(p, 0.205, 0.323)));
  h.to('push', inOut(seg(p, 0.457, 0.532)));
  h.to('rim', inOut(seg(p, 0.557, 0.605)));
  h.to('underDoor', inOut(seg(p, 0.64, 0.694)));
  h.to('latch', inOut(seg(p, 0.694, 0.75)));
  h.to('gripL', inOut(seg(p, 0.854, 0.982)));
  h.shape(HANDS.cup, hold(p, 0.218, 0.308, 0.463, 0.507));
  h.shape(HANDS.open, hold(p, 0.47, 0.532, 0.643, 0.704));
}

function animate(a: Anim): void {
  pullTrigger(a);
  const t = a.sinceFire;
  a.parts.shell!.visible = a.mag > 0 && t >= 0.32;
  a.parts.spent!.visible = false;
  a.glow('breech', a.mag > 0 ? 1 : 0.03);
  a.glow('reticle', 0.07 + 0.93 * inOut(seg(a.aim, 0.56, 1)));
  if (t < 0.32) eject(a, t);
  else if (a.mag > 0 && a.reload < 0) ram(a, 1, 1, 'shell');
  if (t < 0.393) {
    // Reverse at peak recoil and hit the forward stop before the hatch closes.
    const drive = outCubic(seg(t, 0, 0.048));
    const returnStroke = inOut(seg(t, 0.048, 0.144));
    const strike = t >= 0.144 ? thud(seg(t, 0.144, 0.184)) : 0;
    a.parts.barrel!.position.z += TRAVEL * (drive - returnStroke);
    const brace = hold(t, 0.009, 0.084, 0.098, 0.338);
    a.gunR.x += 0.048 * brace - 0.008 * strike;
    a.gunP.z += 0.025 * brace;
    a.gunP.y -= 0.017 * bump(t, 0.066, 0.393);
  }
  // Seat the rear pad before the support hand finishes bringing the muzzle up.
  const carry = 1 - inOut(seg(a.draw, 0, 0.71));
  const raise = 1 - inOut(seg(a.draw, 0.13, 0.88));
  a.gunP.z -= 0.17 * carry;
  a.gunP.x += 0.12 * carry;
  a.gunP.y -= 0.29 * carry;
  a.gunR.z += 0.26 * carry;
  a.gunR.x += 0.029 * bump(a.draw, 0.694, 1) - 0.37 * raise;
  if (a.reload >= 0) load(a, a.reload);
}

export function howitzerDef(kit: Kit): ViewDef {
  return {
    id: 'howitzer', model: build(kit),
    pos: [0.352, -0.319, -0.46], rot: [-0.009, 0.091, -0.028],
    sight: EYE, relief: 0.204,
    recoil: { back: 0.052, lift: 0.016, pitch: 0.081, yaw: 0.006, roll: 0, omega: 22, zeta: 0.74 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.foregrip },
    heatPerShot: 0.18,
    mods: { howitzerCluster: { part: 'clusterFuze', also: ['clusterBand', 'clusterShell'] } },
    animate,
  };
}
