/**
 * The regular troops' subtypes: their guns, and the table of everything they wear (`archetypes/variants.ts`).
 * Guns are authored as the other props are: grip at the origin, barrel along +Z, up +Y.
 */
import type { Socket } from '../../src/characters/format';
import { B } from './parts/skeleton';
import type { Mat, Model } from './model';
import type { PropDef } from './props';
import {
  at, blend, capsule, cone, cut, cyl, ellipsoid, frameE, frameZ, frustum, hexBolt, rbox, rows, spline, torus, tube, type Shape, type V3,
} from './sdf';
import { cbox, ngon, prism } from './parts/elite';
import { cloth, darkSteel, glow, hexc, leather, paintedMetal, rubber, steel } from './parts/materials';
import { brute, gunner, rocketeer, trooper } from './archetypes/soldiers';
import {
  apronChest, apronHips, bigRounds, heavySniperBody, recoilPlate, recoilShoulder, bombPlate, bombShoulder, bombSuit, bombThigh, beltBox, beltsWorn, blastVest, drumChest, drumShoulder, flashRig, heavyChest, heavyForearm, heavyShin, heavyShoulder,
  heavyThigh, medicArm, medicHips, medicPack, PAINT, shellBelt, shellRack, smokeRack, SPOT, spotterBody, spotterChest, spotterPack, spotterShoulder, vetChest, vetHips, wornOn,
} from './archetypes/variants';

const sock = (pos: V3): Socket => ({ bone: 0, pos, rot: [0, 0, 0, 1] });
const gun = paintedMetal(0x181b20, 0.45, 1);
const gunLight = paintedMetal(0x2c3036, 0.5, 1);
const grip = leather(0x141414);
const wood = leather(0x241911);
const stockBlack = leather(0x1a1b1e);
const brass: Mat = { albedo: [0.62, 0.45, 0.17], rough: 0.36, metal: 0.95, detail: 2, wear: 0.4 };
const cyan = glow(hexc(0x22d6c4), 0.9);
const amber = glow(hexc(0xffb020), 0.9);
const mint = glow(hexc(0x10ffb0), 0.9);

/** A side profile: points as (z, y), `t` thick across X, centred at `x`. */
function side(pts: readonly (readonly [number, number])[], t: number, x = 0, ch = 0.006): Shape {
  return at(frameZ([x, 0, 0], [1, 0, 0]), prism(pts.map(([z, y]) => [-z, y] as [number, number]), t, ch));
}

function handle(m: Model, mat: Mat = grip): void {
  m.add(side([[-0.034, 0.03], [0.012, 0.03], [0.002, -0.07], [-0.044, -0.08]], 0.034, 0, 0.01), mat, 0);
  m.cut(rows(cbox([0, -0.062, 0.016], [0.022, 0.0018, 0.014], 0.001), 1, 0.012, 6), { detail: true });
  m.add(tube(spline([[0, 0.022, 0.012], [0, -0.006, 0.038], [0, 0.004, 0.064], [0, 0.026, 0.07]], 12), 0.0055), darkSteel, 0);
}

const slots = (m: Model, z0: number, n: number, step: number, y: number, x: number, h = 0.006) =>
  m.cut(rows(cbox([0, y, z0], [x, h, step * 0.28], 0.002), 2, step, n), { detail: true, mat: rubber });

/** The trooper's rifle: a plain stamped assault rifle, curved magazine, short handguard. `longer` parts sit on it. */
function rifleBase(m: Model): void {
  m.add(side([[-0.1, 0.018], [-0.1, 0.082], [-0.04, 0.1], [0.17, 0.1], [0.19, 0.086], [0.19, 0.03], [0.06, 0.022]], 0.046), gun, 0);
  m.add(side([[0.18, 0.026], [0.18, 0.09], [0.37, 0.084], [0.375, 0.034]], 0.05, 0, 0.012), gunLight, 0);
  slots(m, 0.21, 7, 0.023, 0.066, 0.032, 0.006);
  m.add(cyl([0, 0.066, 0.36], [0, 0.066, 0.53], 0.0115, 0.002), darkSteel, 0);
  m.add(cyl([0, 0.066, 0.52], [0, 0.066, 0.575], 0.0165, 0.003), gun, 0);
  slots(m, 0.532, 3, 0.014, 0.066, 0.02, 0.004);
  m.add(cyl([0, 0.092, 0.3], [0, 0.092, 0.45], 0.007, 0.002), darkSteel, 0);
  // Front post and a boxed rear sight.
  m.add(side([[0.44, 0.07], [0.475, 0.07], [0.465, 0.125], [0.45, 0.125]], 0.012, 0, 0.003), darkSteel, 0);
  m.add(side([[0.0, 0.098], [0.075, 0.098], [0.062, 0.13], [0.008, 0.13]], 0.026), gunLight, 0);
  m.paint(cbox([0, 0.116, -0.0], [0.007, 0.007, 0.012], 0.001), cyan, 0.001);
  m.add(side([[-0.1, 0.082], [-0.27, 0.078], [-0.285, -0.03], [-0.24, -0.036], [-0.2, 0.03], [-0.1, 0.03]], 0.038, 0, 0.009), gun, 0);
  handle(m);
}

function curvedMag(m: Model, z = 0.095, mat: Mat = gunLight): void {
  m.add(side([[z - 0.032, 0.03], [z + 0.03, 0.03], [z + 0.042, -0.05], [z + 0.068, -0.118], [z + 0.012, -0.136], [z - 0.02, -0.058]], 0.03, 0, 0.006), mat, 0);
  for (const s of [1, -1]) m.cut(capsule([s * 0.017, 0.0, z], [s * 0.017, -0.104, z + 0.032], 0.0036), { detail: true });
}

const troopRifle: PropDef = {
  tris: 2800, atlas: 512,
  build(m) {
    rifleBase(m);
    curvedMag(m);
    return { muzzle: sock([0, 0.066, 0.58]), foregrip: sock([0, 0.022, 0.29]) };
  },
};

/** The Light Grenadier's: the same rifle with a fat tube slung under it and a leaf sight. */
const troopRifleGl: PropDef = {
  tris: 3400, atlas: 512,
  build(m) {
    rifleBase(m);
    curvedMag(m, 0.082);
    m.add(cut(cyl([0, 0.004, 0.17], [0, 0.004, 0.45], 0.0305, 0.004), cyl([0, 0.004, 0.4], [0, 0.004, 0.5], 0.0215, 0.002)), gunLight, 0);
    m.add(cyl([0, 0.004, 0.42], [0, 0.004, 0.45], 0.0345, 0.004), darkSteel, 0);
    m.add(cyl([0, 0.004, 0.165], [0, 0.004, 0.2], 0.0345, 0.005), darkSteel, 0);
    for (let i = 0; i < 6; i++) m.cut(torus([0, 0.004, 0.24 + i * 0.026], [0, 0, 1], 0.031, 0.0034), { detail: true });
    m.add(side([[0.18, 0.02], [0.4, 0.026], [0.4, 0.044], [0.18, 0.044]], 0.03), gun, 0);
    m.add(side([[0.155, 0.0], [0.178, 0.0], [0.17, -0.05], [0.15, -0.05]], 0.014, 0, 0.004), grip, 0);
    m.add(side([[0.28, 0.084], [0.3, 0.084], [0.296, 0.15], [0.284, 0.15]], 0.03, 0.0, 0.003), darkSteel, 0);
    return { muzzle: sock([0, 0.066, 0.58]), foregrip: sock([0, -0.028, 0.31]), tube: sock([0, 0.004, 0.46]) };
  },
};

/** The Heavy Rifleman's: long, thick barrelled, straight box, a heavy slotted brake. Bigger in every line than the rifle. */
const heavyRifle: PropDef = {
  tris: 3400, atlas: 512,
  build(m) {
    m.add(side([[-0.12, 0.012], [-0.12, 0.1], [-0.05, 0.122], [0.21, 0.122], [0.24, 0.1], [0.24, 0.026], [0.07, 0.014]], 0.058), gun, 0);
    m.add(at(frameZ([0, 0.074, 0.36], [0, 0, 1]), prism(ngon(8, 0.037, 0.037, Math.PI / 8), 0.26, 0.007)), gunLight, 0);
    slots(m, 0.27, 6, 0.036, 0.074, 0.05, 0.0085);
    m.add(cyl([0, 0.074, 0.48], [0, 0.074, 0.77], 0.0175, 0.002), darkSteel, 0);
    m.add(cbox([0, 0.074, 0.8], [0.029, 0.027, 0.05], 0.009), gun, 0);
    for (const z of [0.782, 0.818]) m.cut(cbox([0, 0.074, z], [0.05, 0.013, 0.0095], 0.003), { mat: rubber });
    m.add(cyl([0, 0.106, 0.44], [0, 0.106, 0.62], 0.009, 0.002), darkSteel, 0);
    m.add(cbox([0, 0.09, 0.62], [0.017, 0.028, 0.016], 0.005), gun, 0);
    // Straight twenty-round box with two pressed ribs.
    m.add(side([[0.06, 0.03], [0.142, 0.03], [0.15, -0.106], [0.068, -0.112]], 0.038, 0, 0.007), gunLight, 0);
    for (const s of [1, -1]) for (const z of [0.092, 0.118]) m.cut(capsule([s * 0.0205, 0.0, z], [s * 0.0205, -0.09, z + 0.006], 0.0036), { detail: true });
    // Short boxed optic on a rail.
    m.add(cbox([0, 0.13, 0.08], [0.012, 0.007, 0.13], 0.003), darkSteel, 0);
    m.add(cyl([0, 0.163, -0.01], [0, 0.163, 0.14], 0.0215, 0.004), gun, 0);
    m.add(frustum([0, 0.163, 0.13], [0, 0.163, 0.172], 0.0215, 0.028, 0.003), gun, 0);
    m.add(cyl([0, 0.163, 0.165], [0, 0.163, 0.1745], 0.022, 0.002), cyan, 0);
    m.add(cbox([0, 0.143, 0.065], [0.011, 0.012, 0.03], 0.003), darkSteel, 0);
    // Solid stock with a thick butt pad.
    m.add(side([[-0.12, 0.096], [-0.31, 0.092], [-0.325, -0.044], [-0.25, -0.046], [-0.2, 0.016], [-0.12, 0.018]], 0.046, 0, 0.011), gun, 0);
    m.add(side([[-0.31, 0.096], [-0.335, 0.094], [-0.349, -0.046], [-0.322, -0.05]], 0.05, 0, 0.008), rubber, 0);
    handle(m);
    return { muzzle: sock([0, 0.074, 0.855]), foregrip: sock([0, 0.036, 0.37]) };
  },
};

/** The Spotter's: the heavy rifle in drab, a long hooded optic, a bipod folded under it and a fat can on the end. */
const spotterRifle: PropDef = {
  tris: 4400, atlas: 512,
  build(m) {
    const out = heavyRifle.build(m) as Record<string, Socket>;
    const drab = paintedMetal(0x5a563d, 0.6, 0.9), violet = glow(hexc(0x9a5cff), 0.6);
    // Drab shells over the handguard and the cheek.
    m.add(at(frameZ([0, 0.074, 0.35], [0, 0, 1]), cut(prism(ngon(8, 0.0415, 0.0415, Math.PI / 8), 0.17, 0.006), prism(ngon(8, 0.034, 0.034, Math.PI / 8), 0.3, 0.002))), drab, 0);
    m.add(side([[-0.14, 0.094], [-0.27, 0.09], [-0.26, 0.122], [-0.16, 0.124]], 0.05, 0, 0.009), drab, 0);
    // The optic grows a hood, a drum and a clear violet eye.
    m.add(cut(cyl([0, 0.163, 0.165], [0, 0.163, 0.235], 0.0315, 0.004), cyl([0, 0.163, 0.2], [0, 0.163, 0.26], 0.0265, 0.001)), gun, 0);
    m.add(cyl([0, 0.163, 0.19], [0, 0.163, 0.201], 0.0265, 0.001), violet, 0);
    m.add(cyl([0, 0.18, 0.06], [0, 0.2, 0.06], 0.0135, 0.002), gunLight, 0);
    m.add(cyl([0.018, 0.163, 0.06], [0.042, 0.163, 0.06], 0.0135, 0.002), gunLight, 0);
    // The can.
    m.add(cyl([0, 0.074, 0.84], [0, 0.074, 1.0], 0.0285, 0.005), gunLight, 0);
    for (let i = 0; i < 4; i++) m.cut(torus([0, 0.074, 0.868 + i * 0.034], [0, 0, 1], 0.029, 0.0028), { detail: true });
    // Bipod, shut forward under the barrel.
    m.add(cbox([0, 0.038, 0.5], [0.026, 0.014, 0.022], 0.005), darkSteel, 0);
    for (const s of [1, -1]) {
      m.add(cyl([s * 0.02, 0.036, 0.5], [s * 0.026, 0.03, 0.72], 0.0075, 0.002), steel, 0);
      m.add(cbox([s * 0.026, 0.03, 0.728], [0.0105, 0.0095, 0.014], 0.004), rubber, 0);
    }
    return { ...out, muzzle: sock([0, 0.074, 1.005]) };
  },
};

/** The Deadeye's: thin and open. A skeleton stock, a long smooth can, a tall scope. The glass is 0.74 m back from the muzzle (scopeGlint.ts). */
const deadeyeRifle: PropDef = {
  tris: 4200, atlas: 512,
  build(m) {
    const plum = paintedMetal(0x43404e, 0.5, 0.9), violet = glow(hexc(0x9a5cff), 0.8);
    m.add(side([[-0.09, 0.024], [-0.09, 0.08], [-0.03, 0.096], [0.17, 0.096], [0.2, 0.082], [0.2, 0.034], [0.06, 0.026]], 0.042), gun, 0);
    m.add(at(frameZ([0, 0.062, 0.36], [0, 0, 1]), prism(ngon(6, 0.029, 0.029, 0), 0.34, 0.006)), plum, 0);
    for (let i = 0; i < 6; i++) m.cut(cbox([0, 0.062, 0.24 + i * 0.05], [0.05, 0.0075, 0.016], 0.003), { mat: rubber });
    m.add(cyl([0, 0.062, 0.5], [0, 0.062, 0.8], 0.0125, 0.002), darkSteel, 0);
    m.add(cyl([0, 0.062, 0.78], [0, 0.062, 1.06], 0.0225, 0.004), gunLight, 0);
    for (const z of [0.8, 1.035]) m.cut(torus([0, 0.062, z], [0, 0, 1], 0.0228, 0.0026), { detail: true });
    m.add(side([[0.06, 0.032], [0.128, 0.032], [0.14, -0.05], [0.074, -0.058]], 0.03, 0, 0.006), gunLight, 0);
    // Skeleton stock: two bars and a pad.
    m.add(side([[-0.08, 0.078], [-0.29, 0.082], [-0.29, 0.062], [-0.08, 0.052]], 0.026, 0, 0.007), plum, 0);
    m.add(side([[-0.08, 0.04], [-0.1, 0.022], [-0.29, -0.04], [-0.29, -0.02]], 0.022, 0, 0.006), plum, 0);
    m.add(side([[-0.28, 0.09], [-0.31, 0.088], [-0.316, -0.05], [-0.286, -0.05]], 0.036, 0, 0.008), rubber, 0);
    m.add(side([[-0.13, 0.08], [-0.24, 0.082], [-0.235, 0.11], [-0.14, 0.108]], 0.034, 0, 0.008), rubber, 0);
    // Scope, high on two rings.
    m.add(cyl([0, 0.14, -0.04], [0, 0.14, 0.26], 0.0195, 0.003), darkSteel, 0);
    m.add(frustum([0, 0.14, 0.24], [0, 0.14, 0.3], 0.0195, 0.031, 0.003), gun, 0);
    m.add(cut(cyl([0, 0.14, 0.29], [0, 0.14, 0.36], 0.0325, 0.004), cyl([0, 0.14, 0.325], [0, 0.14, 0.38], 0.0275, 0.001)), gun, 0);
    m.add(cyl([0, 0.14, 0.315], [0, 0.14, 0.328], 0.0275, 0.001), violet, 0);
    m.add(cyl([0, 0.14, -0.06], [0, 0.14, -0.02], 0.025, 0.004), rubber, 0);
    for (const z of [0.03, 0.17]) m.add(cbox([0, 0.112, z], [0.011, 0.022, 0.014], 0.003), gun, 0);
    m.add(cyl([0, 0.155, 0.1], [0, 0.176, 0.1], 0.013, 0.002), gunLight, 0);
    handle(m);
    return { muzzle: sock([0, 0.062, 1.065]), foregrip: sock([0, 0.03, 0.4]) };
  },
};

/** The Heavy Sniper's: a cannon with a stock. A square brake like a mallet head, a fluted barrel, legs, a scope the size of a bottle. */
const bigRifle: PropDef = {
  tris: 5200, atlas: 512,
  build(m) {
    const slate = paintedMetal(0x43414c, 0.55, 0.9), violet = glow(hexc(0x9a5cff), 0.8);
    m.add(side([[-0.12, 0.0], [-0.12, 0.1], [-0.05, 0.126], [0.3, 0.126], [0.34, 0.1], [0.34, 0.018], [0.08, 0.002]], 0.066), gun, 0);
    m.add(side([[0.02, 0.05], [0.26, 0.05], [0.26, 0.086], [0.02, 0.086]], 0.074, 0, 0.005), slate, 0);
    m.add(cyl([0, 0.074, 0.32], [0, 0.074, 0.62], 0.034, 0.004), slate, 0);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m.cut(capsule([Math.cos(a) * 0.036, 0.074 + Math.sin(a) * 0.036, 0.37], [Math.cos(a) * 0.036, 0.074 + Math.sin(a) * 0.036, 0.59], 0.0085), { mat: rubber }); }
    m.add(cyl([0, 0.074, 0.6], [0, 0.074, 1.08], 0.0205, 0.002), darkSteel, 0);
    m.add(cbox([0, 0.074, 1.14], [0.05, 0.036, 0.075], 0.012), slate, 0);
    for (const z of [1.1, 1.138, 1.176]) m.cut(cbox([0, 0.074, z], [0.07, 0.022, 0.0115], 0.003), { mat: rubber });
    m.cut(cyl([0, 0.074, 1.18], [0, 0.074, 1.24], 0.0135, 0.001), { mat: rubber });
    // Box, bolt and its knob.
    m.add(side([[0.1, 0.02], [0.225, 0.02], [0.235, -0.09], [0.11, -0.096]], 0.05, 0, 0.008), gunLight, 0);
    m.add(cyl([-0.03, 0.088, 0.0], [-0.084, 0.066, -0.012], 0.009, 0.002), steel, 0);
    m.add(cyl([-0.08, 0.068, -0.012], [-0.1, 0.06, -0.016], 0.0165, 0.006), darkSteel, 0);
    // Scope.
    m.add(cbox([0, 0.134, 0.14], [0.014, 0.012, 0.15], 0.003), darkSteel, 0);
    m.add(cyl([0, 0.184, -0.03], [0, 0.184, 0.34], 0.029, 0.004), gun, 0);
    m.add(frustum([0, 0.184, 0.3], [0, 0.184, 0.4], 0.029, 0.046, 0.003), gun, 0);
    m.add(cut(cyl([0, 0.184, 0.39], [0, 0.184, 0.49], 0.048, 0.005), cyl([0, 0.184, 0.445], [0, 0.184, 0.52], 0.041, 0.001)), slate, 0);
    m.add(cyl([0, 0.184, 0.434], [0, 0.184, 0.45], 0.041, 0.001), violet, 0);
    m.add(cyl([0, 0.184, -0.06], [0, 0.184, -0.01], 0.034, 0.005), rubber, 0);
    m.add(cyl([0, 0.206, 0.12], [0, 0.236, 0.12], 0.019, 0.003), gunLight, 0);
    m.add(cyl([0.024, 0.184, 0.12], [0.056, 0.184, 0.12], 0.019, 0.003), gunLight, 0);
    for (const z of [0.05, 0.22]) m.add(cbox([0, 0.158, z], [0.016, 0.02, 0.018], 0.004), darkSteel, 0);
    // Legs, down and forward.
    m.add(cbox([0, 0.036, 0.58], [0.032, 0.016, 0.026], 0.005), darkSteel, 0);
    for (const s of [1, -1]) {
      m.add(cone([s * 0.026, 0.03, 0.58], [s * 0.085, -0.15, 0.66], 0.0105, 0.008), steel, 0);
      m.add(cbox([s * 0.088, -0.158, 0.664], [0.014, 0.008, 0.02], 0.004), rubber, 0);
    }
    m.add(side([[-0.12, 0.096], [-0.3, 0.1], [-0.32, -0.05], [-0.24, -0.052], [-0.19, 0.01], [-0.12, 0.012]], 0.052, 0, 0.012), slate, 0);
    m.add(side([[-0.3, 0.108], [-0.335, 0.104], [-0.352, -0.056], [-0.316, -0.06]], 0.06, 0, 0.01), rubber, 0);
    m.add(side([[-0.14, 0.096], [-0.27, 0.098], [-0.262, 0.132], [-0.15, 0.13]], 0.048, 0, 0.01), rubber, 0);
    handle(m);
    return { muzzle: sock([0, 0.074, 1.22]), foregrip: sock([0, 0.034, 0.44]) };
  },
};

/** The Machine Gunner's belt gun: a ribbed barrel, a carry handle, a square box slung under it and the belt climbing in. */
const troopBelt: PropDef = {
  tris: 4200, atlas: 512,
  build(m) {
    m.add(side([[-0.12, 0.006], [-0.12, 0.1], [-0.04, 0.118], [0.2, 0.118], [0.25, 0.098], [0.25, 0.018], [0.08, 0.006]], 0.06), gun, 0);
    m.add(side([[-0.02, 0.116], [0.01, 0.15], [0.16, 0.15], [0.19, 0.116]], 0.052, 0, 0.008), gunLight, 0);
    m.add(cyl([0, 0.066, 0.24], [0, 0.066, 0.75], 0.0165, 0.002), darkSteel, 0);
    for (let i = 0; i < 9; i++) m.add(cyl([0, 0.066, 0.3 + i * 0.034], [0, 0.066, 0.312 + i * 0.034], 0.0285, 0.002), gunLight, 0);
    m.add(frustum([0, 0.066, 0.74], [0, 0.066, 0.81], 0.018, 0.031, 0.003), gun, 0);
    m.cut(cyl([0, 0.066, 0.775], [0, 0.066, 0.84], 0.019, 0.002), { mat: rubber });
    m.add(cyl([0, 0.03, 0.25], [0, 0.03, 0.58], 0.0105, 0.002), darkSteel, 0);
    m.add(cbox([0, 0.046, 0.585], [0.018, 0.034, 0.014], 0.005), gun, 0);
    m.add(tube(spline([[0, 0.13, 0.19], [0, 0.198, 0.22], [0, 0.198, 0.33], [0, 0.092, 0.37]], 14), 0.01), darkSteel, 0);
    m.add(side([[0.26, 0.03], [0.42, 0.03], [0.41, -0.014], [0.28, -0.014]], 0.048, 0, 0.012), stockBlack, 0);
    for (const x of [-0.028, 0.028]) m.add(capsule([x, 0.03, 0.66], [x * 1.7, -0.004, 0.45], 0.008), darkSteel, 0);
    // The box and its belt.
    m.add(cbox([0.05, -0.084, 0.07], [0.056, 0.078, 0.074], 0.014), PAINT.trooperDark(), 0);
    m.add(cbox([0.05, -0.008, 0.07], [0.06, 0.009, 0.078], 0.005), gunLight, 0);
    for (const y of [-0.13, -0.05]) m.cut(cbox([0.107, y, 0.07], [0.005, 0.0035, 0.06], 0.001), { detail: true });
    m.paint(cbox([0.106, -0.09, 0.07], [0.014, 0.017, 0.007], 0.001), cyan, 0.001);
    const belt = spline([[0.072, 0.0, 0.07], [0.1, 0.056, 0.07], [0.08, 0.102, 0.072], [0.034, 0.102, 0.075]], 10);
    for (const p of belt) {
      m.add(cyl([p[0], p[1], p[2] - 0.032], [p[0], p[1], p[2] + 0.02], 0.0088, 0.002), brass, 0);
      m.add(cone([p[0], p[1], p[2] + 0.02], [p[0], p[1], p[2] + 0.044], 0.0072, 0.002), darkSteel, 0);
    }
    m.add(side([[-0.12, 0.092], [-0.29, 0.088], [-0.308, -0.034], [-0.24, -0.04], [-0.2, 0.02], [-0.12, 0.02]], 0.044, 0, 0.012), stockBlack, 0);
    m.add(side([[-0.286, 0.092], [-0.308, 0.09], [-0.328, -0.036], [-0.304, -0.04]], 0.048, 0, 0.007), darkSteel, 0);
    handle(m);
    return { muzzle: sock([0, 0.066, 0.84]), foregrip: sock([0, -0.014, 0.34]) };
  },
};

/** The Double-Barrel: two short wide barrels side by side, hammers, a cut-down stock. */
const doubleBarrel: PropDef = {
  tris: 2600, atlas: 384,
  build(m) {
    for (const s of [1, -1]) {
      m.add(cut(cyl([s * 0.0205, 0.068, 0.07], [s * 0.0205, 0.068, 0.45], 0.0215, 0.002), cyl([s * 0.0205, 0.068, 0.36], [s * 0.0205, 0.068, 0.5], 0.0162, 0.001)), darkSteel, 0);
      m.cut(cyl([s * 0.0205, 0.068, 0.34], [s * 0.0205, 0.068, 0.37], 0.016, 0.001), { mat: rubber });
      m.add(blend(0.006, capsule([s * 0.017, 0.09, -0.02], [s * 0.019, 0.117, -0.034], 0.0065), capsule([s * 0.019, 0.117, -0.034], [s * 0.019, 0.114, -0.048], 0.006)), steel, 0);
    }
    m.add(cbox([0, 0.088, 0.26], [0.0055, 0.0045, 0.18], 0.002), gunLight, 0);
    m.add(side([[-0.05, 0.022], [-0.05, 0.078], [-0.01, 0.095], [0.085, 0.094], [0.1, 0.08], [0.1, 0.03], [0.02, 0.02]], 0.072, 0, 0.012), gunLight, 0);
    m.add(cyl([-0.038, 0.042, 0.078], [0.038, 0.042, 0.078], 0.0125, 0.002), darkSteel, 0);
    m.add(side([[0.1, 0.05], [0.29, 0.054], [0.3, 0.036], [0.27, 0.012], [0.1, 0.008]], 0.062, 0, 0.018), wood, 0);
    // Cut-down stock: a bird's-head grip with a brass pin and tape where the rest was.
    m.add(blend(0.018, capsule([0, 0.045, -0.03], [0, 0.004, -0.062], 0.025), capsule([0, 0.004, -0.062], [0, -0.062, -0.054], 0.0225), ellipsoid([0, -0.074, -0.05], [0.023, 0.017, 0.026])), wood, 0);
    m.add(cyl([-0.027, -0.03, -0.058], [0.027, -0.03, -0.058], 0.006, 0.001), brass, 0);
    for (let i = 0; i < 3; i++) m.add(torus([0, 0.012 - i * 0.012, -0.06], [0, 1, 0.25], 0.0235, 0.004), cloth(0x6a6250, 0.6), 0);
    m.add(tube(spline([[0, 0.026, 0.0], [0, -0.006, 0.016], [0, 0.0, 0.052], [0, 0.026, 0.06]], 12), 0.005), darkSteel, 0);
    return { muzzle: sock([0, 0.068, 0.455]), foregrip: sock([0, 0.008, 0.2]) };
  },
};

/** The Slug Gunner's: one long heavy barrel, a lever under it and a ladder sight. */
const slugGun: PropDef = {
  tris: 3000, atlas: 512,
  build(m) {
    m.add(side([[-0.07, 0.016], [-0.07, 0.092], [-0.02, 0.114], [0.14, 0.114], [0.165, 0.098], [0.165, 0.02], [0.05, 0.012]], 0.056, 0, 0.009), gun, 0);
    m.add(at(frameZ([0, 0.074, 0.34], [0, 0, 1]), prism(ngon(8, 0.0285, 0.0285, Math.PI / 8), 0.36, 0.004)), gunLight, 0);
    m.add(cyl([0, 0.074, 0.5], [0, 0.074, 0.86], 0.0225, 0.002), darkSteel, 0);
    m.add(cyl([0, 0.074, 0.84], [0, 0.074, 0.91], 0.031, 0.004), gun, 0);
    m.cut(cyl([0, 0.074, 0.86], [0, 0.074, 0.94], 0.0165, 0.001), { mat: rubber });
    m.add(cyl([0, 0.03, 0.16], [0, 0.03, 0.5], 0.0135, 0.002), darkSteel, 0);
    for (const z of [0.5, 0.3]) m.add(side([[z - 0.012, 0.012], [z + 0.012, 0.012], [z + 0.012, 0.106], [z - 0.012, 0.106]], 0.066, 0, 0.008), gunLight, 0);
    m.add(side([[0.17, 0.052], [0.4, 0.052], [0.41, 0.03], [0.38, 0.002], [0.17, 0.0]], 0.06, 0, 0.016), wood, 0);
    m.cut(rows(cbox([0, 0.03, 0.2], [0.035, 0.03, 0.002], 0.001), 2, 0.016, 11), { detail: true });
    m.add(tube(spline([[0, 0.012, 0.05], [0, -0.035, 0.05], [0, -0.06, 0.02], [0, -0.066, -0.05], [0, -0.03, -0.07], [0, 0.004, -0.05]], 22), 0.0075), steel, 0);
    m.add(side([[-0.05, 0.106], [-0.02, 0.106], [-0.026, 0.158], [-0.044, 0.158]], 0.028, 0, 0.004), darkSteel, 0);
    m.paint(cbox([0, 0.146, -0.05], [0.006, 0.006, 0.012], 0.001), amber, 0.001);
    m.add(blend(0.02, cbox([0, 0.045, -0.12], [0.021, 0.03, 0.08], 0.014), cbox([0, 0.016, -0.26], [0.024, 0.062, 0.062], 0.018)), wood, 0);
    m.add(side([[-0.316, 0.08], [-0.336, 0.078], [-0.336, -0.046], [-0.316, -0.048]], 0.05, 0, 0.007), brass, 0);
    // Four slugs in a cuff on the stock.
    for (let i = 0; i < 4; i++) {
      const z = -0.29 + i * 0.026;
      m.add(cyl([0.029, -0.012, z], [0.029, 0.04, z], 0.0112, 0.002), brass, 0);
      m.add(ellipsoid([0.029, 0.042, z], [0.0098, 0.012, 0.0098]), darkSteel, 0);
    }
    m.add(cbox([0.026, 0.008, -0.25], [0.016, 0.009, 0.054], 0.004), leather(0x221a12), 0);
    handle(m, wood);
    return { muzzle: sock([0, 0.074, 0.915]), foregrip: sock([0, 0.0, 0.29]) };
  },
};

/** The Drum Gunner's: a short, square, ugly automatic with a drum as wide as his head. */
const drumGun: PropDef = {
  tris: 3400, atlas: 512,
  build(m) {
    m.add(side([[-0.13, 0.01], [-0.13, 0.108], [-0.05, 0.13], [0.23, 0.13], [0.27, 0.1], [0.27, 0.02], [0.07, 0.008]], 0.07, 0, 0.01), gun, 0);
    m.add(cyl([0, 0.08, 0.25], [0, 0.08, 0.56], 0.0245, 0.003), darkSteel, 0);
    m.add(cut(cyl([0, 0.08, 0.27], [0, 0.08, 0.5], 0.038, 0.004), cyl([0, 0.08, 0.2], [0, 0.08, 0.6], 0.03, 0.002)), gunLight, 0);
    for (let i = 0; i < 5; i++) for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
      const z = 0.3 + i * 0.04, x = Math.cos(a) * 0.06, y = Math.sin(a) * 0.06;
      m.cut(capsule([-x, 0.08 - y, z], [x, 0.08 + y, z], 0.0105), { mat: rubber });
    }
    m.add(cyl([0, 0.08, 0.55], [0, 0.08, 0.6], 0.036, 0.005), gun, 0);
    m.cut(cyl([0, 0.08, 0.56], [0, 0.08, 0.63], 0.019, 0.001), { mat: rubber });
    // The drum: wound face with a key.
    const c: V3 = [0, -0.07, 0.115];
    m.add(cyl([-0.042, c[1], c[2]], [0.042, c[1], c[2]], 0.102, 0.012), paintedMetal(0x3b352e, 0.5, 1), 0);
    for (const s of [1, -1]) {
      m.add(cyl([s * 0.04, c[1], c[2]], [s * 0.05, c[1], c[2]], 0.07, 0.004), gunLight, 0);
      m.add(hexBolt([s * 0.05, c[1], c[2]], [s, 0, 0], 0.018, 0.01), steel, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        m.cut(capsule([s * 0.05, c[1] + Math.sin(a) * 0.03, c[2] + Math.cos(a) * 0.03], [s * 0.05, c[1] + Math.sin(a) * 0.06, c[2] + Math.cos(a) * 0.06], 0.0045), { detail: true });
      }
    }
    m.paint(cyl([0.046, c[1], c[2]], [0.054, c[1], c[2]], 0.0285, 0.001), amber, 0.001);
    m.add(side([[0.29, 0.034], [0.36, 0.034], [0.35, -0.07], [0.31, -0.07]], 0.036, 0, 0.012), grip, 0);
    m.add(tube(spline([[0.0, 0.128, -0.02], [0, 0.176, 0.0], [0, 0.176, 0.12], [0, 0.128, 0.16]], 14), 0.01), darkSteel, 0);
    for (const s of [1, -1]) m.add(tube(spline([[s * 0.024, 0.09, -0.12], [s * 0.024, 0.09, -0.24], [s * 0.024, 0.05, -0.27]], 10), 0.008), darkSteel, 0);
    m.add(cbox([0, 0.03, -0.275], [0.032, 0.062, 0.013], 0.009), grip, 0);
    handle(m);
    return { muzzle: sock([0, 0.08, 0.605]), foregrip: sock([0, -0.018, 0.33]) };
  },
};

/**
 * The steel wall bolted across the Gun-Shield Brute's rotary gun: a model of its own, so it can be shot. Two leaves of ship's
 * plate folded back from a spine, each with a rolled rim, pressed ribs and a patch where somebody already got through once.
 */
const gunShield: PropDef = {
  tris: 5200, atlas: 1024, voxelScale: 0.9,
  build(m) {
    const red = PAINT.brute(), iron = PAINT.bruteIron(), dull = paintedMetal(0x5d3a33, 0.55, 1);
    const Z = 0.3, FOLD = 0.36;
    const hole = cyl([0, 0.04, Z - 0.3], [0, 0.04, Z + 0.3], 0.106, 0.004);
    for (const s of [1, -1] as const) {
      const fr = frameE([s * 0.034, 0.1, Z + 0.02], 0, s * FOLD, 0);
      // Leaf outline in its own plane: out from the spine, and up. The top corner drops away to the outside.
      const edge: [number, number][] = [[0, -0.46], [0.27, -0.46], [0.36, -0.36], [0.375, 0.2], [0.3, 0.37], [0.13, 0.44], [0, 0.44]];
      const pts = (k: number, out: number): [number, number][] => edge.map(([x, y]) => [s * (x * k + out), y * k] as [number, number]);
      const wind = (l: [number, number][]) => (s > 0 ? l : l.reverse());
      m.add(cut(at(fr, prism(wind(pts(1, 0)), 0.022, 0.005)), hole), red, 0);
      // The rolled rim.
      for (let i = 1; i < edge.length - 1; i++) {
        const [ax, ay] = edge[i]!, [bx, by] = edge[i + 1]!;
        if (i < edge.length - 2) m.add(at(fr, capsule([s * ax, ay, 0.004], [s * bx, by, 0.004], 0.0175)), iron, 0);
        else m.add(at(fr, capsule([s * ax, ay, 0.004], [s * bx * 1, by, 0.004], 0.0175)), iron, 0);
      }
      m.add(at(fr, capsule([0, -0.46, 0.004], [s * 0.27, -0.46, 0.004], 0.0175)), iron, 0);
      // An applique plate over the lower half and another above the gun, standing proud with their own bevels.
      const low: [number, number][] = [[0.05, -0.41], [0.25, -0.41], [0.32, -0.33], [0.325, -0.13], [0.05, -0.13]];
      const high: [number, number][] = [[0.13, 0.05], [0.33, 0.05], [0.33, 0.17], [0.275, 0.3], [0.13, 0.34]];
      for (const [l, mat] of [[low, dull], [high, red]] as const) {
        m.add(cut(at(fr, prism(wind(l.map(([x, y]) => [s * x, y] as [number, number])), 0.046, 0.009)), hole), mat, 0);
        for (const [x, y] of l) {
          const cx = l.reduce((n, q) => n + q[0], 0) / l.length, cy = l.reduce((n, q) => n + q[1], 0) / l.length;
          m.add(at(fr, hexBolt([s * (x + (cx - x) * 0.17), y + (cy - y) * 0.17, 0.021], [0, 0, 1], 0.0115, 0.012)), steel, 0);
        }
      }
      // Two pressed ribs between them.
      for (const y of [-0.075, -0.015]) m.add(cut(at(fr, capsule([s * 0.12, y, 0.008], [s * 0.34, y, 0.008], 0.0135)), hole), iron, 0);
    }
    // A square patch welded on crooked, low on his right, and the scars that asked for it.
    const patch = frameE([-0.2, -0.17, Z - 0.03], 0, -FOLD, 0.22);
    m.add(at(patch, rbox([0, 0, 0.018], [0.062, 0.054, 0.017], 0.006)), iron, 0);
    for (const [x, y] of [[-0.046, -0.038], [0.046, -0.038], [0.046, 0.038], [-0.046, 0.038]] as const) m.add(at(patch, cyl([x, y, 0.03], [x, y, 0.041], 0.0085, 0.002)), steel, 0);
    const good = frameE([0.034, 0.1, Z + 0.02], 0, FOLD, 0);
    for (const [x, y, r] of [[0.21, -0.24, 0.017], [0.27, -0.29, 0.012], [0.22, 0.13, 0.014]] as const) m.cut(at(good, ellipsoid([x, y, 0.03], [r, r, 0.016])), { mat: steel });
    // Hazard bars across the low plate on his left, scrubbed half off.
    for (let i = 0; i < 4; i++) m.paint(at(good, at(frameE([0.1 + i * 0.056, -0.19, 0.03], 0, 0, -0.5), rbox([0, 0, 0], [0.0125, 0.052, 0.02], 0.001))), paintedMetal(0xa07a1c, 0.6, 1), 0.002);
    // The spine, the collar the barrels turn in, and the slit he looks through.
    m.add(cut(rbox([0, 0.09, Z + 0.024], [0.04, 0.462, 0.021], 0.012), hole), iron, 0);
    for (const y of [-0.33, -0.2, 0.2, 0.3]) m.add(hexBolt([0, y, Z + 0.043], [0, 0, 1], 0.0135, 0.012), steel, 0);
    m.add(torus([0, 0.04, Z + 0.026], [0, 0, 1], 0.109, 0.0165), darkSteel, 0);
    m.cut(rbox([0, 0.435, Z], [0.115, 0.024, 0.2], 0.008));
    m.add(rbox([0, 0.435, Z + 0.002], [0.12, 0.03, 0.008], 0.004), { albedo: [0.05, 0.03, 0.03], rough: 0.08, metal: 0.5, detail: 2 }, 0);
    m.add(cut(rbox([0, 0.435, Z + 0.012], [0.136, 0.045, 0.016], 0.01), rbox([0, 0.435, Z], [0.112, 0.021, 0.2], 0.006)), iron, 0);
    for (const s of [1, -1]) m.add(capsule([s * 0.12, 0.18, Z - 0.05], [s * 0.05, 0.07, 0.1], 0.014), darkSteel, 0);
    return {};
  },
};

/** The Cannon Brute's: one short enormous barrel, a recoil sleeve, and a hopper of shells on top. */
const bruteCannon: PropDef = {
  tris: 4800, atlas: 512,
  build(m) {
    const red = PAINT.brute();
    m.add(side([[-0.17, -0.03], [-0.17, 0.1], [-0.1, 0.136], [0.2, 0.136], [0.24, 0.1], [0.24, -0.02], [0.16, -0.05], [-0.1, -0.05]], 0.136, 0, 0.018), gun, 0);
    m.add(cyl([0, 0.045, 0.22], [0, 0.045, 0.46], 0.078, 0.01), red, 0);
    for (let i = 0; i < 4; i++) m.cut(torus([0, 0.045, 0.27 + i * 0.045], [0, 0, 1], 0.079, 0.0065), { mat: darkSteel });
    m.add(cyl([0, 0.045, 0.44], [0, 0.045, 0.8], 0.0525, 0.004), darkSteel, 0);
    m.add(cyl([0, 0.045, 0.78], [0, 0.045, 0.93], 0.077, 0.01), gun, 0);
    for (const z of [0.82, 0.875]) m.cut(rbox([0, 0.045, z], [0.12, 0.03, 0.0145], 0.006), { mat: rubber });
    m.cut(cyl([0, 0.045, 0.8], [0, 0.045, 0.98], 0.037, 0.002), { mat: rubber });
    for (const s of [1, -1]) {
      m.add(cyl([s * 0.072, 0.105, 0.14], [s * 0.072, 0.105, 0.56], 0.0165, 0.003), steel, 0);
      m.add(cyl([s * 0.072, 0.105, 0.56], [s * 0.072, 0.105, 0.6], 0.023, 0.004), darkSteel, 0);
    }
    m.add(rbox([0, 0.09, 0.585], [0.1, 0.028, 0.016], 0.008), gun, 0);
    // Hopper: a curved clip of four shells standing on the breech.
    m.add(side([[-0.04, 0.13], [0.13, 0.13], [0.11, 0.21], [-0.02, 0.21]], 0.104, 0, 0.01), red, 0);
    for (let i = 0; i < 4; i++) {
      const y = 0.215 + i * 0.056, bend = i * i * 0.006;
      m.add(cyl([bend, y, -0.045], [bend, y, 0.082], 0.0265, 0.003), brass, 0);
      m.add(blend(0.006, cone([bend, y, 0.08], [bend, y, 0.142], 0.025, 0.011), cyl([bend, y, 0.14], [bend, y, 0.153], 0.008, 0.002)), red, 0);
    }
    for (const s of [1, -1]) m.add(tube(spline([[s * 0.04, 0.2, 0.02], [s * 0.042, 0.3, 0.02], [s * 0.04 + 0.05, 0.41, 0.02]], 12), 0.009), darkSteel, 0);
    m.paint(cbox([0, 0.045, 0.5], [0.09, 0.09, 0.006], 0.001), glow(hexc(0xff3a1c), 0.7), 0.001);
    handle(m);
    m.add(tube(spline([[0, 0.12, 0.2], [0, 0.185, 0.24], [0, 0.185, 0.37], [0, 0.11, 0.41]], 14), 0.013), grip, 0);
    return { muzzle: sock([0, 0.045, 0.94]), foregrip: sock([0, 0.185, 0.3]) };
  },
};

/** The six-shot launcher, for the Heavy Grenadier and the Smoke Man: a fluted drum of fat chambers and a short wide barrel. */
function drumLauncherOf(band: Mat): PropDef {
  return {
    tris: 4000, atlas: 512,
    build(m) {
      const green = PAINT.rocketeer();
      const y = 0.062;
      m.add(cyl([0, y, 0.06], [0, y, 0.2], 0.078, 0.008), gunLight, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        m.cut(cyl([Math.cos(a) * 0.092, y + Math.sin(a) * 0.092, 0.04], [Math.cos(a) * 0.092, y + Math.sin(a) * 0.092, 0.18], 0.021, 0.004), { mat: darkSteel });
        const b = (i / 6) * Math.PI * 2;
        m.cut(cyl([Math.cos(b) * 0.046, y + Math.sin(b) * 0.046, 0.18], [Math.cos(b) * 0.046, y + Math.sin(b) * 0.046, 0.23], 0.0195, 0.001), { mat: rubber });
        m.add(ellipsoid([Math.cos(b) * 0.046, y + Math.sin(b) * 0.046, 0.184], [0.017, 0.017, 0.01]), band, 0);
      }
      m.add(cyl([0, y, 0.03], [0, y, 0.066], 0.081, 0.008), gun, 0);
      m.add(side([[0.02, 0.128], [0.02, 0.152], [0.26, 0.152], [0.28, 0.128]], 0.04, 0, 0.007), gun, 0);
      m.add(cut(cyl([0, y + 0.046, 0.205], [0, y + 0.046, 0.5], 0.0315, 0.003), cyl([0, y + 0.046, 0.4], [0, y + 0.046, 0.56], 0.0225, 0.001)), darkSteel, 0);
      m.cut(cyl([0, y + 0.046, 0.38], [0, y + 0.046, 0.43], 0.022, 0.001), { mat: rubber });
      m.add(cyl([0, y + 0.046, 0.46], [0, y + 0.046, 0.51], 0.038, 0.005), gun, 0);
      m.add(cyl([0, y + 0.046, 0.215], [0, y + 0.046, 0.3], 0.039, 0.006), green, 0);
      m.add(cyl([0, y + 0.046, 0.33], [0, y + 0.046, 0.352], 0.0345, 0.002), band, 0);
      m.add(side([[0.3, 0.078], [0.39, 0.078], [0.37, -0.03], [0.33, -0.03]], 0.036, 0, 0.012), grip, 0);
      m.add(side([[-0.03, 0.02], [-0.03, 0.1], [0.04, 0.1], [0.04, 0.02]], 0.05, 0, 0.009), gun, 0);
      for (const s of [1, -1]) m.add(tube(spline([[s * 0.018, 0.08, -0.02], [s * 0.018, 0.086, -0.16], [s * 0.018, 0.07, -0.25]], 10), 0.0085), darkSteel, 0);
      m.add(side([[-0.245, 0.106], [-0.272, 0.104], [-0.284, -0.034], [-0.256, -0.036]], 0.048, 0, 0.009), grip, 0);
      m.add(cyl([0, 0.18, 0.09], [0, 0.18, 0.17], 0.0165, 0.003), gun, 0);
      m.add(cbox([0, 0.16, 0.13], [0.01, 0.012, 0.02], 0.003), darkSteel, 0);
      m.add(cyl([0, 0.18, 0.168], [0, 0.18, 0.1735], 0.013, 0.001), mint, 0);
      handle(m);
      return { muzzle: sock([0, y + 0.046, 0.515]), foregrip: sock([0, 0.02, 0.35]) };
    },
  };
}
const shellRed = paintedMetal(0xc0651a, 0.55, 0.4);
const smokeGrey: Mat = { albedo: [0.7, 0.71, 0.66], rough: 0.6, metal: 0.1, detail: 2, wear: 0.6 };
const drumLauncher = drumLauncherOf(shellRed);
const smokeLauncher = drumLauncherOf(smokeGrey);

/** The Flasher's: a stubby submachine gun with a white-mouthed launching cup over the barrel. */
const flashGun: PropDef = {
  tris: 3200, atlas: 512,
  build(m) {
    m.add(side([[-0.07, 0.016], [-0.07, 0.086], [0.0, 0.1], [0.2, 0.1], [0.24, 0.08], [0.24, 0.03], [0.05, 0.018]], 0.05, 0, 0.008), gun, 0);
    m.add(cyl([0, 0.052, 0.23], [0, 0.052, 0.36], 0.0125, 0.002), darkSteel, 0);
    m.add(cyl([0, 0.052, 0.34], [0, 0.052, 0.375], 0.0165, 0.003), gun, 0);
    m.add(side([[0.05, 0.03], [0.094, 0.03], [0.1, -0.13], [0.056, -0.132]], 0.028, 0, 0.005), gunLight, 0);
    // The launcher: a fat tube on top, open at the front, white inside its lip.
    m.add(cut(cyl([0, 0.139, 0.0], [0, 0.139, 0.33], 0.036, 0.004), cyl([0, 0.139, 0.22], [0, 0.139, 0.4], 0.0265, 0.001)), PAINT.rocketeer(), 0);
    m.add(cut(cyl([0, 0.139, 0.29], [0, 0.139, 0.345], 0.043, 0.005), cyl([0, 0.139, 0.2], [0, 0.139, 0.4], 0.0265, 0.001)), smokeGrey, 0);
    m.add(cyl([0, 0.139, -0.03], [0, 0.139, 0.03], 0.041, 0.007), darkSteel, 0);
    m.add(ellipsoid([0, 0.139, 0.225], [0.024, 0.024, 0.016]), smokeGrey, 0);
    for (const z of [0.09, 0.2]) m.add(cbox([0, 0.108, z], [0.018, 0.013, 0.013], 0.004), darkSteel, 0);
    m.add(side([[0.18, 0.03], [0.25, 0.03], [0.24, -0.046], [0.205, -0.046]], 0.032, 0, 0.011), grip, 0);
    for (const s of [1, -1]) m.add(tube(spline([[s * 0.02, 0.064, -0.06], [s * 0.02, 0.066, -0.17], [s * 0.02, 0.05, -0.235]], 10), 0.0065), darkSteel, 0);
    m.add(cbox([0, 0.034, -0.24], [0.027, 0.05, 0.011], 0.008), grip, 0);
    m.paint(cbox([0.025, 0.06, 0.1], [0.008, 0.005, 0.05], 0.001), mint, 0.001);
    handle(m);
    return { muzzle: sock([0, 0.052, 0.38]), foregrip: sock([0, -0.01, 0.22]), tube: sock([0, 0.139, 0.35]) };
  },
};

/**
 * The Warden's field projector: a two-handed box with a coil down its spine and an open hexagonal horn at the front. It throws his
 * bubbles and a slow bolt, and it is nobody's staff.
 */
const wardProjector: PropDef = {
  tris: 3600, atlas: 512,
  build(m) {
    const grey = paintedMetal(0x77756c, 0.55, 0.9), gold = glow(hexc(0xffe9a0), 0.9);
    m.add(side([[-0.12, 0.012], [-0.12, 0.1], [-0.05, 0.13], [0.2, 0.13], [0.26, 0.1], [0.26, 0.02], [0.08, 0.008]], 0.07, 0, 0.011), grey, 0);
    m.add(side([[-0.03, 0.03], [-0.03, 0.09], [0.17, 0.09], [0.17, 0.03]], 0.082, 0, 0.005), gun, 0);
    slots(m, 0.0, 6, 0.028, 0.06, 0.06, 0.02);
    // The coil on top, open to the air, with a lit core.
    m.add(cyl([0, 0.163, -0.05], [0, 0.163, 0.24], 0.0125, 0.002), gold, 0);
    for (let i = 0; i < 9; i++) m.add(torus([0, 0.163, -0.036 + i * 0.033], [0, 0, 1], 0.0235, 0.0068), i % 4 === 1 ? brass : darkSteel, 0);
    for (const z of [-0.062, 0.25]) m.add(cbox([0, 0.15, z], [0.03, 0.036, 0.014], 0.006), gun, 0);
    // The horn: a six sided cage on four rails, three emitter bars converging inside it.
    m.add(cyl([0, 0.07, 0.24], [0, 0.07, 0.36], 0.031, 0.004), darkSteel, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6, c = Math.cos(a), s = Math.sin(a);
      m.add(cyl([c * 0.034, 0.07 + s * 0.034, 0.3], [c * 0.079, 0.07 + s * 0.079, 0.47], 0.0068, 0.002), gunLight, 0);
      if (i % 2) m.add(cyl([c * 0.02, 0.07 + s * 0.02, 0.35], [c * 0.03, 0.07 + s * 0.03, 0.45], 0.0055, 0.002), gold, 0);
    }
    const horn = (r0: number, r1: number, z: number, t: number) => at(frameZ([0, 0.07, z], [0, 0, 1]), cut(prism(ngon(6, r1), t, 0.003), prism(ngon(6, r0), t * 3, 0.001)));
    m.add(horn(0.076, 0.094, 0.47, 0.022), grey, 0);
    m.add(horn(0.072, 0.079, 0.4825, 0.005), gold, 0);
    m.add(horn(0.05, 0.062, 0.39, 0.014), gun, 0);
    m.add(ellipsoid([0, 0.07, 0.365], [0.02, 0.02, 0.014]), gold, 0);
    // A squat power cell under it, a fore grip, a wire stock.
    m.add(side([[0.05, 0.02], [0.125, 0.02], [0.13, -0.075], [0.055, -0.08]], 0.052, 0, 0.008), gunLight, 0);
    m.paint(cbox([0, -0.05, 0.13], [0.014, 0.006, 0.012], 0.001), gold, 0.001);
    m.add(side([[0.2, 0.02], [0.255, 0.024], [0.244, -0.07], [0.212, -0.07]], 0.034, 0, 0.012), grip, 0);
    for (const s of [1, -1]) m.add(tube(spline([[s * 0.026, 0.08, -0.11], [s * 0.026, 0.084, -0.2], [s * 0.026, 0.066, -0.27]], 10), 0.0075), darkSteel, 0);
    m.add(side([[-0.262, 0.1], [-0.288, 0.098], [-0.3, -0.03], [-0.274, -0.034]], 0.06, 0, 0.009), grip, 0);
    m.add(cbox([0.047, 0.09, 0.06], [0.011, 0.02, 0.032], 0.004), gun, 0);
    m.paint(cbox([0.06, 0.09, 0.06], [0.006, 0.011, 0.02], 0.001), gold, 0.001);
    handle(m);
    return { muzzle: sock([0, 0.07, 0.5]), foregrip: sock([0, -0.03, 0.228]), emitter: sock([0, 0.07, 0.48]) };
  },
};

const PAIR = { L: 1, R: -1 } as const;
const T = (bone: number, build: Parameters<typeof wornOn>[3], o?: Partial<PropDef>) => wornOn('trooper', trooper, bone, build, o);
const G = (bone: number, build: Parameters<typeof wornOn>[3], o?: Partial<PropDef>) => wornOn('gunner', gunner, bone, build, o);
const R = (bone: number, build: Parameters<typeof wornOn>[3], o?: Partial<PropDef>) => wornOn('rocketeer', rocketeer, bone, build, o);

const S = (bone: number, build: Parameters<typeof wornOn>[3], o?: Partial<PropDef>) => wornOn('spotterBody', spotterBody, bone, build, o);
const H = (bone: number, build: Parameters<typeof wornOn>[3], o?: Partial<PropDef>) => wornOn('heavySniperBody', heavySniperBody, bone, build, o);
const E = (bone: number, build: Parameters<typeof wornOn>[3], o?: Partial<PropDef>) => wornOn('bombSuit', bombSuit, bone, build, o);

export const VARIANT_PROPS: Record<string, PropDef> = {
  troopRifle, troopRifleGl, heavyRifle, troopBelt, doubleBarrel, slugGun, drumGun, gunShield, bruteCannon, drumLauncher, smokeLauncher, flashGun, wardProjector, spotterRifle, deadeyeRifle, bigRifle,
  vetChest: T(B.chest, vetChest),
  vetHips: T(B.hips, vetHips),
  vetHipsGunner: G(B.hips, vetHips),
  heavyChest: T(B.chest, heavyChest, { tris: 2600, atlas: 512 }),
  heavyShoulderL: T(B.upperArmL, heavyShoulder(PAIR.L)), heavyShoulderR: T(B.upperArmR, heavyShoulder(PAIR.R)),
  heavyForearmL: T(B.foreArmL, heavyForearm(PAIR.L), { tris: 1200 }), heavyForearmR: T(B.foreArmR, heavyForearm(PAIR.R), { tris: 1200 }),
  heavyThighL: T(B.thighL, heavyThigh(PAIR.L), { tris: 1200 }), heavyThighR: T(B.thighR, heavyThigh(PAIR.R), { tris: 1200 }),
  heavyShinL: T(B.shinL, heavyShin(PAIR.L), { tris: 1200 }), heavyShinR: T(B.shinR, heavyShin(PAIR.R), { tris: 1200 }),
  beltsWorn: T(B.chest, beltsWorn, { tris: 4200, atlas: 512, voxelScale: 0.65 }),
  beltBox: T(B.hips, beltBox, { tris: 1400 }),
  shellBelt: T(B.chest, shellBelt(1, () => shellRed, PAINT.web), { tris: 3000, atlas: 512, voxelScale: 0.65 }),
  shellBeltHeavy: R(B.chest, f => { blastVest(f); }, { tris: 2600, atlas: 512 }),
  shellCross: R(B.chest, shellBelt(2, () => shellRed, PAINT.rocketeerWeb, 0.038), { tris: 5000, atlas: 512, voxelScale: 0.65 }),
  apronChest: G(B.chest, apronChest, { tris: 3200, atlas: 512 }),
  apronHips: G(B.hips, apronHips, { tris: 1600 }),
  drumChest: G(B.chest, drumChest, { tris: 2600, atlas: 512 }),
  drumShoulderL: G(B.upperArmL, drumShoulder(PAIR.L)), drumShoulderR: G(B.upperArmR, drumShoulder(PAIR.R)),
  shellRack: wornOn('brute', brute, B.chest, shellRack, { tris: 3400, atlas: 512 }),
  smokeRack: R(B.chest, smokeRack, { tris: 3200, atlas: 512 }),
  flashRig: R(B.chest, flashRig, { tris: 3000, atlas: 512, voxelScale: 0.65 }),
  bombPlate: E(B.chest, bombPlate, { tris: 2200, atlas: 512 }),
  bombShoulderL: E(B.upperArmL, bombShoulder(PAIR.L)), bombShoulderR: E(B.upperArmR, bombShoulder(PAIR.R)),
  bombThighL: E(B.thighL, bombThigh(PAIR.L), { tris: 1200 }), bombThighR: E(B.thighR, bombThigh(PAIR.R), { tris: 1200 }),
  spotterChest: S(B.chest, spotterChest, { tris: 2800, atlas: 512 }),
  spotterPack: S(B.chest, spotterPack, { tris: 4600, atlas: 512, voxelScale: 0.65 }),
  spotterShoulderL: S(B.upperArmL, spotterShoulder(PAIR.L)), spotterShoulderR: S(B.upperArmR, spotterShoulder(PAIR.R)),
  spotterThighL: S(B.thighL, heavyThigh(PAIR.L, SPOT.plate, SPOT.dark), { tris: 1200 }), spotterThighR: S(B.thighR, heavyThigh(PAIR.R, SPOT.plate, SPOT.dark), { tris: 1200 }),
  spotterShinL: S(B.shinL, heavyShin(PAIR.L, SPOT.plate, SPOT.dark), { tris: 1200 }), spotterShinR: S(B.shinR, heavyShin(PAIR.R, SPOT.plate, SPOT.dark), { tris: 1200 }),
  bigRounds: H(B.chest, bigRounds, { tris: 3600, atlas: 512, voxelScale: 0.65 }),
  recoilPlate: H(B.chest, recoilPlate, { tris: 2800, atlas: 512 }),
  recoilShoulder: H(B.upperArmR, recoilShoulder, { tris: 2200 }),
  medicPack: T(B.chest, medicPack, { tris: 3600, atlas: 512 }),
  medicArm: T(B.upperArmL, medicArm(PAIR.L), { tris: 900, voxelScale: 0.7 }),
  medicHips: T(B.hips, medicHips, { tris: 2200, voxelScale: 0.7 }),
};
