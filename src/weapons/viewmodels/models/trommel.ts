/**
 * The Trommel: a 7.62 mm rotary cannon carried at the hip, and what key 8 holds since the Buzzsaw's rework (its id is still
 * `buzzsaw`). Six barrels as thick as a wrist in a cluster twice the width of the old one, ending in a long steel shroud,
 * turning in a deep slab-sided housing with a drive motor in its flank. A steel can of 7.62 mm on
 * the left feeds it through a chute of fat links. Nothing on it is toothed and nothing on it is red.
 *
 * It shakes: `clip` hammers the whole gun about while rounds are leaving, on top of the recoil spring, and the can and
 * the chute rattle against it. Origin at the top of the rear grip.
 */
import { Euler, Matrix4, Vector3 } from 'three';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher, V3 } from '../kit/mesher';
import { circle, curve, poly, rect, slotRow, type V2 } from '../kit/shapes';
import { clampBand, hexBolt, hexX, hose, rivet } from '../kit/details';
import { hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { TWIN_SPACING } from '../../trommelSound';
import { OPTIC_GLOWS } from './optics';
import { knurl } from '../kit/details';
import { drawCount, pullTrigger } from './common';

/** Height of the cluster's axis over the grip. */
const AXIS = 0.08;
/** Barrel centres sit on this circle. */
const R_CLUSTER = 0.041;
const BARRELS = 6;
/** Outside radius of a barrel along its length, and of its bore: 20 mm across. */
const R_BARREL = 0.0152;
const R_BORE = 0.01;
/** Where the cluster starts, and how far the muzzles are ahead of that: a long gatling cannon (owner, 2026-11-15, was 0.46). */
const NOSE = -0.19;
const LENGTH = 0.74;
const SHROUD_OVERHANG = 0.035;
/** Half width of the housing. */
const HALF = 0.064;
/** Radians a second at full spin. Under a third of a barrel a frame at 60 Hz, so it reads as turning and not as a strobe. */
const SPIN_MAX = 24;
/** The twin's second gun: its axis this far to the right of the first's. The two gear rings (`trommelGear`) mesh halfway. */
const TWIN = TWIN_SPACING;

/** Holes for the six barrels, or for whatever sits between them when `offset` is half a step. */
function ring(radius: number, hole: number, offset = 0, seg = 14): V2[][] {
  const out: V2[][] = [];
  for (let i = 0; i < BARRELS; i++) {
    const a = ((i + offset) / BARRELS) * Math.PI * 2;
    out.push(circle(Math.cos(a) * radius, Math.sin(a) * radius, hole, seg));
  }
  return out;
}

/** The gun's body. `second`: the twin's other one (drawn reflected), without the lettering, the round count and the grips. */
function housing(m: Mesher, second = false): void {
  // One deep slab: half as wide again as the old gun's and taller, with a heavy chamfer along the top.
  m.use(F.parkerized);
  m.side(poly([[0.19, 0.0], [0.196, 0.118, 0.014], [0.172, 0.15, 0.014], [-0.03, 0.156, 0.02], [-0.158, 0.15, 0.012], [-0.172, 0.104], [-0.172, 0.024, 0.012], [-0.136, 0.0, 0.012]], 0.004), HALF * 2, { bevel: 0.0045 });
  // Bolted flank plates, slotted over the drive and cut open over the motor.
  const panel = poly([[0.172, 0.018], [0.177, 0.11, 0.01], [0.158, 0.134, 0.01], [-0.026, 0.14, 0.012], [-0.144, 0.134, 0.01], [-0.152, 0.104], [-0.152, 0.026, 0.008], [-0.124, 0.014, 0.008]], 0.003);
  m.use(F.anodized);
  m.mirror(() => m.at([HALF + 0.0022, 0, 0], null, () => m.side(panel, 0.0046, {
    bevel: 0.0014,
    holes: [...slotRow(-0.132, 0.05, -0.05, 0.05, 5, 0.052, 0.009, Math.PI / 2), rect(0.04, 0.03, 0.158, 0.114, 0.006)],
  })));
  m.use(F.black);
  m.mirror(() => m.at([HALF + 0.0004, 0.072, 0.099], null, () => m.box(0.0012, 0.07, 0.116, 0)));
  m.mirror(() => {
    for (const [y, z] of [[0.124, 0.166], [0.024, 0.166], [0.126, -0.136], [0.028, -0.136], [0.13, 0.016], [0.02, 0.016]] as const) hexX(m, HALF + 0.0046, y, z, 1, 0.0046);
  });

  // Drive motor in the flank window: a fat finned can with a bright end bell and its cable (hidden when overdrive motor is fitted).
  if (!second) m.part('stockMotor', [0, 0, 0], () => stockMotor(m));
  if (!second) m.at([-(HALF + 0.005), 0.126, 0.168], [0, -Math.PI / 2, 0], () => m.decal('trommel', 0.05, 0.01, 0xd8d0a0));
  if (!second) m.at([-(HALF + 0.005), 0.027, -0.05], [0, -Math.PI / 2, 0], () => m.decal('hazard', 0.13, 0.012, 0xc9a227));
  if (!second) m.at([-(HALF + 0.005), 0.126, -0.1], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.05, 0.0056, 0x8f949a));

  // Round count, tilted back to the eye.
  m.at([-0.02, 0.153, 0.118], [-Math.PI / 2 + 0.2, 0, 0], () => {
    m.use(F.polymer);
    m.prism(rect(-0.024, -0.04, 0.024, 0.04, 0.003), 0.004, { bevel: 0.001 });
    m.use(F.black);
    m.at([0, 0, 0.0017], null, () => m.prism(rect(-0.021, -0.037, 0.021, 0.037, 0.0012), 0.001, { bevel: 0 }));
    if (!second) m.at([0, 0, 0.0027], [0, 0, Math.PI / 2], () => m.screen('ammo', 0.07, 0.038));
  });
  // Top deck: a slab of heat sink over the drive, and the conduit that feeds it. The camera sees this face most.
  m.use(F.anodized);
  m.at([0, 0.158, -0.064], null, () => m.box(0.1, 0.006, 0.19, 0.0014, 0.004));
  m.use(F.steelDark);
  for (let i = 0; i < 8; i++) m.at([0, 0.169, -0.142 + i * 0.0222], null, () => m.box(0.09, 0.016, 0.0094, 0.0016, 0.002));
  m.use(F.copper);
  for (const x of [-0.055, -0.046]) m.tube([[x, 0.153, 0.07], [x, 0.16, 0.046], [x, 0.163, -0.02], [x, 0.163, -0.12], [x, 0.154, -0.156]], 0.0028, { seg: 6, samples: 18 });
  m.use(F.polymerGrey);
  m.at([0.036, 0.154, 0.146], null, () => m.box(0.028, 0.008, 0.056, 0.0016, 0.003));
  m.use(F.yellow);
  m.at([0.036, 0.1595, 0.164], null, () => m.box(0.015, 0.004, 0.011, 0.001));
  m.glow('status', () => m.at([0.036, 0.159, 0.134], [Math.PI / 2, 0, 0], () => m.cyl(0.0026, 0.002, 8, 0)));

  if (!second) m.part('handle', [0, 0, 0], () => {
    // Carry handle over the top: thick bar on two welded feet. The outline's second hump.
    m.use(F.steelDark);
    m.tube([[0.03, 0.156, -0.13], [0.03, 0.2, -0.108], [0.03, 0.214, -0.04], [0.03, 0.206, 0.02], [0.03, 0.156, 0.044]], 0.0072, { seg: 10, samples: 26, tension: 0.4 });
    for (const z of [-0.13, 0.044]) m.at([0.03, 0.159, z], null, () => m.box(0.026, 0.006, 0.03, 0.0014, 0.003));
    m.use(F.rubber);
    m.tube([[0.03, 0.211, -0.082], [0.03, 0.213, -0.008]], 0.0112, { seg: 12, samples: 4 });
  });

  if (!second) m.part('grip', [0, 0, 0], () => {
    // Rear grip block and trigger group.
    m.use(F.parkerized);
    m.side(poly([[0.118, 0.004], [0.114, -0.014, 0.006], [0.094, -0.02, 0.006], [-0.056, -0.02, 0.006], [-0.062, 0.004]], 0.003), 0.058, { bevel: 0.0022 });
    m.use(F.polymerStipple);
    const front = curve([[0.02, -0.018], [0.021, -0.04], [0.028, -0.062], [0.036, -0.084], [0.044, -0.116]], 4);
    const back = curve([[0.1, -0.116], [0.096, -0.082], [0.088, -0.048], [0.082, -0.018]], 4);
    m.side([...front, [0.046, -0.122], [0.098, -0.122], ...back], 0.034, { bevel: 0.0036, smooth: 50 });
    m.use(F.anodized);
    m.at([0, -0.1245, 0.073], null, () => m.box(0.036, 0.006, 0.058, 0.0014, 0.003));
    m.use(F.steelDark);
    m.side(poly([[-0.04, -0.018], [-0.044, -0.036, 0.006], [-0.026, -0.052, 0.008], [0.03, -0.052, 0.008], [0.05, -0.024, 0.004], [0.05, -0.018]], 0.002), 0.014, {
      bevel: 0.0013,
      holes: [poly([[-0.035, -0.02], [-0.037, -0.034, 0.005], [-0.023, -0.0465, 0.005], [0.022, -0.0465, 0.005], [0.041, -0.0235, 0.003], [0.042, -0.02]], 0.002)],
    });
  });

  if (!second) m.part('foregrip', [0, 0, 0], () => {
    // Forward grip under the nose, on a block bolted to the housing.
    m.use(F.parkerized);
    m.at([0, -0.007, -0.126], null, () => m.box(0.052, 0.016, 0.07, 0.002, 0.004));
    m.use(F.polymerStipple);
    m.at([0, -0.016, -0.126], null, () => {
      const f = curve([[-0.021, 0], [-0.0245, -0.03], [-0.0255, -0.06], [-0.021, -0.1]], 4);
      const b = curve([[0.025, -0.1], [0.027, -0.06], [0.025, -0.03], [0.021, 0]], 4);
      m.side([...f, ...b], 0.034, { bevel: 0.0036, smooth: 50 });
    });
    m.use(F.anodized);
    m.at([0, -0.119, -0.126], null, () => m.box(0.037, 0.006, 0.052, 0.0014, 0.003));
  });

  // Nose bearing the cluster turns in: a steel collar as wide as the housing with a brass race.
  m.at([0, AXIS, -0.172], null, () => {
    m.use(F.steelDark);
    m.lathe([[0.068, 0.024, 0], [0.074, 0.019], [0.074, -0.014], [0.069, -0.021], [0.063, -0.024, 0]], 40);
    m.use(F.brass);
    m.lathe([[0.058, -0.021, 0], [0.063, -0.024], [0.063, -0.03], [0.058, -0.03, 0]], 34);
    m.use(F.steelDark);
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      m.at([Math.cos(a) * 0.0705, Math.sin(a) * 0.0705, -0.0205], [Math.PI, 0, 0], () => hexBolt(m, 0.0034));
    }
  });
}

function stockMotor(m: Mesher): void {
  m.at([-(HALF - 0.012), 0.072, 0.099], null, () => {
    m.use(F.steelDark);
    m.lathe([[0.0, 0.056, 0], [0.03, 0.056], [0.033, 0.051], [0.033, -0.051], [0.03, -0.056], [0, -0.056, 0]], 24);
    m.use(F.anodizedGrey);
    for (let i = 0; i < 11; i++) m.at([0, 0, -0.043 + i * 0.0086], null, () => m.lathe([[0.0325, 0.0021, 0], [0.0372, 0.0021], [0.0372, -0.0021], [0.0325, -0.0021, 0]], 24, { chamfer: 0.0006 }));
    m.use(F.steel);
    m.at([0, 0, 0.058], null, () => m.cyl(0.014, 0.008, 16));
  });
}

/** The six-barrel cluster on the axis `x` metres right of the gun's own: the gun's, and the twin's second. */
function barrels(m: Mesher, name = 'barrels', x = 0): void {
  m.part(name, [x, AXIS, NOSE], () => {
    const zf = -LENGTH;
    for (let i = 0; i < BARRELS; i++) {
      const a = (i / BARRELS) * Math.PI * 2;
      m.at([Math.cos(a) * R_CLUSTER, Math.sin(a) * R_CLUSTER, 0], null, () => {
        // A breech sleeve, the long run, and a collar at the muzzle heavier than the tube behind it.
        m.use(F.barrel);
        m.lathe([[0.0178, 0.0, 0], [0.0178, -0.036], [R_BARREL, -0.042], [R_BARREL, zf + 0.058], [0.0176, zf + 0.053], [0.0176, zf + 0.002], [0.0166, zf], [R_BORE, zf - 0.001, 0]], 16);
        m.use(F.black);
        m.lathe([[R_BORE, zf - 0.001, 0], [R_BORE - 0.0006, zf + 0.016, 0], [0, zf + 0.0165, 0]], 12);
      });
    }
    // Support plates along the cluster: thick spun steel, lightened between the spindle and the tubes.
    const plate = (z: number, r: number, depth: number) => m.at([0, 0, z], null, () => {
      m.front(circle(0, 0, r, 36), depth, { bevel: 0.0022, holes: ring(0.0215, 0.0042, 0.5, 10), smooth: 30 });
    });
    m.use(F.steelDark);
    plate(-0.014, 0.063, 0.026);
    plate(-0.22, 0.0605, 0.02);
    plate(-0.46, 0.0605, 0.02);
    // Central spindle, as thick as one of the old gun's barrels.
    m.use(F.steel);
    m.lathe([[0.012, 0.0, 0], [0.012, zf + 0.044, 0]], 14);
    // A smooth open shroud around the stock cluster, with the ring recessed behind the lip.
    const shroudLength = 0.15;
    m.use(F.steelDark);
    m.at([0, 0, zf - SHROUD_OVERHANG + shroudLength / 2], null, () => m.pipe(0.069, 0.064, shroudLength, 48));
    m.at([0, 0, zf + 0.03], null, () => m.front(circle(0, 0, 0.0655, 40), 0.03, { bevel: 0.0026, holes: ring(R_CLUSTER, 0.0178, 0, 16), smooth: 30 }));
    m.use(F.steel);
    m.at([0, 0, zf + 0.0152], [Math.PI, 0, 0], () => hexBolt(m, 0.0085, F.steel));
    m.use(F.steelDark);
    for (let i = 0; i < BARRELS; i++) {
      const a = ((i + 0.5) / BARRELS) * Math.PI * 2;
      m.at([Math.cos(a) * 0.056, Math.sin(a) * 0.056, zf + 0.0152], [Math.PI, 0, 0], () => rivet(m, 0.003));
    }
  });
}

/**
 * The 12 mm rechamber (mod `trommel12`): three heavy barrels after the three-barrel .50-calibre miniguns, the GAU-19 above all
 * (owner, 2026-11-16): a round rotor, a barrel clamp part way down, and the GAU-19's flash hider, a short hollow rounded
 * triangle round the muzzles. Two barrels above and one below at rest, a flat on top, as the real gun sits.
 */
const B3 = 3;
const B3_C = 0.0325;
/** A third again the first cut's 0.0195: a .50's barrel is heavy. */
const B3_R = 0.026;
const B3_BORE = 0.0068;
/** Corner radius of the clamp's rounded triangle: a barrel's radius and a wall round it. */
const B3_WALL = B3_R + 0.006;
const b3Angle = (i: number): number => -Math.PI / 2 + (i / B3) * Math.PI * 2;

/**
 * The rounded triangle round the three barrels. At `round` 1 each corner's arc is centred on a barrel, so the wall is even all
 * round; over 1 the corners are rounder still.
 */
function trefoil(wall: number, round = 1.05): V2[] {
  const d = B3_C + 2 * wall;
  return poly([0, 1, 2].map(i => [Math.cos(b3Angle(i)) * d, Math.sin(b3Angle(i)) * d] as [number, number]), wall * round, 6);
}

function b3Holes(r: number): V2[][] {
  return [0, 1, 2].map(i => circle(Math.cos(b3Angle(i)) * B3_C, Math.sin(b3Angle(i)) * B3_C, r, 20));
}

function rechamber(m: Mesher): void {
  // A data plate on the left flank, so the change shows from the hip.
  m.part('rechamber', [0, 0, 0], () => {
    m.use(F.anodizedGrey);
    m.at([-(HALF + 0.0052), 0.126, -0.03], null, () => m.box(0.0014, 0.012, 0.058, 0.0005, 0.002));
    m.at([-(HALF + 0.0062), 0.126, -0.03], [0, -Math.PI / 2, 0], () => m.decal('cal127', 0.05, 0.0078, 0xd8d0a0));
    barrels3(m, 'barrels3');
  });
}

/** The rechamber's three-barrel cluster, on the axis `x` metres right of the gun's own. */
function barrels3(m: Mesher, name: string, x = 0): void {
  m.part(name, [x, AXIS, NOSE], () => {
    const zf = -LENGTH;
    for (let i = 0; i < B3; i++) {
      const a = b3Angle(i);
      m.at([Math.cos(a) * B3_C, Math.sin(a) * B3_C, 0], null, () => {
        // A fat breech, a heavy straight run, and a crowned muzzle inside the flash hider.
        m.use(F.barrel);
        m.lathe([[0.0275, 0.0, 0], [0.0275, -0.05], [B3_R, -0.058], [B3_R, zf + 0.008], [B3_R - 0.0025, zf + 0.002], [0.0145, zf], [B3_BORE, zf + 0.003, 0]], 20);
        m.use(F.black);
        m.lathe([[B3_BORE, zf + 0.003, 0], [B3_BORE, zf + 0.05, 0], [0, zf + 0.051, 0]], 12);
        // A brass witness ring where the old cluster had none: the heavier round's mark.
        m.use(F.brass);
        m.at([0, 0, -0.07], null, () => m.lathe([[B3_R + 0.0012, 0.004, 0], [B3_R + 0.0012, -0.004, 0]], 20, { chamfer: 0.0006 }));
      });
    }
    m.use(F.steel);
    m.lathe([[0.005, 0.0, 0], [0.005, zf + 0.05, 0]], 12);
    // The rotor at the breech, round, in the old cluster's bearing.
    m.use(F.steelDark);
    m.at([0, 0, -0.016], null, () => m.front(circle(0, 0, 0.07, 44), 0.03, { bevel: 0.0024, holes: b3Holes(0.0283), smooth: 30 }));
    for (let i = 0; i < B3; i++) {
      const a = b3Angle(i) + Math.PI / 3;
      m.at([Math.cos(a) * 0.046, Math.sin(a) * 0.046, -0.032], [Math.PI, 0, 0], () => hexBolt(m, 0.0042));
    }
    // The barrel clamp: a rounded triangle, bolted through each flat.
    m.at([0, 0, -0.4], null, () => {
      m.use(F.parkerized);
      m.front(trefoil(B3_WALL), 0.024, { bevel: 0.0022, holes: b3Holes(B3_R + 0.0004), smooth: 30 });
      for (let i = 0; i < B3; i++) {
        const a = b3Angle(i) + Math.PI / 3;
        m.at([Math.cos(a) * 0.031, Math.sin(a) * 0.031, -0.0125], [Math.PI, 0, 0], () => rivet(m, 0.003, F.steel));
      }
    });
    // The flash hider, the GAU-19's: a short hollow sleeve, a rounded triangle with big corner radii a few millimetres
    // clear of the barrels, the muzzles 3.5 cm back inside it on a bulkhead, three thin fins between them, and a thin
    // amber line across each flat near its back.
    const W = B3_R + 0.0075;
    const IN = W - 0.0038;
    const round = 1.25;
    // The bore of the sleeve: its corners the outside's less the wall, so the wall is even round them.
    const roundIn = (W * round - (W - IN)) / IN;
    const back = zf + 0.07;
    const mouth = zf - 0.035;
    const flat = B3_C / 2 + W;
    m.use(F.barrelBlack);
    m.at([0, 0, (back + mouth) / 2], null, () => m.front(trefoil(W, round), back - mouth, { bevel: 0.0022, holes: [trefoil(IN, roundIn)], smooth: 30 }));
    // A bright lip round the mouth, so the sleeve shows as hollow and not as a cap, and a lighter bulkhead and fins inside.
    m.use(F.steel);
    m.at([0, 0, mouth + 0.003], null, () => m.front(trefoil(W + 0.0006, round), 0.006, { bevel: 0.0012, holes: [trefoil(IN - 0.0006, roundIn)], smooth: 30 }));
    m.at([0, 0, back - 0.008], null, () => m.front(trefoil(IN + 0.0004, roundIn), 0.014, { bevel: 0.0012, holes: b3Holes(B3_R + 0.0004), smooth: 30 }));
    for (let i = 0; i < B3; i++) {
      const a = b3Angle(i) + Math.PI / 3;
      const c = Math.cos(a);
      const n = Math.sin(a);
      const reach = B3_C / 2 + IN;
      m.at([c * reach / 2, n * reach / 2, (zf + mouth) / 2 - 0.004], [0, 0, a], () => m.box(reach, 0.0022, zf - mouth - 0.008, 0.0006, 0.001));
      m.glow('status', () => m.at([c * (flat + 0.0003), n * (flat + 0.0003), back - 0.012], [0, 0, a], () => m.box(0.0008, 0.03, 0.0018, 0)));
    }
    m.lathe([[0.0062, zf + 0.01, 0], [0.0062, mouth + 0.006], [0.004, mouth + 0.004, 0]], 14);
  });
}

/** Links in the short chute, and in the pack's belt. */
const CHUTE_LINKS = 13;
const PACK_LINKS = 24;
/** Whether link `i` of a belt carries the burning round: one in five (mods.ts `TROMMEL_TRACER_EVERY`). */
const burns = (i: number): boolean => i % 5 === 2;

/** The can's shell, centred on itself. `side` is the way its outer face looks: -1 left (the gun's), 1 right (the twin's). */
function canBody(m: Mesher, side: -1 | 1): void {
  m.use(F.olive);
  m.box(0.104, 0.158, 0.224, 0.0034, 0.007);
  m.use(F.oliveDark);
  for (const z of [-0.088, -0.035, 0.035, 0.088]) m.at([side * 0.053, 0, z], null, () => m.box(0.004, 0.146, 0.014, 0.001));
  m.at([0, 0.08, 0], null, () => m.box(0.104, 0.007, 0.224, 0.0018, 0.003));
  m.at([side * 0.0535, 0.03, 0.0], [0, side * Math.PI / 2, 0], () => m.decal('cal20', 0.116, 0.018, 0xd8d0a0));
  m.at([side * 0.0535, -0.03, 0.0], [0, side * Math.PI / 2, 0], () => m.decal('he', 0.03, 0.012, 0xc9a227));
  m.use(F.steelDark);
  m.at([0.0, 0.092, 0.0], null, () => m.box(0.064, 0.018, 0.064, 0.002, 0.003));
  m.at([side * 0.0555, -0.04, 0], null, () => m.box(0.0036, 0.014, 0.054, 0.001));
}

/** The tracer belt's mark on a can: two red bands right round it, between the ribs' feet and the lid. */
function canBands(m: Mesher): void {
  m.use(F.red);
  for (const y of [0.058, -0.062]) m.at([0, y, 0], null, () => m.box(0.1072, 0.011, 0.2262, 0.0012, 0.002));
}

/** AP's mark on a can: one wide black band under the lid between two white lines. */
function canApBand(m: Mesher): void {
  m.use(F.black);
  m.at([0, 0.0415, 0], null, () => m.box(0.1068, 0.017, 0.2258, 0.0012, 0.002));
  m.use(F.white);
  for (const y of [0.0525, 0.0305]) m.at([0, y, 0], null, () => m.box(0.107, 0.0035, 0.226, 0.0008, 0.001));
}

/** Runs `fn` in the frame of each link of the short chute, `flip` for the twin's, which comes in from the right. */
function chuteLinks(m: Mesher, flip: boolean, fn: (i: number) => void): void {
  const f = flip ? -1 : 1;
  const path: V3[] = [];
  for (let i = 0; i <= CHUTE_LINKS; i++) {
    const t = i / CHUTE_LINKS;
    path.push([f * (-0.05 + t * 0.086), Math.sin(t * Math.PI) * 0.066 - 0.002 + t * 0.02, Math.sin(t * Math.PI) * 0.014]);
  }
  for (let i = 0; i < CHUTE_LINKS; i++) {
    const p = path[i]!;
    const q = path[i + 1]!;
    const dx = (q[0] - p[0]) * f;
    const dy = q[1] - p[1];
    m.at([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], [0, 0, f * Math.atan2(dy, dx)], () => fn(i));
  }
}

function chuteBody(m: Mesher, flip: boolean): void {
  chuteLinks(m, flip, i => {
    m.use(i % 2 === 0 ? F.steelDark : F.anodized);
    m.box(0.0078, 0.0146, 0.074, 0.0014, 0.002);
  });
}

/** The rounds' noses out of the front of the chute, and their case heads out of the back: every fifth one painted red. */
function chuteRounds(m: Mesher, flip: boolean): void {
  chuteLinks(m, flip, i => {
    // A red nose is a hair bigger than AP's black one (`chuteAp`), so with both mods on, the fifth is still red.
    const r = burns(i) ? 0.0052 : 0.0044;
    m.use(burns(i) ? F.red : F.copper);
    m.at([0, 0.001, -0.037], null, () => m.lathe([[r, 0.002, 0], [r, -0.004], [r - 0.0014, -0.012], [0.0008, burns(i) ? -0.0205 : -0.0185, 0]], 10));
    m.use(burns(i) ? F.red : F.brass);
    m.at([0, 0.001, 0.0385], null, () => m.cyl(0.0052, 0.005, 10));
  });
}

/** AP in the chute: black tips over a white ring, brass heads behind. */
function chuteAp(m: Mesher, flip: boolean): void {
  chuteLinks(m, flip, () => {
    m.use(F.white);
    m.at([0, 0.001, -0.037], null, () => m.lathe([[0.0048, 0.002, 0], [0.0048, -0.0045], [0.0046, -0.005, 0]], 10));
    m.use(F.black);
    m.at([0, 0.001, -0.037], null, () => m.lathe([[0.0047, -0.005, 0], [0.0036, -0.0125], [0.0008, -0.0195, 0]], 10));
    m.use(F.brass);
    m.at([0, 0.001, 0.0382], null, () => m.cyl(0.005, 0.005, 10));
  });
}

function ammoCan(m: Mesher): void {
  m.part('can', [-(HALF + 0.066), -0.012, -0.01], () => {
    canBody(m, -1);
    m.part('tracerBand', [0, 0, 0], () => canBands(m));
    m.part('apBand', [0, 0, 0], () => canApBand(m));
  });
  // The chute is one part so a whole run of it can be shaken by the feed. Links as wide as a 20 mm round is long.
  m.part('chute', [-(HALF + 0.016), 0.096, -0.01], () => {
    chuteBody(m, false);
    m.part('tracerLinks', [0, 0, 0], () => chuteRounds(m, false));
    m.part('apLinks', [0, 0, 0], () => chuteAp(m, false));
  });
}

/** Sightline geometry for the anti-aircraft spiderweb sight (`trommelSight`). */
const SIGHT_Y = 0.268;
const FRONT_SIGHT_Z = -0.24;
const REAR_SIGHT_Z = 0.165;
/** Combined reserve cap when `trommelPack` is fitted (base 360 + mag 120). */
const PACK_MAX = 480;

/** Cubic Bezier evaluation for smooth articulated belt-chute routing. */
function bezier3(p0: V3, p1: V3, p2: V3, p3: V3, t: number): V3 {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return [
    b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
    b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
    b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2],
  ];
}

/**
 * Overdrive motor (`trommelMotor`): replaces the stock flank drive can with a heavy overwound dual-flank finned motor,
 * braided copper power busbars, rear turbine exhaust manifold, and thin inset warm-amber thermal lines.
 */
function overdriveMotor(m: Mesher): void {
  m.part('overdriveMotor', [0, 0, 0], () => overdriveBody(m));
}

function overdriveBody(m: Mesher): void {
  // Oversized left-flank finned drive barrel (prominent in first-person).
  m.at([-(HALF - 0.002), 0.076, 0.108], null, () => {
    m.use(F.steelDark);
    m.lathe([
      [0, 0.078, 0], [0.032, 0.078], [0.038, 0.07], [0.038, -0.062], [0.033, -0.068], [0, -0.068, 0],
    ], 28);
    // Exposed copper stator winding core visible between the machined cooling fins.
    m.use(F.copper);
    m.lathe([[0.0392, 0.056, 0], [0.0392, -0.052, 0]], 24);
    // 13 deep radial cooling fins.
    m.use(F.anodizedGrey);
    for (let i = 0; i < 13; i++) {
      m.at([0, 0, -0.052 + i * 0.0088], null, () =>
        m.lathe([[0.0385, 0.0022, 0], [0.0445, 0.0022], [0.0445, -0.0022], [0.0385, -0.0022, 0]], 28, { chamfer: 0.0006 }),
      );
    }
    // Armored top/bottom clamp ribs bolted along the barrel.
    m.use(F.parkerized);
    for (const a of [Math.PI * 0.72, Math.PI, Math.PI * 1.28]) {
      const cx = Math.cos(a) * 0.0435;
      const cy = Math.sin(a) * 0.0435;
      m.at([cx, cy, 0.004], [0, 0, a], () => m.box(0.006, 0.011, 0.122, 0.0014, 0.002));
    }
    // Bright machined rear bearing cap and bolted vent cone.
    m.use(F.steel);
    m.at([0, 0, 0.082], null, () => m.lathe([[0.028, 0.012, 0], [0.034, 0.006], [0.034, -0.008], [0.02, -0.008, 0]], 20));
    m.use(F.brass);
    m.at([0, 0, 0.095], null, () => m.cyl(0.011, 0.008, 16));
    // Thin inset amber thermal strip along the outer flank rib.
    m.glow('status', () => m.at([-0.0468, 0, 0.004], null, () => m.box(0.001, 0.0024, 0.084, 0)));
  });

  // Twin heavy copper power busbars routing over the upper-left bevel into the rear manifold.
  m.use(F.copper);
  for (const [dy, dz] of [[0.014, -0.01], [0.004, 0.018]] as const) {
    m.tube([
      [-(HALF + 0.022), 0.106 + dy, 0.068 + dz],
      [-(HALF + 0.036), 0.128 + dy, 0.112 + dz],
      [-(HALF + 0.024), 0.126 + dy, 0.174 + dz],
      [-(HALF - 0.008), 0.108 + dy, 0.214],
    ], 0.0042, { seg: 8, samples: 18 });
  }
  // Brass terminal collars on the busbar taps.
  m.use(F.brass);
  for (const z of [0.058, 0.086]) m.at([-(HALF + 0.022), 0.114, z], [0, Math.PI / 2, 0], () => m.cyl(0.0075, 0.009, 12));

  // Right-flank auxiliary overdrive stator / capacitor barrel (visible from the shop turntable side).
  m.at([HALF - 0.002, 0.076, 0.112], null, () => {
    m.use(F.steelDark);
    m.lathe([[0, 0.066, 0], [0.028, 0.066], [0.033, 0.06], [0.033, -0.052], [0.028, -0.058], [0, -0.058, 0]], 24);
    m.use(F.copper);
    m.lathe([[0.0342, 0.044, 0], [0.0342, -0.042, 0]], 20);
    m.use(F.anodizedGrey);
    for (let i = 0; i < 10; i++) {
      m.at([0, 0, -0.04 + i * 0.009], null, () =>
        m.lathe([[0.0336, 0.002, 0], [0.0392, 0.002], [0.0392, -0.002], [0.0336, -0.002, 0]], 24, { chamfer: 0.0005 }),
      );
    }
    m.use(F.parkerized);
    m.at([0.039, 0, 0.004], null, () => m.box(0.006, 0.011, 0.104, 0.0014, 0.002));
    m.glow('status', () => m.at([0.0424, 0, 0.004], null, () => m.box(0.001, 0.0024, 0.072, 0)));
    m.use(F.steel);
    m.at([0, 0, 0.07], null, () => m.cyl(0.022, 0.01, 18));
  });

  // Rear overdrive power bridge & chamfered exhaust cowl spanning the back of the receiver (below the sight deck).
  m.at([0, 0.078, 0.214], null, () => {
    m.use(F.parkerized);
    m.front(rect(-0.066, -0.044, 0.066, 0.046, 0.012), 0.036, { bevel: 0.0032 });
    m.use(F.steelDark);
    for (let i = 0; i < 5; i++) {
      m.at([-0.042 + i * 0.021, 0, 0.019], null, () => m.box(0.009, 0.068, 0.014, 0.0014, 0.002));
    }
    m.use(F.brass);
    for (const x of [-0.052, 0.052]) {
      for (const y of [-0.03, 0.03]) m.at([x, y, 0.019], null, () => hexBolt(m, 0.004, F.brass));
    }
    m.glow('status', () => m.at([0, 0.039, 0.0195], null, () => m.box(0.074, 0.0022, 0.001, 0)));
  });
}

/**
 * Ammo backpack (`trommelPack`): hides the side ammo can & short chute, bolting a left-port feed manifold with an
 * articulated flexible steel-and-brass ammo belt sweeping back toward the player's back (`packFeed`), plus a studio-only
 * rotary backpack drum pack (`packDrum`, visible in the shop studio and inspect view, hidden in first-person).
 */
/** `piece`: the belt (`feed`), the red over every fifth round on it (`tracers`), AP's black tips (`ap`), or the pack itself (`drum`). */
function packPiece(m: Mesher, piece: 'feed' | 'tracers' | 'ap' | 'drum'): void {
  const p0: V3 = [-0.088, 0.084, -0.024];
  const p1: V3 = [-0.148, 0.034, 0.012];
  const p2: V3 = [-0.146, -0.044, 0.155];
  const p3: V3 = [-0.106, -0.046, 0.308];

  const _z = new Vector3();
  const _y = new Vector3();
  const _x = new Vector3();
  const _mat = new Matrix4();
  const _eu = new Euler(0, 0, 0, 'XYZ');

  /** Orthonormal ribbon frame at curve parameter t: Z = travel tangent, Y = flat face normal, X = cartridge axis (-X = bullet tip). */
  const ribbonFrame = (t: number): { pt: V3; x: Vector3; y: Vector3; z: Vector3; rot: V3 } => {
    const a = bezier3(p0, p1, p2, p3, Math.max(0, t - 0.02));
    const b = bezier3(p0, p1, p2, p3, Math.min(1, t + 0.02));
    const pt = bezier3(p0, p1, p2, p3, t);
    _z.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    // Twist smoothly from upper-left flat entry at the receiver (t=0, bullets pointing forward -Z) to left-facing side run at the drum (t=1).
    const s = t * t * (3 - 2 * t);
    _y.set(-0.35 * (1 - s) - s, 0.94 * (1 - s), 0).normalize();
    _y.addScaledVector(_z, -_y.dot(_z)).normalize();
    _x.crossVectors(_y, _z).normalize();
    _mat.makeBasis(_x, _y, _z);
    _eu.setFromRotationMatrix(_mat, 'XYZ');
    return { pt, x: _x.clone(), y: _y.clone(), z: _z.clone(), rot: [_eu.x, _eu.y, _eu.z] };
  };

  if (piece === 'feed') {
    // Heavy bolted feed adapter manifold on the left receiver port (ahead of the motor window).
    m.at([-(HALF + 0.012), 0.088, -0.024], null, () => {
      m.use(F.parkerized);
      m.box(0.026, 0.052, 0.088, 0.0024, 0.005);
      m.use(F.steelDark);
      m.at([-0.012, 0, 0], null, () => m.box(0.012, 0.036, 0.074, 0.0016, 0.003));
      m.use(F.brass);
      for (const y of [-0.02, 0.02]) m.at([-0.015, y, 0], null, () => m.cyl(0.0052, 0.078, 12));
      for (const [y, z] of [[0.02, -0.036], [0.02, 0.036], [-0.02, -0.036], [-0.02, 0.036]] as const) {
        hexX(m, -0.014, y, z, -1, 0.0034);
      }
    });

    // Twin continuous braided guide rails running along the front (-X) and rear (+X) edges of the ribbon, enclosing the cartridges.
    const frontRail: V3[] = [];
    const rearRail: V3[] = [];
    const samples = 18;
    for (let i = 0; i <= samples; i++) {
      const f = ribbonFrame(i / samples);
      frontRail.push([f.pt[0] - f.x.x * 0.031, f.pt[1] - f.x.y * 0.031, f.pt[2] - f.x.z * 0.031]);
      rearRail.push([f.pt[0] + f.x.x * 0.031, f.pt[1] + f.x.y * 0.031, f.pt[2] + f.x.z * 0.031]);
    }
    m.use(F.steelDark);
    m.tube(frontRail, 0.0046, { seg: 8, samples: 26 });
    m.tube(rearRail, 0.0046, { seg: 8, samples: 26 });

    // 24 articulated windowed steel chute links cradling gleaming brass 7.62 mm cartridges tucked cleanly inside the rails.
    const links = PACK_LINKS;
    for (let i = 0; i < links; i++) {
      const f = ribbonFrame((i + 0.5) / links);
      m.at(f.pt, f.rot, () => {
        // Underside armored spine plate + front/rear guard blocks forming an open-windowed chute link.
        m.use(i % 2 === 0 ? F.steelDark : F.anodized);
        m.at([0, -0.0068, 0], null, () => m.box(0.064, 0.0042, 0.012, 0.0008, 0.001));
        m.use(F.parkerized);
        m.at([-0.030, 0, 0], null, () => m.box(0.006, 0.016, 0.0125, 0.0008, 0.001));
        m.at([0.030, 0, 0], null, () => m.box(0.006, 0.016, 0.0125, 0.0008, 0.001));
        // Slender steel retaining clip over the cartridge waist so the brass casing and copper tip show through cleanly.
        m.use(F.steelDark);
        m.at([0.005, 0.0058, 0], null, () => m.box(0.011, 0.0024, 0.011, 0.0005));
        // Belted brass 7.62 mm cartridge nestled inside the rails, copper bullet nose at -X (pointing forward into the gun).
        m.use(F.brass);
        m.at([0.005, 0.0005, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0045, 0.038, 8));
        m.use(F.copper);
        m.at([-0.020, 0.0005, 0], [0, Math.PI / 2, 0], () => m.lathe([[0.0044, 0.006, 0], [0.0032, -0.002], [0.0007, -0.008, 0]], 8));
      });
    }
  }

  if (piece === 'ap') {
    m.use(F.black);
    for (let i = 0; i < PACK_LINKS; i++) {
      const f = ribbonFrame((i + 0.5) / PACK_LINKS);
      m.at(f.pt, f.rot, () => m.at([-0.0195, 0.0006, 0], [0, Math.PI / 2, 0], () => m.lathe([[0.005, 0.007, 0], [0.0039, -0.002], [0.001, -0.009, 0]], 10)));
    }
  }

  if (piece === 'tracers') {
    m.use(F.red);
    for (let i = 0; i < PACK_LINKS; i++) {
      if (!burns(i)) continue;
      const f = ribbonFrame((i + 0.5) / PACK_LINKS);
      m.at(f.pt, f.rot, () => {
        m.at([-0.0195, 0.0006, 0], [0, Math.PI / 2, 0], () => m.lathe([[0.0056, 0.0075, 0], [0.0045, -0.002], [0.0012, -0.0095, 0]], 10));
        m.at([0.007, 0.0006, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0053, 0.026, 10));
      });
    }
  }

  // Studio-only rotary backpack drum connected seamlessly to the tail of `packFeed` (shown in shop studio, hidden in FP).
  if (piece === 'drum') {
    const drumC: V3 = [-0.078, 0.022, 0.435];
    // Armored elbow collar mating `packFeed`'s tail `p3` into the lower-left feed throat of the drum.
    m.use(F.steelDark);
    m.tube([p3, [-0.112, -0.044, 0.348], [-0.11, -0.022, 0.394], [-0.098, -0.004, 0.425]], 0.024, { seg: 12, samples: 16 });
    m.use(F.brass);
    m.at([p3[0], p3[1], p3[2] + 0.008], [0.1, -0.15, 0], () => m.cyl(0.028, 0.018, 16));

    m.at(drumC, null, () => {
      // Main chamfered cylindrical rotary ammo drum (olive drab military finish).
      m.use(F.olive);
      m.lathe([
        [0, 0.058, 0], [0.108, 0.058], [0.118, 0.048], [0.118, -0.048], [0.108, -0.058], [0, -0.058, 0],
      ], 36);
      // Darker perimeter bumper band and twin reinforcing rings.
      m.use(F.oliveDark);
      for (const z of [-0.034, 0.034]) {
        m.at([0, 0, z], null, () => m.lathe([[0.117, 0.006, 0], [0.122, 0.006], [0.122, -0.006], [0.117, -0.006, 0]], 36, { chamfer: 0.0012 }));
      }
      // Stamped radial structural ribs on both faces + central hub cap with hex bolts.
      for (const side of [-1, 1] as const) {
        m.use(F.oliveDark);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          m.at([Math.cos(a) * 0.068, Math.sin(a) * 0.068, side * 0.059], [0, 0, a], () => m.box(0.072, 0.013, 0.008, 0.0016, 0.002));
        }
        m.use(F.steelDark);
        m.at([0, 0, side * 0.061], null, () => m.cyl(0.036, 0.012, 24));
        m.use(F.steel);
        m.at([0, 0, side * 0.069], null, () => m.cyl(0.014, 0.008, 16));
        for (let i = 0; i < 6; i++) {
          const a = ((i + 0.5) / 6) * Math.PI * 2;
          m.at([Math.cos(a) * 0.028, Math.sin(a) * 0.028, side * 0.068], [side < 0 ? Math.PI : 0, 0, 0], () => hexBolt(m, 0.0036));
        }
      }
      // Subtle military stencil markings on the front/rear drum plates (no logos).
      m.at([0.0, 0.064, -0.06], [0, Math.PI, 0], () => m.decal('cal20', 0.09, 0.014, 0xd8d0a0));
      m.at([0.0, -0.064, -0.06], [0, Math.PI, 0], () => m.decal('hazard', 0.085, 0.011, 0xc9a227));

      // Armored tubular backpack harness cradle & back frame pads.
      m.use(F.parkerized);
      m.tube([
        [-0.085, -0.115, 0.068], [-0.085, 0.115, 0.068], [-0.055, 0.145, 0.042],
        [0.055, 0.145, 0.042], [0.085, 0.115, 0.068], [0.085, -0.115, 0.068],
      ], 0.0095, { seg: 10, samples: 28, tension: 0.25 });
      m.tube([[-0.085, -0.115, 0.068], [0.085, -0.115, 0.068]], 0.0095, { seg: 10, samples: 6 });
      // Twin contoured rubber back pads and shoulder strap anchors.
      m.use(F.rubber);
      for (const x of [-0.056, 0.056]) {
        m.at([x, 0, 0.075], null, () => m.box(0.036, 0.175, 0.016, 0.004, 0.006));
      }
      // Recessed ammo-level gauge strip on the upper-right rim with thin amber indicator line.
      m.use(F.steelDark);
      m.at([0.088, 0.082, 0], [0, 0, -Math.PI / 4], () => m.box(0.014, 0.054, 0.026, 0.0018, 0.003));
      m.glow('status', () => m.at([0.095, 0.088, 0], [0, 0, -Math.PI / 4], () => m.box(0.0012, 0.038, 0.004, 0)));
    });
  }
}

function ammoBackpack(m: Mesher): void {
  m.part('packFeed', [0, 0, 0], () => {
    packPiece(m, 'feed');
    m.part('tracerPack', [0, 0, 0], () => packPiece(m, 'tracers'));
    m.part('apPack', [0, 0, 0], () => packPiece(m, 'ap'));
  });
  m.part('packDrum', [0, 0, 0], () => packPiece(m, 'drum'));
}

// --- Improved gear ratio (`trommelGear`) -----------------------------------------------------------------------------------

/** Teeth on the ring round the cluster and on the pinion that drives it. The ring's pitch radius is half the twin's spacing. */
const RING_TEETH = 40;
const PINION_TEETH = 12;
const RING_PITCH = TWIN / 2;
const PINION_PITCH = (RING_PITCH * PINION_TEETH) / RING_TEETH;
const GEAR_Z = -0.234;
/** Where the pinion sits round the ring: up on the left shoulder, where the shooter sees it turn. */
const PINION_AT = (140 / 180) * Math.PI;
const PINION_X = Math.cos(PINION_AT) * (RING_PITCH + PINION_PITCH);
const PINION_Y = AXIS + Math.sin(PINION_AT) * (RING_PITCH + PINION_PITCH);
/** The pinion's angle at rest that puts one of its gaps on a tooth of the ring, and the second ring's that does it halfway across. */
const PINION_REST = PINION_AT + Math.PI + Math.PI / PINION_TEETH + (PINION_AT * RING_TEETH) / PINION_TEETH;
const RING_B_REST = Math.PI / RING_TEETH;

/** A spur gear's outline: flat-topped teeth with sloped flanks, a tooth centred on angle 0. */
function gearOutline(teeth: number, pitch: number, up: number, down: number): V2[] {
  const step = (Math.PI * 2) / teeth;
  const out: V2[] = [];
  for (let i = 0; i < teeth; i++) {
    for (const [at, r] of [[-0.29, pitch - down], [-0.13, pitch + up], [0.13, pitch + up], [0.29, pitch - down]] as const) {
      const a = (i + at) * step;
      out.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  return out;
}

/** The ring bolted round the breech ends of a cluster, clear of the six barrels and of the rechamber's three. */
function gearRing(m: Mesher, name: string, x: number): void {
  m.part(name, [x, AXIS, GEAR_Z], () => {
    m.use(F.steel);
    m.front(gearOutline(RING_TEETH, RING_PITCH, 0.0025, 0.0035), 0.015, { bevel: 0.0007, holes: [circle(0, 0, 0.0655, 48)], smooth: 20 });
    m.use(F.steelDark);
    for (const z of [-0.0085, 0.0085]) m.at([0, 0, z], null, () => m.pipe(0.0735, 0.0605, 0.004, 48));
    m.use(F.brass);
    for (let i = 0; i < 10; i++) {
      const a = ((i + 0.5) / 10) * Math.PI * 2;
      m.at([Math.cos(a) * 0.0672, Math.sin(a) * 0.0672, -0.0106], [Math.PI, 0, 0], () => hexBolt(m, 0.0027, F.brass));
    }
  });
}

/**
 * Improved gear ratio (`trommelGear`): a toothed ring round the breech of the cluster, a small brass pinion driving it from the
 * left shoulder, and the shaft and round gearbox behind that, bolted to the housing over the motor's conduit.
 */
function gearTrain(m: Mesher): void {
  m.part('gearTrain', [0, 0, 0], () => {
    m.at([PINION_X, PINION_Y, 0], null, () => {
      m.use(F.steel);
      m.at([0, 0, -0.176], null, () => m.cyl(0.0068, 0.14, 14));
      // The gearbox: a stepped round case with cooling ribs and a bolted end plate.
      m.use(F.parkerized);
      m.lathe([[0, -0.056, 0], [0.028, -0.056], [0.031, -0.062], [0.031, -0.118], [0.026, -0.126], [0.014, -0.134], [0.0125, -0.15], [0.0068, -0.15, 0]], 28);
      m.use(F.anodizedGrey);
      for (let i = 0; i < 5; i++) m.at([0, 0, -0.07 - i * 0.0095], null, () => m.lathe([[0.03, 0.0021, 0], [0.0345, 0.0021], [0.0345, -0.0021], [0.03, -0.0021, 0]], 28, { chamfer: 0.0006 }));
      m.use(F.steelDark);
      m.at([0, 0, -0.0545], null, () => m.cyl(0.0265, 0.005, 24));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        m.at([Math.cos(a) * 0.0205, Math.sin(a) * 0.0205, -0.0515], null, () => hexBolt(m, 0.003));
      }
      m.glow('status', () => m.at([0, 0, -0.0512], null, () => m.pipe(0.0125, 0.0112, 0.0012, 24)));
      // A bearing block on the shaft behind the pinion, its foot on the nose collar.
      m.use(F.steelDark);
      m.at([0, 0, -0.203], null, () => m.pipe(0.0135, 0.0066, 0.016, 20));
    });
    m.use(F.steelDark);
    const foot = PINION_AT;
    m.at([Math.cos(foot) * 0.083, AXIS + Math.sin(foot) * 0.083, -0.195], [0, 0, foot], () => m.box(0.022, 0.022, 0.014, 0.002, 0.003));
    // The gearbox's saddle on the housing's shoulder.
    m.use(F.parkerized);
    m.at([-(HALF - 0.004), 0.132, -0.09], null, () => m.box(0.034, 0.03, 0.05, 0.0024, 0.004));
  });
  gearRing(m, 'gearRing', 0);
  m.part('gearPinion', [PINION_X, PINION_Y, GEAR_Z], () => {
    m.use(F.brass);
    m.front(gearOutline(PINION_TEETH, PINION_PITCH, 0.0028, 0.0032), 0.019, { bevel: 0.0008, holes: [circle(0, 0, 0.0066, 16)], smooth: 20 });
    m.use(F.steel);
    m.at([0, 0, -0.0115], null, () => m.cyl(0.0115, 0.006, 16));
    m.at([0, 0, -0.0145], [Math.PI, 0, 0], () => hexBolt(m, 0.0062, F.steel));
  });
}

// --- The twin (`trommelTwin`) ----------------------------------------------------------------------------------------------

/** A plate round both axes, `r` its reach round each: the shape of every yoke. */
function yoke(r: number, bore: number): { outline: V2[]; holes: V2[][] } {
  const outline: V2[] = [];
  const N = 22;
  for (let i = 0; i <= N; i++) {
    const a = -Math.PI / 2 + (i / N) * Math.PI;
    outline.push([TWIN + Math.cos(a) * r, AXIS + Math.sin(a) * r]);
  }
  for (let i = 0; i <= N; i++) {
    const a = Math.PI / 2 + (i / N) * Math.PI;
    outline.push([Math.cos(a) * r, AXIS + Math.sin(a) * r]);
  }
  return { outline, holes: [circle(0, AXIS, bore, 44), circle(TWIN, AXIS, bore, 44)] };
}

/**
 * The twin (`trommelTwin`): the whole gun again, mirrored, on the right of the first, its cluster turning the other way. A
 * block between the housings, a yoke round both noses, a second bearing yoke half way down the barrels on two rods, and
 * copper pipes across the heat sinks make one gun of them. The grip and the trigger move to the middle (`alsoMoves`), the
 * forward grip and the carry handles go: it is carried in one hand, and both clusters are in the shooter's view.
 */
function twin(m: Mesher): void {
  const other = (fn: () => void) => m.at([TWIN, 0, 0], null, () => m.reflected(fn));
  const mid = TWIN / 2;
  m.part('twin', [0, 0, 0], () => {
    other(() => housing(m, true));
    m.at([TWIN + HALF + 0.005, 0.126, 0.1], [0, Math.PI / 2, 0], () => m.decal('trommel', 0.05, 0.01, 0xd8d0a0));
    m.at([TWIN + HALF + 0.005, 0.027, -0.05], [0, Math.PI / 2, 0], () => m.decal('hazard', 0.13, 0.012, 0xc9a227));

    // The block between the two housings, ribbed on top, with through bolts showing on the outer flanks.
    m.use(F.parkerized);
    m.at([mid, 0.079, 0.006], null, () => m.box(0.04, 0.15, 0.33, 0.003, 0.005));
    m.use(F.steelDark);
    for (let i = 0; i < 7; i++) m.at([mid, 0.1555, -0.125 + i * 0.034], null, () => m.box(0.027, 0.006, 0.014, 0.0014, 0.002));
    m.use(F.steel);
    for (const z of [-0.11, 0.135]) {
      for (const x of [-(HALF + 0.0062), TWIN + HALF + 0.0062]) m.at([x, 0.146, z], [0, Math.PI / 2, 0], () => m.cyl(0.0075, 0.007, 14));
    }
    // Copper heat pipes from one heat sink to the other.
    m.use(F.copper);
    for (const z of [-0.13, -0.0856, -0.0412, 0.0032]) m.tube([[0.04, 0.17, z], [0.058, 0.177, z], [mid, 0.179, z], [TWIN - 0.058, 0.177, z], [TWIN - 0.04, 0.17, z]], 0.0042, { seg: 8, samples: 16 });

    // The yoke round both nose collars.
    const nose = yoke(0.086, 0.0738);
    m.use(F.parkerized);
    m.at([0, 0, -0.172], null, () => m.front(nose.outline, 0.026, { bevel: 0.0026, holes: nose.holes, smooth: 30 }));
    m.use(F.steel);
    for (const y of [AXIS + 0.071, AXIS - 0.071]) m.at([mid, y, -0.1855], [Math.PI, 0, 0], () => hexBolt(m, 0.0062, F.steel));
    // The bearing yoke down the barrels, a brass race in each eye, and the two rods that carry it.
    const far = yoke(0.0765, 0.0665);
    m.use(F.parkerized);
    m.at([0, 0, -0.53], null, () => m.front(far.outline, 0.022, { bevel: 0.0024, holes: far.holes, smooth: 30 }));
    m.use(F.brass);
    for (const x of [0, TWIN]) m.at([x, AXIS, -0.53], null, () => m.pipe(0.0672, 0.0632, 0.027, 44));
    for (const y of [AXIS + 0.048, AXIS - 0.048]) {
      m.use(F.steel);
      m.at([mid, y, -0.355], null, () => m.cyl(0.0066, 0.36, 14));
      m.use(F.steelDark);
      m.at([mid, y, -0.2], null, () => m.cyl(0.011, 0.026, 16));
      m.at([mid, y, -0.546], [Math.PI, 0, 0], () => hexBolt(m, 0.0075));
    }

    m.part('stockMotorB', [0, 0, 0], () => other(() => stockMotor(m)));
    m.part('overdriveB', [0, 0, 0], () => other(() => overdriveBody(m)));
    barrels(m, 'barrelsB', TWIN);
    barrels3(m, 'barrels3B', TWIN);
    gearRing(m, 'gearRingB', TWIN);
    m.part('canB', [TWIN + HALF + 0.066, -0.012, -0.01], () => {
      canBody(m, 1);
      m.part('tracerBandB', [0, 0, 0], () => canBands(m));
      m.part('apBandB', [0, 0, 0], () => canApBand(m));
    });
    m.part('chuteB', [TWIN + HALF + 0.016, 0.096, -0.01], () => {
      chuteBody(m, true);
      m.part('tracerLinksB', [0, 0, 0], () => chuteRounds(m, true));
      m.part('apLinksB', [0, 0, 0], () => chuteAp(m, true));
    });
    m.part('packFeedB', [0, 0, 0], () => {
      other(() => packPiece(m, 'feed'));
      m.part('tracerPackB', [0, 0, 0], () => other(() => packPiece(m, 'tracers')));
      m.part('apPackB', [0, 0, 0], () => other(() => packPiece(m, 'ap')));
    });
    m.part('packDrumB', [0, 0, 0], () => other(() => packPiece(m, 'drum')));
  });
}

/** What the second gun wears goes by what the first does: the twin's own parts are dressed after every mod's. */
function dressTwin(model: Model): NonNullable<ViewDef['dress']> {
  return (root, mods) => {
    const own = root === model.root;
    const show = (name: string, on: boolean) => {
      const part = own ? model.parts[name] : root.getObjectByName(name);
      if (part) part.visible = on;
    };
    if (!mods?.has('trommelTwin')) return;
    const heavy = mods.has('trommel12'), pack = mods.has('trommelPack'), motor = mods.has('trommelMotor'), burn = mods.has('trommelTracer');
    show('barrelsB', !heavy);
    show('barrels3B', heavy);
    // As the first can: gone with the pack, and out of sight for a moment in the reload, which has already moved the parts.
    show('canB', (own ? model.parts.can : root.getObjectByName('can'))?.visible === true);
    show('chuteB', !pack);
    show('packFeedB', pack);
    // The pack itself is for the shop only: it is out when the first gun's is.
    show('packDrumB', pack && (own ? model.parts.packDrum : root.getObjectByName('packDrum'))?.visible === true);
    show('stockMotorB', !motor);
    show('overdriveB', motor);
    show('gearRingB', mods.has('trommelGear'));
    show('tracerBandB', burn);
    show('tracerLinksB', burn);
    show('tracerPackB', burn);
    for (const name of ['apBandB', 'apLinksB', 'apPackB']) show(name, mods.has('trommelAp'));
  };
}

/**
 * Anti-aircraft spiderweb sight (`trommelSight`): a large thin-wire cartwheel ring sight on a cantilevered stanchion
 * clamped to the stationary nose bearing above the barrels, paired with a rear peep ring near the back of the receiver.
 * Three concentric lead rings + eight radial spokes + crisp center zero-deflection ring & amber center pip.
 */
function spiderSight(m: Mesher): void {
  m.part('spiderSight', [0, 0, 0], () => {
    // --- Front mounting clamp on the stationary nose bearing collar (z = -0.172, top at y = 0.154) ---
    m.use(F.parkerized);
    // Split-collar top saddle hugging the nose bearing.
    m.at([0, 0.158, -0.172], null, () => m.box(0.044, 0.016, 0.042, 0.0022, 0.004));
    m.use(F.steelDark);
    for (const side of [-1, 1] as const) {
      const x = side * 0.024;
      m.at([x, 0.146, -0.172], null, () => m.box(0.009, 0.024, 0.034, 0.0014, 0.002));
      hexX(m, x + side * 0.0052, 0.146, -0.172, side, 0.0038);
    }
    // Chamfered forward cantilever bridge clearing both 6-barrel and 12 mm 3-barrel clusters.
    m.use(F.parkerized);
    m.side(poly([
      [-0.154, 0.156], [-0.154, 0.174, 0.004], [-0.252, 0.184, 0.004], [-0.254, 0.166, 0.004], [-0.194, 0.158],
    ], 0.002), 0.022, { bevel: 0.0018 });
    // Vertical front stanchion post with lightened side slot and twin angled gussets up to the outer hoop.
    m.use(F.steelDark);
    m.at([0, 0.191, FRONT_SIGHT_Z], null, () => m.side(poly([
      [0.01, -0.018], [0.0075, 0.018], [-0.0075, 0.018], [-0.01, -0.018],
    ], 0.0015), 0.011, { bevel: 0.0012 }));
    // Brass elevation adjustment thumb-wheel at the foot of the front post.
    m.use(F.brass);
    m.at([0.012, 0.178, FRONT_SIGHT_Z], [0, Math.PI / 2, 0], () => m.cyl(0.0072, 0.008, 16));
    // Twin angled stabilizer struts bracing the outer hoop at ±28°.
    m.use(F.anodized);
    for (const side of [-1, 1] as const) {
      m.tube([[side * 0.009, 0.176, FRONT_SIGHT_Z], [side * 0.031, SIGHT_Y - 0.055, FRONT_SIGHT_Z]], 0.0026, { seg: 8, samples: 4 });
    }

    // --- Front spiderweb cartwheel ring assembly at [0, SIGHT_Y, FRONT_SIGHT_Z] ---
    const R3 = 0.062;
    const R2 = 0.041;
    const R1 = 0.02;
    const R0 = 0.0046;
    m.at([0, SIGHT_Y, FRONT_SIGHT_Z], null, () => {
      // Outer bevelled steel hoop (2.4 mm radial wall, 4.4 mm depth).
      m.use(F.parkerized);
      m.front(circle(0, 0, R3 + 0.0024, 56), 0.0044, { bevel: 0.0007, holes: [circle(0, 0, R3, 56)], smooth: 36 });
      // Subtle reinforcement lugs at cardinal points around the outer hoop.
      m.use(F.steelDark);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        m.at([Math.cos(a) * (R3 + 0.0028), Math.sin(a) * (R3 + 0.0028), 0], [0, 0, a], () => m.box(0.005, 0.009, 0.0062, 0.0008, 0.001));
      }
      // Two inner concentric thin-wire lead rings + central zero-deflection ring.
      m.use(F.steel);
      m.front(circle(0, 0, R2 + 0.0007, 48), 0.0018, { bevel: 0.0002, holes: [circle(0, 0, R2 - 0.0007, 48)], smooth: 36 });
      m.front(circle(0, 0, R1 + 0.0007, 40), 0.0018, { bevel: 0.0002, holes: [circle(0, 0, R1 - 0.0007, 40)], smooth: 36 });
      m.front(circle(0, 0, R0 + 0.00055, 24), 0.0016, { bevel: 0.00015, holes: [circle(0, 0, R0 - 0.00055, 24)], smooth: 36 });

      // 8 radial spiderweb spokes joining the central ring to the outer hoop.
      const spokeLen = R3 - R0 + 0.001;
      const spokeMid = (R3 + R0) / 2;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const cardinal = i % 2 === 0;
        const w = cardinal ? 0.0013 : 0.00105;
        m.at([Math.cos(a) * spokeMid, Math.sin(a) * spokeMid, 0], [0, 0, a], () => m.box(spokeLen, w, 0.0016, 0.0002));
        // Tiny soldered wire junction sleeves on the cardinal lead-ring crossings.
        if (cardinal) {
          for (const rr of [R1, R2]) {
            m.at([Math.cos(a) * rr, Math.sin(a) * rr, 0], [0, 0, a], () => m.box(0.0024, 0.0022, 0.0022, 0.0003));
          }
        }
      }
      // Ultra-fine cardinal hairs inside the center hub meeting the exact zero-deflection center pip.
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        m.at([Math.cos(a) * (R0 * 0.56), Math.sin(a) * (R0 * 0.56), 0], [0, 0, a], () => m.box(R0 * 0.88, 0.00075, 0.0012, 0));
      }
      // Crisp warm-amber center aiming bead at exact (0, 0) where rounds go.
      m.glow('status', () => m.cyl(0.00115, 0.0018, 12, 0));
    });

    // --- Rear peep aperture ring & chamfered pedestal at [0, SIGHT_Y, REAR_SIGHT_Z] ---
    // Base width 0.026 clears the yellow deck switch at x = +0.036 and sits cleanly behind the ammo screen at z = 0.118.
    m.use(F.parkerized);
    m.at([0, 0.156, REAR_SIGHT_Z], null, () => m.box(0.026, 0.012, 0.03, 0.0018, 0.003));
    m.use(F.steelDark);
    for (const x of [-0.009, 0.009]) m.at([x, 0.163, REAR_SIGHT_Z], [Math.PI / 2, 0, 0], () => hexBolt(m, 0.0026));
    // Tapered rear pedestal stanchion rising from top deck (y = 0.162) to bottom of peep ring (y = SIGHT_Y - 0.0245 = 0.2435).
    m.use(F.parkerized);
    m.side(poly([
      [REAR_SIGHT_Z + 0.012, 0.16], [REAR_SIGHT_Z + 0.006, 0.245], [REAR_SIGHT_Z - 0.006, 0.245], [REAR_SIGHT_Z - 0.012, 0.16],
    ], 0.002), 0.009, {
      bevel: 0.0012,
      holes: [rect(REAR_SIGHT_Z - 0.004, 0.178, REAR_SIGHT_Z + 0.004, 0.228, 0.002)],
    });
    // Brass windage drum on the right side of the rear pedestal.
    m.use(F.brass);
    m.at([0.011, 0.214, REAR_SIGHT_Z], [0, Math.PI / 2, 0], () => m.cyl(0.0062, 0.0085, 16));
    // Rear peep ring (inner radius 21.5 mm frames the front outer hoop with crisp daylight margin in ADS).
    const RP_IN = 0.0215;
    const RP_OUT = 0.0248;
    m.at([0, SIGHT_Y, REAR_SIGHT_Z], null, () => {
      m.use(F.steelDark);
      m.front(circle(0, 0, RP_OUT, 48), 0.0036, { bevel: 0.0006, holes: [circle(0, 0, RP_IN, 48)], smooth: 36 });
      m.use(F.anodized);
      m.front(circle(0, 0, RP_IN + 0.0008, 44), 0.004, { bevel: 0.0003, holes: [circle(0, 0, RP_IN, 44)], smooth: 36 });
      // Subtle cardinal index ticks on the outside of the rear peep ring.
      m.use(F.steel);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        m.at([Math.cos(a) * (RP_OUT + 0.0015), Math.sin(a) * (RP_OUT + 0.0015), 0], [0, 0, a], () => m.box(0.0032, 0.0024, 0.0042, 0.0004));
      }
    });
  });
}

/** The oversized holo sight (`trommelHolo`): the middle of its window over the gun's origin, and the plane of its reticle. */
const BIG_HOLO_Y = 0.252;
const BIG_HOLO_Z = -0.075;
/** Half its window's width and height: 80 mm by 58, against 29 by 25 on a rifle's (optics.ts `holoSight`). */
const BIG_W = 0.04;
const BIG_H = 0.029;

/** A rectangle with its two top corners cut, as an armoured hood's are, about the window's middle. */
function hoodShape(w: number, down: number, up: number, cut: number, r: number): V2[] {
  return poly([[-w, -down, r], [w, -down, r], [w, up - cut, r], [w - cut, up, r], [-w + cut, up, r], [-w, up - cut, r]], r);
}

/**
 * The oversized holo sight (`trommelHolo`): a machine gun's holographic sight as big as a fist, where the carry handle was.
 * Two clamps over the heat sink, a cradle on four rubber mounts, a deep armoured hood with a brow over the front glass, a
 * battery the size of a torch along the left, and buttons made for gloves. A ring and dot float in the front glass.
 */
function bigHolo(m: Mesher): void {
  m.part('bigHolo', [0, BIG_HOLO_Y, 0], () => {
    const deck = 0.176 - BIG_HOLO_Y;
    // Clamps across the heat sink's fins, bolted down either side.
    for (const z of [-0.108, -0.034]) {
      m.use(F.parkerized);
      m.at([0, deck + 0.004, z], null, () => m.box(0.106, 0.009, 0.024, 0.0018, 0.003));
      m.use(F.steel);
      m.mirror(() => m.at([0.044, deck + 0.0085, z], [-Math.PI / 2, 0, 0], () => hexBolt(m, 0.0052, F.steel)));
    }
    // The cradle over them, on four rubber mounts.
    m.use(F.rubber);
    for (const z of [-0.108, -0.034]) m.mirror(() => m.at([0.026, deck + 0.0125, z], [Math.PI / 2, 0, 0], () => m.cyl(0.0085, 0.009, 18)));
    m.use(F.anodized);
    m.at([0, deck + 0.0215, -0.066], null, () => m.box(0.078, 0.011, 0.118, 0.002, 0.004));
    // The throw lever that lets go of it, on the right.
    m.use(F.steelDark);
    m.at([0.0415, deck + 0.021, -0.05], null, () => m.box(0.006, 0.009, 0.05, 0.0016, 0.002));
    m.at([0.0425, deck + 0.021, -0.078], [0, Math.PI / 2, 0], () => m.cyl(0.0068, 0.009, 16));

    // The hood: two walls, the outer one open at the sides in three slots, and a brow that runs on over the front glass.
    m.use(F.anodized);
    m.at([0, 0, -0.066], null, () => m.front(hoodShape(BIG_W + 0.0125, BIG_H + 0.0105, BIG_H + 0.0125, 0.013, 0.003), 0.094, {
      bevel: 0.0022, holes: [hoodShape(BIG_W + 0.003, BIG_H + 0.002, BIG_H + 0.003, 0.009, 0.0026)], smooth: 30,
    }));
    m.at([0, BIG_H + 0.0082, -0.128], null, () => m.box(0.07, 0.0068, 0.034, 0.0022, 0.004));
    m.use(F.steelDark);
    m.at([0, 0, -0.07], null, () => m.front(hoodShape(BIG_W + 0.0034, BIG_H + 0.0024, BIG_H + 0.0034, 0.0094, 0.0026), 0.076, {
      bevel: 0.0008, holes: [hoodShape(BIG_W, BIG_H, BIG_H, 0.0075, 0.0024)], smooth: 30,
    }));
    // Impact ribs round the hood, and bolts through its shoulders.
    m.use(F.parkerized);
    for (const z of [-0.105, -0.027]) m.at([0, 0, z], null, () => m.front(hoodShape(BIG_W + 0.0152, BIG_H + 0.0135, BIG_H + 0.0152, 0.0145, 0.0034), 0.009, {
      bevel: 0.0018, holes: [hoodShape(BIG_W + 0.0106, BIG_H + 0.009, BIG_H + 0.0106, 0.0124, 0.003)], smooth: 30,
    }));
    m.use(F.black);
    m.mirror(() => {
      for (let i = 0; i < 3; i++) m.at([BIG_W + 0.0128, 0.006, -0.084 + i * 0.018], null, () => m.box(0.0012, 0.026, 0.0085, 0.0004, 0.002));
    });
    // The battery along the left foot of the hood, a knurled cap at the shooter's end.
    m.at([-(BIG_W + 0.021), -BIG_H + 0.001, -0.064], null, () => {
      m.use(F.anodizedGrey);
      m.cyl(0.0125, 0.082, 24);
      m.use(F.steelDark);
      for (const z of [-0.026, 0.022]) m.at([0, 0, z], null, () => m.pipe(0.0142, 0.0122, 0.008, 24));
      m.at([0, 0, 0.0465], null, () => knurl(m, 0.0138, 0.014, F.steelDark, 22, 0.0008));
      m.use(F.brass);
      m.at([0, 0, 0.0545], null, () => m.cyl(0.0058, 0.0022, 16));
    });
    m.use(F.anodized);
    m.at([-(BIG_W + 0.013), -BIG_H - 0.003, -0.064], null, () => m.box(0.016, 0.011, 0.05, 0.0016, 0.002));
    // Three glove-sized buttons on the sill that faces the shooter, and the two adjusters on the right.
    m.use(F.anodizedGrey);
    m.at([0, -BIG_H - 0.0075, -0.012], null, () => m.box(0.066, 0.0118, 0.022, 0.002, 0.003));
    for (const [x, finish] of [[-0.02, F.rubber], [0, F.rubber], [0.02, F.yellow]] as const) {
      m.use(finish);
      m.at([x, -BIG_H - 0.0075, 0.0003], null, () => m.box(0.0135, 0.0068, 0.004, 0.0012, 0.0022));
    }
    m.use(F.brass);
    for (const [y, z] of [[-0.021, -0.05], [-0.021, -0.076]] as const) m.at([BIG_W + 0.0135, y, z], [0, Math.PI / 2, 0], () => m.cyl(0.0056, 0.005, 16));
    // Its lead, down to the drive's conduit.
    m.use(F.rubber);
    m.tube([[-0.02, -BIG_H - 0.01, -0.118], [-0.03, -BIG_H - 0.022, -0.136], [-0.044, deck + 0.004, -0.142], [-0.05, deck - 0.018, -0.132]], 0.0032, { seg: 8, samples: 14 });

    // The glass, front and back, and the reticle in the front one: a ring with four ticks, a fine dot.
    for (const z of [BIG_HOLO_Z - 0.026, -0.034]) m.sightGlass(() => m.at([0, 0, z], null, () => m.front(hoodShape(BIG_W, BIG_H, BIG_H, 0.0075, 0.0024), 0.0008, { bevel: 0 })));
    m.glow('dot', () => m.at([0, 0, BIG_HOLO_Z], null, () => {
      m.pipe(0.0098, 0.0091, 0.0002, 40);
      for (const s of [-1, 1]) {
        m.at([0, s * 0.0104, 0], null, () => m.box(0.00075, 0.0034, 0.0002, 0));
        m.at([s * 0.0104, 0, 0], null, () => m.box(0.0034, 0.00075, 0.0002, 0));
      }
      m.cyl(0.0006, 0.0002, 12, 0);
    }));
  });
}

function buildTrommel(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0018;
  housing(m);
  barrels(m);
  rechamber(m);
  ammoCan(m);
  overdriveMotor(m);
  ammoBackpack(m);
  spiderSight(m);
  bigHolo(m);
  gearTrain(m);
  twin(m);
  m.at([HALF + 0.004, 0.152, 0.11], null, () => hose(m, [[0, 0, 0.056], [0.014, 0.014, 0.0], [0.008, 0.006, -0.09], [-0.012, -0.008, -0.18]], 0.0062, 14, F.rubber));
  m.at([HALF + 0.004, 0.142, 0.132], null, () => clampBand(m, 0.0078, 0.007, F.steel));
  m.part('crank', [-(HALF + 0.0046), 0.13, 0.06], () => {
    m.use(F.steelDark);
    m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.0098, 0.01, 16));
    m.at([-0.0075, 0, -0.027], null, () => m.box(0.006, 0.011, 0.06, 0.0016, 0.002));
    m.use(F.yellow);
    m.at([-0.015, 0, -0.053], [0, Math.PI / 2, 0], () => m.cyl(0.0068, 0.02, 12));
  });
  m.part('trigger', [0, -0.02, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0068, { bevel: 0.0007 });
  });
  const model = new Model(m, kit.mats, { glows: { status: [0xffb43a, 5], dot: OPTIC_GLOWS.dot }, screens: { ammo: [176, 96] } });
  model.socket('muzzle', [0, AXIS + R_CLUSTER, NOSE - LENGTH - SHROUD_OVERHANG]);
  model.socket('eject', [HALF + 0.006, 0.04, -0.1]);
  model.socket('muzzle3', [Math.cos(Math.PI / 6) * B3_C, AXIS + Math.sin(Math.PI / 6) * B3_C, NOSE - LENGTH - 0.035]);
  model.socket('muzzle1', [TWIN, AXIS + R_CLUSTER, NOSE - LENGTH - SHROUD_OVERHANG]);
  model.socket('muzzle31', [TWIN + Math.cos(Math.PI / 6) * B3_C, AXIS + Math.sin(Math.PI / 6) * B3_C, NOSE - LENGTH - 0.035]);
  // On the grip, which the twin moves to the middle.
  model.hand('gripR', [0.018, -0.058, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92], 'grip');
  model.foregrip('gripL', [-0.018, -0.068, -0.126]);
  model.hand('canHold', [-0.062, 0.0, 0.03], [-0.1, 0.1, -0.98], [0.9, 0.05, -0.2], 'can');
  model.hand('crankHold', [-0.022, 0, -0.053], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'crank');
  return model;
}

/** Seconds the gun goes on hammering after the last round, and the fade after that. */
const FIRE_HOLD = 0.09;
const FIRE_FADE = 0.16;

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.06, 0.24);
  P.barrels!.rotation.z += a.spin;
  P.barrels3!.rotation.z += a.spin;
  P.gearRing!.rotation.z += a.spin;
  P.gearPinion!.rotation.z += PINION_REST - (a.spin * RING_TEETH) / PINION_TEETH;
  const two = a.mods?.has('trommelTwin') === true;
  if (two) {
    // The second cluster is geared to the first, so it turns the other way.
    P.barrelsB!.rotation.z -= a.spin;
    P.barrels3B!.rotation.z -= a.spin;
    P.gearRingB!.rotation.z += RING_B_REST - a.spin;
  }

  // Spin torque rolls the housing against the cluster at the hip, and levels out cleanly when aimed through the spiderweb sight.
  const s = a.spinRate / SPIN_MAX;
  const t = a.time;
  const hip = 1 - a.aim;
  const calm = 1 - a.aim * 0.85;
  // Two clusters turning against each other pull neither way.
  if (!two) a.gunR.z += s * 0.022 * hip;
  // The twin is held by the grip in its middle, so the first gun sits left of where it does alone. The left hand is free.
  if (two) {
    // Lower and nose up, so both clusters stand clear of the deck.
    a.gunP.x -= (TWIN / 2 - 0.022) * hip;
    a.gunP.y -= 0.034 * hip;
    a.gunR.x += 0.062 * hip;
    a.left.base = a.reload >= 0 ? 'pouchL' : null;
  }
  a.gunP.x += Math.sin(t * 53) * s * 0.0008 * calm;
  a.gunP.y += Math.sin(t * 71) * s * 0.0008 * calm;

  // Firing: the whole gun is hammered about, on top of what the recoil spring does with each round. Rates that share no
  // factor, so it never settles into a wobble. The can swings on its latch and the chute or pack belt whips.
  const fire = a.sinceFire < FIRE_HOLD ? 1 : Math.max(0, 1 - (a.sinceFire - FIRE_HOLD) / FIRE_FADE);
  if (fire > 0) {
    a.gunP.x += Math.sin(t * 97) * 0.0026 * fire * calm;
    a.gunP.y += Math.sin(t * 131 + 1) * 0.0032 * fire * calm;
    a.gunP.z += Math.sin(t * 79 + 2) * 0.0036 * fire * calm;
    a.gunR.x += Math.sin(t * 113) * 0.0058 * fire * calm;
    a.gunR.y += Math.sin(t * 89 + 0.7) * 0.0046 * fire * calm;
    a.gunR.z += Math.sin(t * 67 + 1.9) * 0.0085 * fire * calm;
    P.can!.rotation.z += Math.sin(t * 61) * 0.014 * fire;
    P.can!.position.y += Math.sin(t * 83) * 0.0016 * fire;
    P.chute!.position.y += Math.sin(t * 71) * 0.0028 * fire;
    P.chute!.position.x += Math.sin(t * 97) * 0.0018 * fire;
    P.chute!.rotation.z += Math.sin(t * 59) * 0.03 * fire;
    if (P.packFeed) {
      P.packFeed.position.y += Math.sin(t * 73) * 0.002 * fire * calm;
      P.packFeed.position.x += Math.sin(t * 101) * 0.0014 * fire * calm;
      P.packFeed.rotation.z += Math.sin(t * 61) * 0.012 * fire * calm;
    }
    if (two) {
      P.canB!.rotation.z += Math.sin(t * 67 + 2) * 0.014 * fire;
      P.canB!.position.y += Math.sin(t * 89 + 1) * 0.0016 * fire;
      P.chuteB!.position.y += Math.sin(t * 79 + 1) * 0.0028 * fire;
      P.chuteB!.rotation.z += Math.sin(t * 53 + 2) * 0.03 * fire;
      P.packFeedB!.position.y += Math.sin(t * 67 + 1) * 0.002 * fire * calm;
    }
  }

  if (a.draw < 1) {
    // Hauled up from the hip: it arrives low and rolled over, and lands with its weight.
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.075;
    a.gunR.z -= k * 0.2;
    a.gunR.x -= k * 0.08;
  }
  const p = a.reload;
  if (p < 0) return;

  // Swap the can: pop it, let it fall, bring the new one up, seat it, throw the feed lever.
  const drop = inQuad(seg(p, 0.1, 0.3));
  const rise = 1 - outCubic(seg(p, 0.36, 0.58));
  const can = P.can!;
  const off = p < 0.33 ? drop : rise;
  can.position.y -= off * 0.46;
  can.position.x -= off * 0.11;
  can.rotation.z += off * 0.4;
  if (p > 0.3 && p < 0.37) can.visible = false;
  if (two) {
    // The other can goes the same way on its own latch.
    P.canB!.position.y -= off * 0.46;
    P.canB!.position.x += off * 0.11;
    P.canB!.rotation.z -= off * 0.4;
    if (p > 0.3 && p < 0.37) P.canB!.visible = false;
    P.chuteB!.rotation.z -= hold(p, 0.05, 0.14, 0.56, 0.66) * 0.5;
  }
  // The chute lifts clear of the can while it is out.
  P.chute!.rotation.z += hold(p, 0.05, 0.14, 0.56, 0.66) * 0.5;
  const seat = p >= 0.575 ? thud(seg(p, 0.575, 0.7)) : 0;
  // One hard throw of the feed lever. Winding it round would drag the wrist through a full circle.
  P.crank!.rotation.x += hold(p, 0.74, 0.84, 0.86, 0.92) * 0.85;

  const present = hold(p, 0, 0.12, 0.88, 1);
  a.gunR.z -= present * 0.3;
  a.gunR.x += present * 0.1 + seat * 0.04;
  a.gunP.x -= present * 0.05;
  a.gunP.y += present * 0.045 - seat * 0.01;
  a.gunP.z += present * 0.08;

  const h = a.left;
  h.fingerRate = 34;
  h.to('canHold', inOut(seg(p, 0.03, 0.1)));
  h.to('pouchL', inOut(seg(p, 0.24, 0.34)));
  h.to('canHold', inOut(seg(p, 0.36, 0.46)));
  h.to('crankHold', inOut(seg(p, 0.64, 0.72)));
  h.to(two ? 'pouchL' : 'gripL', inOut(seg(p, 0.92, 1)));
  h.shape(HANDS.cup, hold(p, 0.04, 0.1, 0.58, 0.62));
  h.shape(HANDS.foregrip, hold(p, 0.66, 0.72, 0.92, 0.96));
}

function readout(a: Anim): void {
  if (a.mods?.has('trommelPack')) {
    const mag = a.mag;
    const magSize = a.magSize;
    a.mag = a.reserve;
    a.magSize = a.mods.has('trommelTwin') ? PACK_MAX * 2 : PACK_MAX;
    drawCount(a, 'ammo', 3, 4, '#ffb43a');
    a.mag = mag;
    a.magSize = magSize;
    return;
  }
  drawCount(a, 'ammo', 3, 4, '#ffb43a');
}

export function trommelDef(kit: Kit): ViewDef {
  const model = buildTrommel(kit);
  return {
    id: 'buzzsaw',
    model,
    pos: [0.215, -0.238, -0.43],
    rot: [0.04, 0.06, 0],
    // Three times the old gun's travel on a slower spring: at 25 rounds a second it never comes home between two.
    recoil: { back: 0.018, lift: 0.003, pitch: 0.013, yaw: 0.005, roll: 0.007, omega: 58, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.foregrip },
    heatPerShot: 0.012,
    spinMax: SPIN_MAX,
    animate: clip,
    readout,
    dress: dressTwin(model),
    // Nine mods, all stacking but the two sights. What the twin's second gun wears of the others is `dressTwin`'s.
    mods: {
      trommel12: { part: 'rechamber', hides: 'barrels', muzzle: 'muzzle3' },
      trommelPack: { part: 'packFeed', studioOnly: 'packDrum', hides: ['can', 'chute'] },
      trommelMotor: { part: 'overdriveMotor', hides: 'stockMotor', spinScale: 1.28 },
      trommelSight: { part: 'spiderSight', sight: [0, SIGHT_Y, FRONT_SIGHT_Z], rear: [0, SIGHT_Y, REAR_SIGHT_Z], relief: 0.57 },
      trommelHolo: { part: 'bigHolo', hides: 'handle', sight: [0, BIG_HOLO_Y, BIG_HOLO_Z], rear: null, relief: 0.4 },
      trommelGear: { part: 'gearTrain', also: ['gearRing', 'gearPinion'], spinScale: 1.25 },
      trommelAp: { part: 'apBand', also: ['apLinks', 'apPack'] },
      trommelTracer: { part: 'tracerBand', also: ['tracerLinks', 'tracerPack'] },
      // The grip, the trigger and the sight stand between the two guns.
      trommelTwin: {
        part: 'twin', hides: ['foregrip', 'handle'],
        alsoMoves: [{ part: 'grip', x: TWIN / 2 }, { part: 'trigger', x: TWIN / 2 }, { part: 'spiderSight', x: TWIN / 2 }, { part: 'bigHolo', x: TWIN / 2 }],
      },
    },
  };
}
