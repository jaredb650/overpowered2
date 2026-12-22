/**
 * The Quiver's second batch of mods (2026-12-22), as geometry: six warheads (nose, micro tip colours and flank module), the
 * Cordon and Procession muzzle assemblies, the Ram motor's breech, the two rear vents, the Ground runner's altimeter, the Chain
 * bus, the Salvo link, the wire spool, the ground radar and the Loader's assistant. quiverParts.ts builds the pods and hangs
 * these on the same mounts as the first sixteen, so every launcher takes every one of them.
 */
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { circle, poly, rect } from '../kit/shapes';
import { hexX, hose, knurl, screwY } from '../kit/details';
import { AXIS, HALF, TOP } from './quiverSpec';

const SHELL = { ...F.anodizedGrey, color: 0x879ba6, rough: 0.4 };
const SLATE = { ...F.anodized, color: 0x364d5c };
const FUEL = { ...F.anodized, color: 0xb8622a, rough: 0.45 };
const SAND = { ...F.anodized, color: 0xc7b48a, rough: 0.5 };
const FROST = { ...F.anodizedGrey, color: 0xbfe3f2, rough: 0.22 };
const BILE = { ...F.anodized, color: 0x79c628, rough: 0.2 };
const VOID = { ...F.black, color: 0x07060a };

export type NewWarhead = 'thermo' | 'napalm' | 'arc' | 'cryo' | 'gravity' | 'acid';
export const NEW_WARHEADS: readonly NewWarhead[] = ['thermo', 'napalm', 'arc', 'cryo', 'gravity', 'acid'];

const TAU = Math.PI * 2;

/** The nose cap of one of the six on a round, as `warheadNoseGeo` (`s` 1 is a 66 mm round's). Nothing is wider than the bore. */
export function newNoseGeo(m: Mesher, kind: NewWarhead, s: number): void {
  // Ten small rounds carry a copy of each nose (four in the box, six in the pod): the fine work is for the SAM's, seen whole.
  const big = s > 1.2;
  const seg = big ? 16 : 8;
  const thin = { chamfer: 0, smooth: 38 };
  switch (kind) {
    case 'thermo':
      // A blunt fuel can: flat face, sand body, amber band, and a ring of ports the fuel comes out of.
      m.use(SAND);
      m.lathe([[0.0218 * s, 0.01 * s, 0], [0.0228 * s, 0.002 * s], [0.0228 * s, -0.046 * s], [0.0205 * s, -0.053 * s, 0]], seg, thin);
      m.use(F.steelDark);
      m.lathe([[0.0206 * s, -0.052 * s, 0], [0.0186 * s, -0.057 * s], [0, -0.057 * s, 0]], seg, { chamfer: 0 });
      m.use(F.yellow);
      m.lathe([[0.0228 * s, -0.012 * s, 0], [0.0232 * s, -0.014 * s], [0.0232 * s, -0.022 * s], [0.0228 * s, -0.024 * s, 0]], seg, { chamfer: 0 });
      m.use(F.brass);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU;
        m.at([Math.cos(a) * 0.012 * s, Math.sin(a) * 0.012 * s, -0.058 * s], null, () => (big ? m.pipe(0.0034 * s, 0.0019 * s, 0.005 * s, 8) : m.box(0.0044 * s, 0.0044 * s, 0.004 * s, 0)));
      }
      return;
    case 'napalm':
      // A round-shouldered tank in burnt orange, a filler cap on the nose and a weld round its waist.
      m.use(FUEL);
      m.lathe([[0.0218 * s, 0.01 * s, 0], [0.0227 * s, 0], [0.0227 * s, -0.026 * s], [0.0205 * s, -0.042 * s], [0.014 * s, -0.053 * s], [0.006 * s, -0.057 * s, 0]], seg, thin);
      m.use(F.steel);
      m.lathe([[0.0226 * s, -0.012 * s, 0], [0.0232 * s, -0.0135 * s], [0.0226 * s, -0.015 * s, 0]], seg, { chamfer: 0 });
      m.use(F.brass);
      m.lathe([[0.0075 * s, -0.054 * s, 0], [0.0085 * s, -0.058 * s], [0.0085 * s, -0.064 * s], [0.004 * s, -0.067 * s], [0, -0.067 * s, 0]], Math.max(6, seg - 3), { chamfer: 0 });
      return;
    case 'arc':
      // White ceramic insulators stacked on a core, copper wound between them, a brass electrode out in front.
      m.use(F.white);
      m.lathe([
        [0.0218 * s, 0.01 * s, 0], [0.0222 * s, 0.002 * s], [0.017 * s, -0.004 * s], [0.0205 * s, -0.012 * s], [0.0145 * s, -0.018 * s],
        [0.0175 * s, -0.026 * s], [0.0115 * s, -0.032 * s], [0.0138 * s, -0.039 * s], [0.007 * s, -0.045 * s, 0],
      ], seg, { chamfer: 0, smooth: 20 });
      m.use(F.copperCoil);
      for (const [r, z] of [[0.0185, -0.004], [0.0158, -0.019], [0.0128, -0.033]] as const) {
        m.lathe([[r * s, (z + 0.002) * s, 0], [(r + 0.0012) * s, z * s], [r * s, (z - 0.002) * s, 0]], seg, { chamfer: 0 });
      }
      m.use(F.brass);
      m.lathe([[0.0044 * s, -0.044 * s, 0], [0.0036 * s, -0.07 * s], [0.0064 * s, -0.074 * s], [0.0064 * s, -0.079 * s], [0, -0.086 * s, 0]], 7, thin);
      return;
    case 'cryo':
      // A frosted flask in a steel collar with cooling fins, and a clear dome with the cold in it.
      m.use(F.steel);
      m.lathe([[0.0218 * s, 0.01 * s, 0], [0.0226 * s, 0.003 * s], [0.0226 * s, -0.008 * s], [0.0205 * s, -0.011 * s, 0]], seg, { chamfer: 0 });
      m.use(FROST);
      m.lathe([[0.0195 * s, -0.01 * s, 0], [0.0198 * s, -0.034 * s], [0.016 * s, -0.05 * s], [0.009 * s, -0.058 * s, 0]], seg, thin);
      m.use(F.steelDark);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        m.at([Math.cos(a) * 0.0208 * s, Math.sin(a) * 0.0208 * s, -0.024 * s], [0, 0, a], () => m.box(0.0034 * s, 0.0014 * s, 0.026 * s, 0));
      }
      m.glass(() => m.lathe([[0.009 * s, -0.057 * s, 0], [0.0078 * s, -0.063 * s], [0.004 * s, -0.067 * s], [0, -0.068 * s, 0]], 8, thin));
      return;
    case 'gravity':
      // Three steel claws holding a ball of nothing, with one thin lit ring round it.
      m.use(F.blued);
      m.lathe([[0.0218 * s, 0.01 * s, 0], [0.0226 * s, 0.002 * s], [0.0215 * s, -0.012 * s], [0.0105 * s, -0.018 * s, 0]], seg, thin);
      m.use(VOID);
      m.lathe([[0, -0.02 * s, 0], [0.0095 * s, -0.026 * s], [0.0128 * s, -0.036 * s], [0.0095 * s, -0.046 * s], [0, -0.05 * s, 0]], seg, { chamfer: 0, smooth: 60 });
      m.glow('gravLed', () => m.at([0, 0, -0.036 * s], null, () => m.pipe(0.0142 * s, 0.0131 * s, 0.0024 * s, big ? 18 : 9)));
      m.use(F.steel);
      for (let k = 0; k < 3; k++) {
        m.at([0, 0, 0], [0, 0, (k / 3) * TAU + 0.5], () => m.at([0.0172 * s, 0, -0.034 * s], null, () => {
          m.top(poly([[0.0045 * s, 0.024 * s], [0.0048 * s, -0.014 * s], [-0.0055 * s, -0.031 * s], [-0.009 * s, -0.031 * s],
            [0, -0.014 * s], [-0.0002 * s, 0.024 * s]], big ? 0.0008 * s : 0), 0.0044 * s, { bevel: big ? 0.0004 * s : 0 });
        }));
      }
      return;
    case 'acid':
      // A green ampoule in a wire cage, black rubber where it meets the round.
      m.use(F.rubber);
      m.lathe([[0.0218 * s, 0.01 * s, 0], [0.0228 * s, 0.002 * s], [0.0228 * s, -0.007 * s], [0.018 * s, -0.01 * s, 0]], seg, { chamfer: 0 });
      m.use(BILE);
      m.lathe([[0.0165 * s, -0.009 * s, 0], [0.0172 * s, -0.036 * s], [0.0125 * s, -0.049 * s], [0.005 * s, -0.055 * s, 0]], seg, thin);
      m.use(F.steel);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + 0.4;
        m.at([Math.cos(a) * 0.0186 * s, Math.sin(a) * 0.0186 * s, -0.025 * s], [0, 0, a], () => m.box(0.002 * s, 0.002 * s, 0.036 * s, 0));
      }
      m.at([0, 0, -0.043 * s], null, () => m.pipe(0.0196 * s, 0.0172 * s, 0.003 * s, seg));
      m.use(F.steelDark);
      m.lathe([[0.0062 * s, -0.053 * s, 0], [0.0062 * s, -0.061 * s], [0, -0.0625 * s, 0]], 6, { chamfer: 0 });
      return;
  }
}

/** The micro cassette's band and its cells' tips, by warhead. */
export const MICRO_LOOK: Readonly<Record<NewWarhead, { band: Finish; tip: Finish; shape: 'blunt' | 'spike' | 'dome' }>> = {
  thermo: { band: SAND, tip: F.steelDark, shape: 'blunt' },
  napalm: { band: FUEL, tip: F.brass, shape: 'dome' },
  arc: { band: F.white, tip: F.copper, shape: 'spike' },
  cryo: { band: FROST, tip: F.steel, shape: 'dome' },
  gravity: { band: F.blued, tip: VOID, shape: 'dome' },
  acid: { band: BILE, tip: F.rubber, shape: 'blunt' },
};

/** The left flank's ordnance module for each of the six (`ordThermo`...), where the first four's sit. */
export function buildNewOrd(m: Mesher, ox: number, oy: number, oz: number): void {
  const base = (finish: Finish): void => {
    m.use(finish);
    m.side(poly([[0.049, -0.024], [0.049, 0.02, 0.004], [0.037, 0.028, 0.005], [-0.039, 0.028, 0.005], [-0.049, 0.018, 0.004], [-0.049, -0.024, 0.004]], 0.002, 1), 0.016, { bevel: 0.0014 });
    hexX(m, -0.0085, -0.018, 0.04, -1, 0.0018);
    hexX(m, -0.0085, -0.018, -0.04, -1, 0.0018);
  };
  m.part('ordThermo', [ox, oy, oz], () => {
    // A fuel bottle strapped flat to the cheek, with its valve.
    base(SLATE);
    m.at([-0.013, 0.003, -0.004], null, () => {
      m.use(SAND);
      m.lathe([[0.004, 0.034, 0], [0.0112, 0.029], [0.0112, -0.029], [0.004, -0.035, 0]], 12, { chamfer: 0.0006, smooth: 40 });
      m.use(F.steelDark);
      for (const z of [-0.018, 0.018]) m.at([0, 0, z], null, () => m.pipe(0.0121, 0.0106, 0.005, 12));
      m.use(F.brass);
      m.at([0, 0, 0.039], null, () => m.cyl(0.0052, 0.009, 8, 0.0005));
    });
  });
  m.part('ordNapalm', [ox, oy, oz], () => {
    // Two small tanks and the line between them.
    base(F.steelDark);
    for (const [y, z] of [[0.012, 0.002], [-0.01, -0.006]] as const) {
      m.at([-0.012, y, z], null, () => {
        m.use(FUEL);
        m.lathe([[0.003, 0.032, 0], [0.0088, 0.028], [0.0088, -0.028], [0.003, -0.033, 0]], 10, { chamfer: 0, smooth: 40 });
        m.use(F.brass);
        m.at([0, 0, 0.034], null, () => m.cyl(0.0035, 0.007, 8, 0));
      });
    }
  });
  m.part('ordArc', [ox, oy, oz], () => {
    // A row of ceramic posts with copper between: it holds the charge the heads leave with.
    base(F.black);
    for (let i = 0; i < 4; i++) {
      m.at([-0.0125, 0.003, -0.031 + i * 0.0205], [Math.PI / 2, 0, 0], () => {
        m.use(F.white);
        m.cyl(0.0056, 0.034, 9, 0.0006);
        m.use(F.copperCoil);
        for (const z of [-0.009, 0, 0.009]) m.at([0, 0, z], null, () => m.cyl(0.0067, 0.004, 9, 0));
      });
    }
    m.use(F.black);
    m.at([-0.0095, -0.018, 0], null, () => m.box(0.004, 0.0065, 0.05, 0));
    m.glow('arcLed', () => m.at([-0.0118, -0.018, 0], null, () => m.box(0.001, 0.0022, 0.044, 0)));
  });
  m.part('ordCryo', [ox, oy, oz], () => {
    // A frosted flask behind a finned guard.
    base(SHELL);
    m.at([-0.011, 0.004, 0], null, () => {
      m.use(FROST);
      m.lathe([[0.004, 0.036, 0], [0.0098, 0.031], [0.0098, -0.031], [0.004, -0.036, 0]], 12, { chamfer: 0, smooth: 45 });
      m.use(F.steelDark);
      for (let i = 0; i < 6; i++) m.at([-0.001, 0, -0.025 + i * 0.01], null, () => m.box(0.022, 0.026, 0.0014, 0));
    });
  });
  m.part('ordGravity', [ox, oy, oz], () => {
    // A black well with one lit ring in a blued bezel.
    base(F.blued);
    m.at([-0.0095, 0.002, 0], [0, Math.PI / 2, 0], () => {
      m.use(F.steel);
      m.pipe(0.0222, 0.0178, 0.007, 20);
      m.use(VOID);
      m.cyl(0.0178, 0.003, 18, 0);
      m.at([0, 0, -0.002], null, () => m.lathe([[0.0072, 0.001, 0], [0.0062, -0.0045], [0.003, -0.007], [0, -0.0076, 0]], 12, { chamfer: 0, smooth: 60 }));
      m.glow('gravLed', () => m.at([0, 0, -0.0026], null, () => m.pipe(0.0128, 0.0114, 0.0016, 20)));
    });
  });
  m.part('ordAcid', [ox, oy, oz], () => {
    // Three ampoules in a rubber rack.
    base(F.rubber);
    for (let i = 0; i < 3; i++) {
      m.at([-0.012, 0.004, -0.024 + i * 0.024], [Math.PI / 2, 0, 0], () => {
        m.use(BILE);
        m.lathe([[0.003, 0.018, 0], [0.0068, 0.014], [0.0068, -0.012], [0.004, -0.017, 0]], 10, { chamfer: 0, smooth: 45 });
        m.use(F.steel);
        m.at([0, 0, -0.019], null, () => m.cyl(0.0046, 0.006, 8, 0));
      });
    }
  });
}

// -------------------------------------------------------------------------------------------------
// Muzzle assemblies, breech and vents: one function each, sized to a pod's half width and height
// -------------------------------------------------------------------------------------------------

/** A frame round the face, square with rounded corners or, for the SAM's tube, round. */
function frame(m: Mesher, hw: number, hh: number, wall: number, depth: number, round: boolean, bevel = 0.0014): void {
  if (round) m.pipe(hw + wall, hw, depth, 22);
  else m.front(rect(-hw - wall, -hh - wall, hw + wall, hh + wall, 0.013, 1), depth, { bevel, holes: [rect(-hw, -hh, hw, hh, 0.009, 1)] });
}

/** `quiverRing`: a crown of outward-splayed steering paddles round the mouth, each with its own little nozzle. */
export function ringCrown(m: Mesher, hw: number, hh: number, y: number, zFace: number, round = false): void {
  m.at([0, y, zFace - 0.022], null, () => {
    m.use(F.blued);
    m.at([0, 0, 0.012], null, () => frame(m, hw + 0.001, hh + 0.001, 0.008, 0.02, round));
    m.use(F.yellow);
    m.at([0, 0, -0.002], null, () => frame(m, hw + 0.002, hh + 0.002, 0.0055, 0.005, round, 0));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + Math.PI / 8;
      // Out to the frame along this angle: the square's edge, or the circle's.
      const reach = round ? hw + 0.006 : Math.min((hw + 0.006) / Math.max(1e-3, Math.abs(Math.cos(a))), (hh + 0.006) / Math.max(1e-3, Math.abs(Math.sin(a))));
      m.at([Math.cos(a) * reach, Math.sin(a) * reach, -0.004], [0, 0, a], () => m.at([0, 0, 0], [0, 0.5, 0], () => {
        m.use(k % 2 ? SHELL : F.copper);
        m.top(poly([[-0.0035, 0.017], [0.0065, 0.012], [0.0095, -0.02], [0.003, -0.034], [-0.0035, -0.028]], 0), 0.011, { bevel: 0.0008 });
        m.use(F.steelDark);
        m.at([0.0045, 0, -0.03], null, () => m.pipe(0.0038, 0.0024, 0.007, 6));
      }));
    }
    m.use(F.black);
    m.at([-hw * 0.6, hh + 0.0095, 0.013], null, () => m.box(0.011, 0.0022, 0.0135, 0));
    m.glow('ringLed', () => m.at([-hw * 0.6, hh + 0.0095, 0.0203], null, () => m.box(0.008, 0.0016, 0.001, 0)));
  });
}

/** `quiverLine`: a stepped rangefinder ladder out over the mouth, a rung for every step the salvo takes. */
export function lineLadder(m: Mesher, hw: number, yTop: number, zFace: number): void {
  m.at([0, yTop, zFace], null, () => {
    const w = Math.min(hw * 0.62, 0.044);
    m.mirror(() => {
      m.at([w, 0.01, -0.028], null, () => {
        m.use(SLATE);
        m.side(poly([[0.075, -0.011], [0.075, 0.004], [0.05, 0.012], [-0.02, 0.013], [-0.068, 0.004], [-0.068, -0.005], [-0.02, -0.009], [0.03, -0.012]], 0.002, 1), 0.0095, { bevel: 0.0014,
          holes: [-0.036, -0.012, 0.012].map(z => rect(z - 0.0075, -0.0035, z + 0.0075, 0.0055, 0.0025, 1)) });
      });
      m.at([w + 0.002, 0.004, 0.01], null, () => {
        m.use(F.parkerized);
        m.box(0.012, 0.014, 0.024, 0.0014);
        hexX(m, 0.0062, 0, 0, 1, 0.0022);
      });
    });
    for (let i = 0; i < 5; i++) {
      const z = 0.012 - i * 0.0215;
      m.at([0, 0.0125 + (i === 0 ? 0.002 : 0) - i * 0.0008, z], null, () => {
        m.use(i % 2 ? F.brass : F.steel);
        m.front(poly([[-w, -0.0026], [w, -0.0026], [w * 0.8, 0.0034], [-w * 0.8, 0.0034]], 0), 0.0072, { bevel: 0.0005 });
        // Each rung's own emitter, looking a little further on than the last.
        m.at([0, 0.0052, -0.001], [-0.1 * i, 0, 0], () => {
          m.use(F.steelDark);
          m.pipe(0.0044, 0.0029, 0.0085, 8);
          m.glass(() => m.at([0, 0, -0.0028], null, () => m.cyl(0.0028, 0.0008, 8, 0)));
        });
      });
    }
    m.use(F.black);
    m.at([-w * 0.6, 0.0195, 0.0165], null, () => m.box(0.014, 0.0036, 0.0012, 0));
    m.glow('lineLed', () => m.at([-w * 0.6, 0.0195, 0.0173], null, () => m.box(0.01, 0.0016, 0.0008, 0)));
  });
}

/** `quiverRam`: a hardened breech ring with four gusseted boosters, blued steel and copper bells. */
export function ramBreech(m: Mesher, hw: number, hh: number, y: number, zRear: number, round = false): void {
  m.at([0, y, zRear + 0.024], null, () => {
    m.use(F.blued);
    frame(m, hw - 0.003, hh - 0.003, 0.0135, 0.046, round, 0.0026);
    m.use(F.steel);
    m.at([0, 0, -0.014], null, () => frame(m, hw + 0.004, hh + 0.004, 0.0085, 0.006, round, 0.0008));
    const d = round ? 0.76 : 0.95;
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      m.at([sx * (hw * d + 0.004), sy * (hh * d + 0.004), 0.008], null, () => {
        // A gusset into the corner, the booster's body on it, a collar, and the bell.
        m.use(SHELL);
        m.at([-sx * 0.004, -sy * 0.004, -0.004], [0, 0, sx * sy * Math.PI / 4], () => m.box(0.026, 0.011, 0.034, 0.0012));
        m.use(F.steel);
        m.lathe([[0.0095, 0.024, 0], [0.0128, 0.018], [0.0128, -0.022], [0.006, -0.032, 0]], 12, { chamfer: 0.0006 });
        m.use(F.brass);
        m.at([0, 0, 0.008], null, () => m.pipe(0.0138, 0.012, 0.006, 12));
        m.use(F.copper);
        m.at([0, 0, 0.022], null, () => m.lathe([[0.0122, 0.017, 0], [0.0138, 0.017], [0.0092, 0, 0]], 12, { chamfer: 0 }));
        m.at([0, 0, 0.022], null, () => m.lathe([[0.007, 0, 0], [0.0122, 0.017, 0]], 12, { chamfer: 0 }));
      });
    }
  });
}

/** The vents' sleeve: it runs back through whatever breech is fitted, so a vent and a motor never fight for the same tail. */
function ventSleeve(m: Mesher, hw: number, hh: number, round: boolean): void {
  m.use(F.steelDark);
  m.at([0, 0, 0.034], null, () => frame(m, hw - 0.0095, hh - 0.0095, 0.0032, 0.07, round, 0));
}

/** `quiverScorch`: a flared burner cage with a pilot either side. */
export function scorchVent(m: Mesher, hw: number, hh: number, y: number, zRear: number, round = false): void {
  m.at([0, y, zRear], null, () => {
    ventSleeve(m, hw, hh, round);
    m.at([0, 0, 0.078], null, () => {
      m.use(F.blued);
      frame(m, hw - 0.007, hh - 0.007, 0.01, 0.014, round, 0.0014);
      // The mouth, opening out: four raked plates (or a bell) with the heat gone into them.
      m.use(F.copper);
      if (round) m.at([0, 0, 0.008], null, () => {
        m.lathe([[hw + 0.0135, 0.036, 0], [hw + 0.016, 0.036], [hw - 0.002, 0, 0]], 22, { chamfer: 0 });
        m.lathe([[hw - 0.0045, 0, 0], [hw + 0.0135, 0.036, 0]], 22, { chamfer: 0 });
      });
      else {
        // Each plate is a trapezoid hinged on the frame, wide enough at the lip to meet its neighbours at the corners.
        const deep = 0.042;
        const tilt = 0.42;
        const out = deep * Math.sin(tilt);
        for (const k of [1, -1] as const) {
          m.at([0, k * (hh - 0.001), 0.004], [-k * tilt, 0, 0], () => m.top(poly([[-hw - 0.001, 0], [hw + 0.001, 0], [hw + 0.001 + out, deep], [-hw - 0.001 - out, deep]], 0), 0.0032, { bevel: 0.0007 }));
          m.at([k * (hw - 0.001), 0, 0.004], [0, k * tilt, 0], () => m.side(poly([[0, -hh - 0.001], [deep, -hh - 0.001 - out], [deep, hh + 0.001 + out], [0, hh + 0.001]], 0), 0.0032, { bevel: 0.0007 }));
        }
        // A rib down the middle of each, burnt dark.
        m.use(F.steelDark);
        for (const k of [1, -1] as const) {
          m.at([0, k * (hh + 0.0105), 0.0225], [-k * tilt, 0, 0], () => m.box(hw * 1.1, 0.0034, 0.006, 0.0006));
          m.at([k * (hw + 0.0105), 0, 0.0225], [0, k * tilt, 0], () => m.box(0.0034, hh * 1.1, 0.006, 0.0006));
        }
      }
    });
    m.mirror(() => m.at([hw + 0.004, -hh * 0.5, 0.084], null, () => {
      m.use(F.brass);
      m.cyl(0.0052, 0.03, 9, 0.0005);
      m.glow('pilotLed', () => m.at([0, 0, 0.0162], null, () => m.cyl(0.0026, 0.0014, 8, 0)));
    }));
  });
}

/** `quiverKicker`: a blast plate with two swept thrusters, wide open. */
export function kickerVent(m: Mesher, hw: number, hh: number, y: number, zRear: number, round = false): void {
  m.at([0, y, zRear], null, () => {
    ventSleeve(m, hw, hh, round);
    m.at([0, 0, 0.076], null, () => {
      m.use(SHELL);
      frame(m, hw - 0.007, hh - 0.007, 0.011, 0.012, round, 0.0016);
      m.use(F.red);
      m.at([0, 0, 0.0085], null, () => frame(m, hw - 0.004, hh - 0.004, 0.0045, 0.005, round, 0));
    });
    m.mirror(() => m.at([hw + 0.013, 0, 0.07], [0, 0.32, 0], () => {
      m.use(F.steel);
      m.lathe([[0.0185, 0.046, 0], [0.0208, 0.046], [0.0115, 0.012], [0.0148, 0.004], [0.0148, -0.02], [0.008, -0.031, 0]], 16, { chamfer: 0.0005 });
      m.lathe([[0.0085, 0.01, 0], [0.0185, 0.046, 0]], 16, { chamfer: 0 });
      // Held on by a yoke off the blast plate.
      m.use(F.steelDark);
      for (const y of [-0.0115, 0.0115]) m.at([-0.007, y, -0.006], null, () => m.box(0.026, 0.0065, 0.02, 0.0009));
      m.use(F.copper);
      m.at([0, 0, -0.008], null, () => m.pipe(0.0158, 0.0142, 0.007, 16));
      m.use(F.steelDark);
      for (let i = 0; i < 3; i++) m.at([0, 0, 0.016], [0, 0, (i / 3) * TAU + 0.5], () => m.at([0.0145, 0, 0.004], [0, -0.28, 0], () => m.box(0.003, 0.0026, 0.028, 0)));
    }));
  });
}

// -------------------------------------------------------------------------------------------------
// Deck, sight and right flank
// -------------------------------------------------------------------------------------------------

/** Ground runner's altimeter (`modSkim`), the Chain bus (`chainBus`) and the Salvo link (`modVolley`): on `deckMount`. */
export function buildNewDeck(m: Mesher): void {
  m.part('modSkim', [0, TOP, -0.105], () => {
    m.use(F.parkerized);
    m.box(0.066, 0.01, 0.136, 0.0016, 0.003);
    // Two swept winglets, for the look of the thing it does to the missiles, over a horn that points at the floor ahead.
    m.mirror(() => m.at([0.03, 0.01, 0.014], [0, 0, 0.3], () => {
      m.use(SHELL);
      m.top(poly([[0, -0.05], [0.026, -0.006], [0.029, 0.03], [0.02, 0.034], [0, 0.03]], 0.0016, 1), 0.0046, { bevel: 0.0011 });
      m.use(F.yellow);
      m.at([0.0225, 0.0002, 0.021], null, () => m.box(0.006, 0.0052, 0.012, 0));
    }));
    m.at([0, 0.02, 0.002], null, () => {
      m.use(SLATE);
      m.side(poly([[0.05, -0.012], [0.05, 0.004, 0.003], [0.02, 0.012, 0.004], [-0.034, 0.008, 0.004], [-0.052, -0.012]], 0.002, 1), 0.036, { bevel: 0.0016 });
      m.at([0, -0.001, -0.054], [0.5, 0, 0], () => {
        m.use(F.brass);
        m.front(rect(-0.015, -0.009, 0.015, 0.009, 0.0016, 1), 0.022, { bevel: 0.0008, holes: [rect(-0.0125, -0.0066, 0.0125, 0.0066, 0.001, 1)] });
        m.use(F.black);
        m.at([0, 0, 0.006], null, () => m.box(0.026, 0.0145, 0.002, 0));
      });
    });
    m.use(F.black);
    m.at([0, 0.022, 0.0535], null, () => m.box(0.022, 0.0065, 0.0014, 0));
    m.glow('skimLed', () => m.at([0, 0.0205, 0.0543], null, () => m.box(0.018, 0.0014, 0.0008, 0)));
  });

  m.part('chainBus', [0, TOP, -0.31], () => {
    m.use(F.parkerized);
    m.box(0.062, 0.009, 0.116, 0.0016, 0.003);
    // Three charges, each smaller than the last, linked: what each missile does to the men it meets.
    [[0.036, 0.0135], [0.002, 0.0108], [-0.028, 0.0084]].forEach(([z, r], i) => {
      m.at([0, 0.006 + r!, z!], null, () => {
        m.use(i === 0 ? FUEL : i === 1 ? F.yellow : SHELL);
        m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.lathe([[r! * 0.6, 0.026, 0], [r!, 0.021], [r!, -0.021], [r! * 0.6, -0.026, 0]], 12, { chamfer: 0.0005 }));
        m.use(F.steelDark);
        m.mirror(() => m.at([0.0165, 0, 0], [0, Math.PI / 2, 0], () => m.pipe(r! + 0.0014, r! - 0.0004, 0.0045, 12)));
      });
    });
    m.use(F.copper);
    for (const [z, y] of [[0.0185, 0.0215], [-0.0135, 0.017]] as const) m.at([0, y, z], [0.18, 0, 0], () => m.box(0.012, 0.0032, 0.024, 0.0006));
    m.use(F.black);
    m.at([0, 0.009, 0.0588], null, () => m.box(0.024, 0.0045, 0.0014, 0));
    m.glow('chainLed', () => { for (let i = 0; i < 3; i++) m.at([-0.007 + i * 0.007, 0.009, 0.0596], null, () => m.box(0.0044 - i * 0.0008, 0.0018, 0.0008, 0)); });
  });

  m.part('modVolley', [0, TOP, 0.082], () => {
    m.use(F.parkerized);
    m.front(poly([[-0.037, 0], [0.037, 0], [0.037, 0.008, 0.002], [0.03, 0.013, 0.003], [-0.03, 0.013, 0.003], [-0.037, 0.008, 0.002]], 0.002, 1), 0.14, { bevel: 0.0014 });
    // One guarded switch and four heavy leads away from it, all the same length.
    m.at([0, 0.013, 0.036], null, () => {
      m.use(F.red);
      m.side(poly([[0.018, 0], [0.018, 0.008, 0.002], [-0.004, 0.014, 0.003], [-0.018, 0.004, 0.002], [-0.018, 0]], 0.001, 1), 0.024, { bevel: 0.001 });
      m.use(F.steel);
      m.at([0, 0.011, 0.012], [-0.5, 0, 0], () => m.cyl(0.0032, 0.014, 8, 0.0004));
    });
    m.use(F.copper);
    m.at([0, 0.0145, 0.01], null, () => m.box(0.058, 0.004, 0.008, 0.0005));
    for (const x of [-0.024, -0.008, 0.008, 0.024]) {
      m.use(F.rubber);
      hose(m, [[x, 0.0165, 0.008], [x, 0.0215, -0.012], [x, 0.019, -0.04], [x, 0.012, -0.062]], 0.0042, 3);
      m.use(F.brass);
      m.at([x, 0.0115, -0.064], null, () => m.cyl(0.0056, 0.01, 8, 0.0004));
    }
    m.use(F.black);
    m.at([0, 0.0068, 0.0706], null, () => m.box(0.036, 0.0062, 0.0014, 0));
    m.glow('volleyLed', () => { for (let i = 0; i < 4; i++) m.at([-0.012 + i * 0.008, 0.0068, 0.0714], null, () => m.box(0.0056, 0.0026, 0.0008, 0)); });
    m.mirror(() => screwY(m, 0.032, 0.0085, -0.05, 0.002));
  });
}

/** Wire guidance's spool and thumb stick (`modWire`) and the ground radar's dish (`modRadar`): on `sightMount`. */
export function buildNewSights(m: Mesher, px: number, py: number, pz: number): void {
  m.part('modWire', [px - 0.004, py + 0.038, pz + 0.004], () => {
    m.use(F.parkerized);
    m.front(poly([[-0.022, -0.016], [0.022, -0.016], [0.022, -0.004], [0.017, 0.001], [-0.017, 0.001], [-0.022, -0.004]], 0.002, 1), 0.12, { bevel: 0.0012 });
    // The spool, on its side between two cheeks, wound full.
    m.at([0, 0.0165, -0.022], [0, Math.PI / 2, 0], () => {
      m.use(SHELL);
      for (const z of [-0.0165, 0.0165]) m.at([0, 0, z], null, () => m.front(circle(0, 0, 0.0195, 20), 0.0032, { bevel: 0.0007, holes: [0, 1, 2, 3, 4].map(k => circle(Math.cos((k / 5) * TAU) * 0.0132, Math.sin((k / 5) * TAU) * 0.0132, 0.0029, 7)) }));
      m.use(F.copperCoil);
      m.lathe([[0.007, 0.0145, 0], [0.0158, 0.0145], [0.0166, 0.0098], [0.0158, 0.005], [0.0166, 0], [0.0158, -0.005], [0.0166, -0.0098], [0.0158, -0.0145], [0.007, -0.0145, 0]], 18, { chamfer: 0 });
      m.use(F.steelDark);
      m.cyl(0.0046, 0.04, 10, 0.0005);
    });
    // The wire leaving it, forward through an eye.
    m.use(F.copper);
    m.at([0.004, 0.032, -0.055], [0.16, 0, 0], () => m.cyl(0.0009, 0.05, 5, 0));
    m.use(F.steel);
    m.at([0.004, 0.0245, -0.066], null, () => m.pipe(0.0062, 0.0038, 0.005, 10));
    m.at([0.004, 0.01, -0.066], null, () => m.box(0.004, 0.02, 0.0044, 0.0005));
    // The stick, by the shooter's thumb.
    m.at([-0.002, 0.004, 0.036], null, () => {
      m.use(F.rubber);
      m.at([0, 0.002, 0], [-Math.PI / 2, 0, 0], () => m.lathe([[0.0036, 0.006, 0], [0.0072, 0.002], [0.0092, -0.003, 0]], 12, { chamfer: 0 }));
      m.use(F.steel);
      m.at([0, 0.0125, 0.001], [-1.35, 0, 0], () => m.cyl(0.0022, 0.013, 8, 0));
      m.use(F.red);
      m.at([0, 0.0195, 0.0026], [-1.35, 0, 0], () => { m.cyl(0.0056, 0.005, 12, 0.0007); knurl(m, 0.0058, 0.0032, F.red, 10, 0.0003); });
    });
    m.use(F.black);
    m.at([0, -0.007, 0.0606], null, () => m.box(0.018, 0.006, 0.0014, 0));
    m.glow('wireLed', () => m.at([0, -0.007, 0.0614], null, () => m.box(0.012, 0.0022, 0.0008, 0)));
  });

  m.part('modRadar', [px - 0.004, py + 0.038, pz - 0.006], () => {
    m.use(F.parkerized);
    m.front(poly([[-0.022, -0.016], [0.022, -0.016], [0.022, -0.004], [0.017, 0.001], [-0.017, 0.001], [-0.022, -0.004]], 0.002, 1), 0.11, { bevel: 0.0012 });
    // A squat receiver with a shallow dish on a fork in front of it, three struts and a horn at the focus.
    m.at([0, 0.012, 0.02], null, () => {
      m.use(SLATE);
      m.side(poly([[0.036, -0.012], [0.036, 0.006, 0.003], [0.02, 0.013, 0.004], [-0.022, 0.013, 0.004], [-0.03, 0.002, 0.003], [-0.03, -0.012]], 0.002, 1), 0.036, { bevel: 0.0016 });
      m.use(F.steelDark);
      for (const z of [-0.014, -0.004, 0.006, 0.016]) m.at([-0.0185, 0.001, z], null, () => m.box(0.003, 0.014, 0.004, 0));
      m.use(F.black);
      m.at([0, 0.002, 0.0366], null, () => m.box(0.02, 0.01, 0.0014, 0));
      m.glow('radarLed', () => { m.at([0, 0.002, 0.0374], null, () => m.box(0.0014, 0.0068, 0.0008, 0)); m.at([0.0055, 0.0004, 0.0374], null, () => m.box(0.0036, 0.0014, 0.0008, 0)); });
    });
    m.mirror(() => m.at([0.0105, 0.013, -0.024], null, () => { m.use(F.steelDark); m.box(0.0042, 0.028, 0.01, 0.0008); }));
    m.at([0, 0.0215, -0.036], [0.12, 0, 0], () => {
      // White inside, dark behind, with a hub, eight pressed ribs and a rolled rim: from the shooter's side it is a dish, not a ball.
      m.use(SLATE);
      m.lathe([[0.004, 0.0062, 0], [0.013, 0.0036], [0.0215, -0.0038], [0.0232, -0.0072, 0]], 22, { chamfer: 0, smooth: 40 });
      m.use(F.white);
      m.lathe([[0.0226, -0.0074, 0], [0.0125, 0.0024], [0, 0.0048, 0]], 22, { chamfer: 0, smooth: 40 });
      m.use(F.steel);
      m.at([0, 0, -0.0072], null, () => m.pipe(0.0242, 0.0224, 0.0024, 22));
      m.at([0, 0, 0.0072], null, () => m.cyl(0.0058, 0.006, 10, 0.0005));
      m.use(F.brass);
      for (let k = 0; k < 8; k++) m.at([0, 0, 0], [0, 0, (k / 8) * TAU], () => m.at([0.0138, 0, 0.0014], [0, 0.55, 0], () => m.box(0.0165, 0.0014, 0.003, 0)));
      m.use(F.steel);
      for (let k = 0; k < 3; k++) m.at([0, 0, 0], [0, 0, (k / 3) * TAU + 0.52], () => m.at([0.0105, 0, -0.0155], [0, 0.86, 0], () => m.box(0.0012, 0.0012, 0.025, 0)));
      m.use(F.brass);
      m.at([0, 0, -0.0238], null, () => m.lathe([[0, 0.004, 0], [0.0036, 0.004], [0.0044, 0.003], [0.0022, -0.004], [0, -0.004, 0]], 9, { chamfer: 0 }));
    });
  });
}

/** Loader's assistant (`modFeed`): a powered rail down the right flank, its ram, and the motor that does your work for you. */
export function buildFeed(m: Mesher): void {
  m.part('feedMount', [0, 0, 0], () => {
    m.part('modFeed', [HALF, AXIS, -0.335], () => {
      m.use(SLATE);
      m.side(poly([[0.066, -0.022], [0.066, 0.016, 0.004], [0.052, 0.026, 0.005], [-0.05, 0.026, 0.005], [-0.064, 0.014, 0.004], [-0.064, -0.022, 0.004]], 0.002, 1), 0.014, { bevel: 0.0014 });
      m.at([0.0125, 0.01, -0.006], null, () => {
        m.use(F.steelDark);
        m.lathe([[0.0066, 0.052, 0], [0.0078, 0.048], [0.0078, -0.02], [0.0062, -0.024, 0]], 12, { chamfer: 0.0005 });
        m.use(F.steel);
        m.at([0, 0, -0.045], null, () => m.cyl(0.0036, 0.046, 10, 0.0003));
        m.use(F.rubber);
        m.at([0, 0, -0.07], null, () => m.lathe([[0.0062, 0.004, 0], [0.0078, 0], [0.0074, -0.0045], [0.004, -0.006, 0]], 12, { chamfer: 0 }));
      });
      m.at([0.013, -0.011, 0.024], null, () => {
        m.use(F.yellow);
        m.cyl(0.0098, 0.05, 14, 0.0012);
        m.use(F.copperCoil);
        for (const z of [-0.012, 0, 0.012]) m.at([0, 0, z], null, () => m.pipe(0.0106, 0.0096, 0.005, 14));
        m.use(F.brass);
        m.at([0, 0, -0.03], null, () => { m.cyl(0.0074, 0.008, 12, 0.0005); knurl(m, 0.0078, 0.006, F.brass, 12, 0.0004); });
      });
      m.use(F.steel);
      m.at([0.0085, -0.0165, -0.034], null, () => m.box(0.0032, 0.0056, 0.046, 0.0004));
      for (let i = 0; i < 8; i++) m.at([0.0085, -0.0125, -0.053 + i * 0.0054], null, () => m.box(0.0032, 0.0032, 0.0026, 0));
      hexX(m, 0.0074, 0.02, 0.05, 1, 0.0019);
      hexX(m, 0.0074, 0.02, -0.046, 1, 0.0019);
    });
  });
}
