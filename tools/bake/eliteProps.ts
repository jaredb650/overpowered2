/**
 * The Elite Troops' weapons, the Bulwark's shield and the back packs (docs/notes/elite-looks.md). Authored as the other
 * props are: grip at the origin, barrel along +Z, up +Y. The minigun's barrel cluster and the shield's side wing are
 * models of their own so the runtime can turn one and fold the other (src/characters/elite/).
 */
import type { Socket } from '../../src/characters/format';
import type { Mat, Model } from './model';
import type { PropDef } from './props';
import {
  at, capsule, cone, cut, cyl, frameE, frameZ, frustum, hexBolt, rbox, rows, sphere, spline, torus, tube, type Shape, type V3,
} from './sdf';
import { bloodLine, bloodOn, brass, cable, carbon, cbox, gunmetal, lensGlass, ngon, plateBox, prism, redGlow, tankPaint } from './parts/elite';
import { darkSteel, leather, rubber, steel } from './parts/materials';
import { guidedMissile } from './parts/ordnance';
import { ELITE_SHIELD } from '../../src/characters/elite/dims';

const sock = (pos: V3): Socket => ({ bone: 0, pos, rot: [0, 0, 0, 1] });
const grip = leather(0x111114);
const body = () => carbon(0.14, 0x15171c);
const metal = () => gunmetal(0.08);

/** A side profile: points as (z, y), `t` thick across X, centred at `x`. The gun's silhouette, bevelled. */
function side(pts: readonly (readonly [number, number])[], t: number, x = 0, ch = 0.006): Shape {
  // frameZ with its face along +X: local x runs toward -Z, local y up.
  return at(frameZ([x, 0, 0], [1, 0, 0]), prism(pts.map(([z, y]) => [-z, y] as [number, number]), t, ch));
}

function pistolGrip(m: Model): void {
  m.add(side([[-0.034, 0.03], [0.012, 0.03], [0.002, -0.07], [-0.044, -0.08]], 0.032, 0, 0.009), grip, 0);
  m.cut(rows(cbox([0, -0.062, 0.016], [0.02, 0.0018, 0.014], 0.001), 1, 0.012, 6), { detail: true });
  m.add(tube(spline([[0, 0.022, 0.012], [0, -0.006, 0.038], [0, 0.004, 0.064], [0, 0.026, 0.07]], 12), 0.0055), darkSteel, 0);
}

/** A red line down a gun's flank, both sides. */
function flankLine(m: Model, z0: number, z1: number, y: number, x: number, strength = 0.9): void {
  for (const s of [1, -1]) {
    m.cut(cbox([s * x, y, (z0 + z1) / 2], [0.005, 0.0068, (z1 - z0) / 2 + 0.004], 0.001), { mat: darkSteel, detail: true });
    m.paint(cbox([s * x, y, (z0 + z1) / 2], [0.012, 0.0042, (z1 - z0) / 2], 0.0008), redGlow(strength), 0.001);
  }
}

const slots = (m: Model, z0: number, n: number, step: number, y: number, x: number, h = 0.006) =>
  m.cut(rows(cbox([0, y, z0], [x, h, step * 0.28], 0.002), 2, step, n), { detail: true, mat: rubber });

/** The Rifleman's and the Corpsman's: an angular bullpup burst carbine. */
const eliteCarbine: PropDef = {
  tris: 2400,
  atlas: 384,
  build(m) {
    m.add(side([[-0.2, 0.012], [-0.2, 0.1], [-0.07, 0.122], [0.2, 0.108], [0.29, 0.076], [0.29, 0.034], [0.14, 0.024], [0.09, 0.04], [-0.06, 0.022]], 0.052), body(), 0);
    m.add(side([[0.07, 0.02], [0.27, 0.02], [0.26, -0.018], [0.1, -0.012]], 0.04), metal(), 0);
    m.add(cyl([0, 0.07, 0.28], [0, 0.07, 0.4], 0.015, 0.002), darkSteel, 0);
    m.add(cbox([0, 0.07, 0.42], [0.024, 0.024, 0.035], 0.009), metal(), 0);
    slots(m, 0.4, 3, 0.018, 0.07, 0.03, 0.005);
    // Magazine behind the grip, canted.
    m.add(side([[-0.15, 0.024], [-0.085, 0.024], [-0.066, -0.095], [-0.132, -0.112]], 0.034), metal(), 0);
    flankLine(m, -0.135, -0.09, -0.052, 0.017, 0.8);
    // Rail and boxed sight.
    m.add(cbox([0, 0.13, 0.05], [0.012, 0.008, 0.11], 0.003), darkSteel, 0);
    m.add(side([[-0.01, 0.134], [0.07, 0.134], [0.052, 0.172], [0.0, 0.172]], 0.034), body(), 0);
    m.add(cbox([0, 0.158, 0.068], [0.01, 0.008, 0.004], 0.002), redGlow(1), 0);
    m.add(cbox([0, 0.052, -0.216], [0.028, 0.056, 0.016], 0.008), rubber, 0);
    flankLine(m, 0.0, 0.16, 0.072, 0.027);
    slots(m, 0.19, 4, 0.022, 0.07, 0.03);
    pistolGrip(m);
    return { muzzle: sock([0, 0.07, 0.455]), foregrip: sock([0, -0.012, 0.2]) };
  },
};

/** The SMG trooper's: short, a long stick magazine with a lit strip, a vertical fore grip. */
const eliteSmg: PropDef = {
  tris: 1900,
  atlas: 384,
  build(m) {
    m.add(side([[-0.09, 0.018], [-0.09, 0.09], [-0.03, 0.108], [0.18, 0.1], [0.22, 0.07], [0.22, 0.028], [0.05, 0.018]], 0.046), body(), 0);
    m.add(cyl([0, 0.062, 0.2], [0, 0.062, 0.275], 0.02, 0.003), metal(), 0);
    slots(m, 0.225, 3, 0.016, 0.062, 0.028, 0.004);
    m.add(side([[0.05, 0.02], [0.095, 0.02], [0.108, -0.15], [0.065, -0.156]], 0.028), metal(), 0);
    flankLine(m, 0.07, 0.092, -0.07, 0.014, 1);
    m.paint(cbox([0, -0.08, 0.101], [0.007, 0.062, 0.008], 0.001), redGlow(1), 0.001);
    m.add(cone([0, 0.018, 0.165], [0, -0.062, 0.176], 0.015, 0.0125), grip, 0);
    m.add(cbox([0, 0.12, 0.04], [0.01, 0.014, 0.06], 0.005), darkSteel, 0);
    m.add(cbox([0, 0.126, 0.095], [0.006, 0.006, 0.005], 0.002), redGlow(1), 0);
    for (const x of [-0.018, 0.018]) m.add(tube(spline([[x, 0.07, -0.08], [x, 0.074, -0.17], [x * 1.1, 0.04, -0.21]], 10), 0.006), darkSteel, 0);
    m.add(cbox([0, 0.032, -0.214], [0.024, 0.046, 0.01], 0.005), rubber, 0);
    flankLine(m, -0.05, 0.12, 0.064, 0.024);
    pistolGrip(m);
    return { muzzle: sock([0, 0.062, 0.28]), foregrip: sock([0, -0.032, 0.17]) };
  },
};

/** The enemy FLAIL: a belt-fed light machine gun with a lit belt box and its belt in the open. */
const eliteFlail: PropDef = {
  tris: 3800,
  atlas: 512,
  build(m) {
    m.add(side([[-0.12, 0.0], [-0.12, 0.1], [-0.04, 0.122], [0.2, 0.122], [0.25, 0.1], [0.25, 0.012], [0.08, 0.0], [0.04, 0.026], [-0.07, 0.02]], 0.062), body(), 0);
    // Hinged top cover, humped.
    m.add(side([[-0.03, 0.12], [0.0, 0.156], [0.15, 0.156], [0.2, 0.12]], 0.054), metal(), 0);
    flankLine(m, 0.0, 0.17, 0.135, 0.027, 0.9);
    // Heavy perforated shroud and barrel.
    m.add(cut(at(frameZ([0, 0.066, 0.4], [0, 0, 1]), prism(ngon(8, 0.037, 0.037, Math.PI / 8), 0.32, 0.006)), cyl([0, 0.066, 0.2], [0, 0.066, 0.6], 0.022, 0.002)), metal(), 0);
    for (let i = 0; i < 7; i++) {
      m.cut(cbox([0, 0.066, 0.275 + i * 0.04], [0.05, 0.008, 0.009], 0.002), { detail: true, mat: rubber });
      m.cut(cbox([0, 0.066, 0.295 + i * 0.04], [0.008, 0.05, 0.009], 0.002), { detail: true, mat: rubber });
    }
    m.add(cyl([0, 0.066, 0.24], [0, 0.066, 0.76], 0.0155, 0.002), darkSteel, 0);
    m.add(cbox([0, 0.066, 0.79], [0.025, 0.025, 0.038], 0.01), metal(), 0);
    slots(m, 0.775, 3, 0.017, 0.066, 0.03, 0.005);
    // Carry handle and front post.
    m.add(tube(spline([[0, 0.14, 0.2], [0, 0.205, 0.24], [0, 0.205, 0.34], [0, 0.1, 0.39]], 14), 0.0095), darkSteel, 0);
    m.add(cbox([0, 0.115, 0.7], [0.006, 0.03, 0.008], 0.002), darkSteel, 0);
    // Fore grip block and folded bipod.
    m.add(side([[0.26, 0.04], [0.42, 0.04], [0.41, -0.012], [0.28, -0.012]], 0.05), grip, 0);
    for (const x of [-0.03, 0.03]) m.add(capsule([x, 0.022, 0.66], [x * 1.5, -0.01, 0.46], 0.0085), darkSteel, 0);
    // The box, slung under and to the left, a lit window in its face.
    m.add(cbox([0.058, -0.085, 0.07], [0.058, 0.082, 0.072], 0.016), body(), 0);
    m.add(cbox([0.058, -0.005, 0.07], [0.062, 0.01, 0.076], 0.005), metal(), 0);
    m.paint(cbox([0.116, -0.085, 0.07], [0.012, 0.046, 0.011], 0.001), redGlow(1), 0.001);
    m.paint(cbox([0.058, -0.085, 0.142], [0.04, 0.008, 0.012], 0.001), redGlow(0.9), 0.001);
    for (const y of [-0.14, -0.035]) m.add(hexBolt([0.118, y, 0.115], [1, 0, 0], 0.008, 0.006), steel, 0);
    // The belt: brass rounds climbing from the box mouth into the feed.
    const belt = spline([[0.075, 0.0, 0.07], [0.105, 0.06, 0.07], [0.082, 0.108, 0.072], [0.034, 0.105, 0.075]], 11);
    for (let i = 0; i < belt.length; i++) {
      const p = belt[i]!;
      m.add(cyl([p[0], p[1], p[2] - 0.032], [p[0], p[1], p[2] + 0.022], 0.0088, 0.002), brass, 0);
      m.add(cone([p[0], p[1], p[2] + 0.022], [p[0], p[1], p[2] + 0.045], 0.0075, 0.002), metal(), 0);
      m.add(cbox([p[0], p[1], p[2] - 0.01], [0.011, 0.0055, 0.007], 0.002), darkSteel, 0);
    }
    // Stock.
    m.add(side([[-0.12, 0.092], [-0.3, 0.086], [-0.32, -0.04], [-0.25, -0.048], [-0.2, 0.02], [-0.12, 0.018]], 0.044), body(), 0);
    m.cut(side([[-0.17, 0.062], [-0.25, 0.062], [-0.26, 0.02], [-0.2, 0.032]], 0.1), { detail: false });
    // Coolant stub where the line from his ribs joins.
    m.add(cyl([0.03, 0.05, -0.04], [0.065, 0.05, -0.04], 0.015, 0.004), metal(), 0);
    pistolGrip(m);
    return { muzzle: sock([0, 0.066, 0.835]), foregrip: sock([0, -0.01, 0.34]) };
  },
};

/** The Breacher's: a short fat auto-shotgun on a drum. */
const eliteShotgun: PropDef = {
  tris: 2800,
  atlas: 384,
  build(m) {
    m.add(side([[-0.1, 0.012], [-0.1, 0.108], [-0.02, 0.128], [0.2, 0.124], [0.24, 0.096], [0.24, 0.02], [0.06, 0.012]], 0.064), body(), 0);
    m.add(cyl([0, 0.088, 0.22], [0, 0.088, 0.54], 0.026, 0.004), darkSteel, 0);
    m.cut(cyl([0, 0.088, 0.48], [0, 0.088, 0.6], 0.015, 0.002), { mat: rubber });
    m.add(cyl([0, 0.04, 0.22], [0, 0.04, 0.46], 0.018, 0.003), metal(), 0);
    m.add(side([[0.22, 0.12], [0.46, 0.12], [0.5, 0.098], [0.22, 0.096]], 0.058), metal(), 0);
    slots(m, 0.25, 6, 0.038, 0.112, 0.035, 0.0055);
    m.add(cbox([0, 0.088, 0.53], [0.037, 0.037, 0.024], 0.012), metal(), 0);
    // Drum.
    m.add(at(frameZ([0, -0.062, 0.1], [1, 0, 0]), prism(ngon(10, 0.082, 0.082), 0.076, 0.012)), body(), 0);
    for (const s of [1, -1]) {
      m.add(cyl([s * 0.036, -0.062, 0.1], [s * 0.047, -0.062, 0.1], 0.034, 0.004), metal(), 0);
      m.paint(torus([s * 0.039, -0.062, 0.1], [1, 0, 0], 0.056, 0.0055), redGlow(0.9), 0.001);
    }
    m.add(cbox([0, 0.035, 0.34], [0.034, 0.028, 0.07], 0.012), grip, 0);
    m.cut(rows(cbox([0, 0.035, 0.29], [0.04, 0.04, 0.0022], 0.001), 2, 0.017, 7), { detail: true });
    m.add(side([[-0.1, 0.09], [-0.25, 0.07], [-0.27, -0.03], [-0.21, -0.04], [-0.17, 0.02], [-0.1, 0.02]], 0.04), body(), 0);
    m.add(cbox([0, 0.14, 0.06], [0.012, 0.012, 0.09], 0.005), darkSteel, 0);
    m.add(cbox([0, 0.15, 0.146], [0.007, 0.007, 0.004], 0.002), redGlow(1), 0);
    flankLine(m, -0.04, 0.17, 0.074, 0.033);
    pistolGrip(m);
    return { muzzle: sock([0, 0.088, 0.56]), foregrip: sock([0, 0.0, 0.34]) };
  },
};

/** The Heavy Gunner's gun without its barrels: motor, feed, cradle and handles. The barrels are `eliteMinigunBarrels`. */
const eliteMinigun: PropDef = {
  tris: 4200,
  atlas: 512,
  build(m) {
    const axis = 0.045;
    // The rear motor housing, red-lit.
    m.add(cbox([0, axis, -0.075], [0.075, 0.08, 0.1], 0.024), body(), 0);
    m.add(cyl([0, axis, -0.2], [0, axis, -0.17], 0.062, 0.008), metal(), 0);
    m.add(torus([0, axis, -0.2], [0, 0, 1], 0.04, 0.0075), redGlow(1), 0);
    flankLine(m, -0.14, -0.02, axis + 0.045, 0.074, 1);
    // Receiver.
    m.add(side([[0.0, -0.045], [0.0, 0.14], [0.06, 0.155], [0.22, 0.15], [0.27, 0.11], [0.27, -0.02], [0.2, -0.05]], 0.15, 0, 0.014), body(), 0);
    for (const s of [1, -1]) {
      m.add(cbox([s * 0.082, 0.05, 0.12], [0.014, 0.05, 0.085], 0.008), metal(), 0);
      for (const z of [0.05, 0.19]) m.add(hexBolt([s * 0.098, 0.07, z], [s, 0, 0], 0.012, 0.006), steel, 0);
      m.paint(cbox([s * 0.097, 0.034, 0.12], [0.012, 0.0055, 0.052], 0.001), redGlow(1), 0.001);
    }
    // Barrel root collar the cluster turns in.
    m.add(cut(cyl([0, axis, 0.26], [0, axis, 0.36], 0.098, 0.012), cyl([0, axis, 0.33], [0, axis, 0.4], 0.082, 0.003)), metal(), 0);
    m.add(torus([0, axis, 0.285], [0, 0, 1], 0.099, 0.008), darkSteel, 0);
    // Feed block on the outer (right) flank, where the belt comes in.
    m.add(cbox([-0.108, 0.004, 0.09], [0.035, 0.052, 0.06], 0.012), metal(), 0);
    for (let i = 0; i < 4; i++) m.add(cyl([-0.145, 0.03 - i * 0.017, 0.05], [-0.145, 0.03 - i * 0.017, 0.12], 0.0082, 0.0015), brass, 0);
    // Top carry handle (the off hand): a bar on two posts over the receiver.
    m.add(tube(spline([[0, 0.14, 0.015], [0, 0.205, 0.04], [0, 0.212, 0.12], [0, 0.205, 0.2], [0, 0.14, 0.225]], 24), 0.0155), darkSteel, 0);
    m.add(cyl([0, 0.212, 0.07], [0, 0.212, 0.17], 0.021, 0.006), grip, 0);
    // Under-slung ammunition guide and the rear spade grip.
    m.add(side([[0.04, -0.045], [0.18, -0.05], [0.16, -0.1], [0.06, -0.095]], 0.09), metal(), 0);
    m.add(tube(spline([[0, 0.12, -0.16], [0, 0.13, -0.25], [0, 0.0, -0.25], [0, -0.02, -0.16]], 18), 0.014), darkSteel, 0);
    pistolGrip(m);
    return { muzzle: sock([0, axis, 1.34]), foregrip: sock([0, 0.212, 0.12]), barrels: sock([0, axis, 0.3]), feed: sock([-0.15, 0.0, 0.09]) };
  },
};

/** The minigun's six long barrels on their spindle, clamped three times: about the Z axis, root at the origin. */
const eliteMinigunBarrels: PropDef = {
  tris: 2600,
  atlas: 256,
  voxelScale: 0.6,
  build(m) {
    const len = 1.04;
    m.add(cyl([0, 0, -0.02], [0, 0, len - 0.06], 0.022, 0.003), darkSteel, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 0.054, y = Math.sin(a) * 0.054;
      m.add(cyl([x, y, 0.0], [x, y, len], 0.0175, 0.002), i % 2 ? darkSteel : metal(), 0);
      m.cut(cyl([x, y, len - 0.03], [x, y, len + 0.02], 0.0105, 0.001), { mat: rubber });
    }
    for (const [z, w] of [[0.05, 0.034], [0.5, 0.026], [len - 0.09, 0.036]] as const) {
      m.add(cut(cyl([0, 0, z], [0, 0, z + w], 0.084, 0.006), cyl([0, 0, z - 0.05], [0, 0, z + w + 0.05], 0.026, 0.001)), metal(), 0);
      // Cut the clamp between barrels, so the ring reads as machined and its turning shows.
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) / 6) * Math.PI * 2;
        m.cut(cyl([Math.cos(a) * 0.088, Math.sin(a) * 0.088, z - 0.02], [Math.cos(a) * 0.088, Math.sin(a) * 0.088, z + w + 0.02], 0.019, 0.002), { mat: darkSteel });
      }
    }
    // A single red witness mark on one clamp: the eye catches it going round.
    m.add(cbox([0.082, 0, len - 0.072], [0.006, 0.01, 0.016], 0.002), redGlow(1), 0);
    m.add(cbox([0.082, 0, 0.067], [0.006, 0.01, 0.015], 0.002), redGlow(1), 0);
    return {};
  },
};

/** Tactical launcher: an eight-sided tube, a ranging box lit red. */
const eliteLauncher: PropDef = {
  tris: 2800,
  atlas: 384,
  build(m) {
    const oct = ngon(8, 0.082, 0.082, Math.PI / 8);
    m.add(cut(at(frameZ([0, 0.11, 0.06], [0, 0, 1]), prism(oct, 1.08, 0.012)), cyl([0, 0.11, 0.4], [0, 0.11, 0.8], 0.058, 0.002)), body(), 0);
    m.add(cut(at(frameZ([0, 0.11, 0.6], [0, 0, 1]), prism(ngon(8, 0.1, 0.1, Math.PI / 8), 0.08, 0.014)), cyl([0, 0.11, 0.4], [0, 0.11, 0.8], 0.062, 0.002)), metal(), 0);
    m.add(frustum([0, 0.11, -0.48], [0, 0.11, -0.64], 0.074, 0.104, 0.006), metal(), 0);
    m.cut(frustum([0, 0.11, -0.52], [0, 0.11, -0.7], 0.052, 0.092, 0.004), { mat: rubber });
    for (const z of [0.18, -0.24]) m.add(at(frameZ([0, 0.11, z], [0, 0, 1]), prism(ngon(8, 0.094, 0.094, Math.PI / 8), 0.045, 0.008)), metal(), 0);
    // The ranging box on the inner side.
    m.add(cbox([0.108, 0.15, 0.08], [0.03, 0.042, 0.08], 0.012), body(), 0);
    m.add(cyl([0.108, 0.158, 0.158], [0.108, 0.158, 0.172], 0.024, 0.003), metal(), 0);
    m.add(sphere([0.108, 0.158, 0.17], 0.014), redGlow(1), 0);
    flankLine(m, -0.18, 0.12, 0.11, 0.082, 0.9);
    m.add(sphere([0, 0.11, 0.54], 0.048), carbon(0.1, 0x2a0e0c), 0);
    m.add(cbox([0, 0.025, 0.02], [0.022, 0.026, 0.065], 0.008), metal(), 0);
    m.add(side([[0.26, 0.03], [0.31, 0.03], [0.3, -0.06], [0.265, -0.06]], 0.03), grip, 0);
    m.add(cbox([0, 0.02, -0.22], [0.05, 0.018, 0.07], 0.008), rubber, 0);
    pistolGrip(m);
    return { muzzle: sock([0, 0.11, 0.66]), foregrip: sock([0, -0.02, 0.285]) };
  },
};

/** The Marksman's: very long, a boxy many-lensed scope, a square brake. */
const eliteMarksman: PropDef = {
  tris: 2800,
  atlas: 384,
  build(m) {
    m.add(side([[-0.12, 0.018], [-0.12, 0.09], [0.0, 0.108], [0.24, 0.102], [0.28, 0.07], [0.26, 0.028], [0.08, 0.018]], 0.046), body(), 0);
    m.add(cyl([0, 0.072, 0.26], [0, 0.072, 1.08], 0.0135, 0.002), darkSteel, 0);
    m.add(at(frameZ([0, 0.072, 0.46], [0, 0, 1]), prism(ngon(6, 0.032, 0.032, 0), 0.4, 0.006)), metal(), 0);
    slots(m, 0.3, 11, 0.032, 0.072, 0.04, 0.0055);
    m.add(cbox([0, 0.072, 1.11], [0.03, 0.03, 0.06], 0.012), body(), 0);
    slots(m, 1.08, 4, 0.02, 0.072, 0.036, 0.006);
    // Scope: a faceted housing, a big front lens and two small ones stacked beside it.
    m.add(side([[-0.07, 0.128], [-0.05, 0.188], [0.2, 0.194], [0.28, 0.206], [0.28, 0.124], [0.2, 0.128]], 0.05), body(), 0);
    m.add(cyl([0, 0.164, 0.27], [0, 0.164, 0.3], 0.032, 0.004), metal(), 0);
    m.add(sphere([0, 0.164, 0.297], 0.017), redGlow(1), 0);
    for (const y of [0.178, 0.142]) {
      m.add(cyl([0.036, y, 0.2], [0.036, y, 0.28], 0.015, 0.003), metal(), 0);
      m.add(sphere([0.036, y, 0.28], 0.0075), redGlow(1), 0);
    }
    for (const z of [0.0, 0.14]) m.add(cbox([0, 0.115, z], [0.016, 0.02, 0.018], 0.005), darkSteel, 0);
    m.add(side([[-0.12, 0.086], [-0.2, 0.11], [-0.32, 0.098], [-0.34, -0.04], [-0.28, -0.05], [-0.2, 0.022], [-0.12, 0.022]], 0.04), body(), 0);
    m.cut(side([[-0.18, 0.058], [-0.28, 0.066], [-0.285, 0.012], [-0.23, 0.026]], 0.1));
    m.add(side([[0.02, 0.02], [0.065, 0.02], [0.058, -0.075], [0.02, -0.07]], 0.028), metal(), 0);
    for (const x of [0.05, -0.05]) m.add(cone([0, 0.04, 0.64], [x * 1.3, -0.15, 0.72], 0.0085, 0.005), darkSteel, 0);
    flankLine(m, -0.06, 0.2, 0.066, 0.024, 0.7);
    pistolGrip(m);
    return { muzzle: sock([0, 0.072, 1.175]), foregrip: sock([0, 0.03, 0.42]), laser: sock([0, 0.164, 0.31]) };
  },
};

/** The Bulwark's heavy sidearm. */
const eliteSidearm: PropDef = {
  tris: 1200,
  atlas: 256,
  build(m) {
    m.add(side([[-0.055, 0.026], [-0.055, 0.074], [-0.02, 0.086], [0.2, 0.082], [0.215, 0.06], [0.215, 0.028], [0.02, 0.022]], 0.04), body(), 0);
    m.add(side([[0.02, 0.024], [0.15, 0.028], [0.14, -0.002], [0.045, -0.004]], 0.032), metal(), 0);
    m.add(cyl([0, 0.055, 0.21], [0, 0.055, 0.232], 0.012, 0.002), darkSteel, 0);
    m.cut(rows(cbox([0, 0.072, -0.04], [0.026, 0.016, 0.002], 0.001), 2, 0.009, 5), { detail: true });
    flankLine(m, 0.04, 0.17, 0.056, 0.021, 1);
    m.add(cbox([0, 0.094, 0.18], [0.006, 0.009, 0.008], 0.002), redGlow(1), 0);
    pistolGrip(m);
    return { muzzle: sock([0, 0.055, 0.235]) };
  },
};

/** Pyrotech's thermal lance: a long ringed pipe, a lit igniter, a pressure bottle under. */
const eliteLance: PropDef = {
  tris: 2800,
  atlas: 384,
  build(m) {
    m.add(side([[-0.14, 0.014], [-0.14, 0.094], [-0.06, 0.112], [0.18, 0.108], [0.22, 0.078], [0.2, 0.018]], 0.062), body(), 0);
    m.add(cyl([0, 0.066, 0.2], [0, 0.066, 0.72], 0.022, 0.003), darkSteel, 0);
    for (let i = 0; i < 7; i++) m.add(torus([0, 0.066, 0.27 + i * 0.062], [0, 0, 1], 0.029, 0.0066), metal(), 0);
    m.add(frustum([0, 0.066, 0.7], [0, 0.066, 0.86], 0.027, 0.05, 0.003), metal(), 0);
    m.cut(frustum([0, 0.066, 0.78], [0, 0.066, 0.9], 0.016, 0.04, 0.002), { mat: rubber });
    // Igniter under the mouth.
    m.add(cyl([0, 0.016, 0.74], [0, 0.016, 0.85], 0.012, 0.003), darkSteel, 0);
    m.add(sphere([0, 0.016, 0.855], 0.014), redGlow(1), 0);
    // Bottle and its straps.
    m.add(cyl([0, -0.045, 0.03], [0, -0.045, 0.25], 0.046, 0.016), tankPaint(), 0);
    for (const z of [0.07, 0.2]) m.add(torus([0, -0.045, z], [0, 0, 1], 0.047, 0.0065), metal(), 0);
    m.paint(cyl([0, -0.045, 0.125], [0, -0.045, 0.15], 0.07, 0.001), redGlow(0.7), 0.001);
    m.add(side([[0.32, 0.04], [0.38, 0.04], [0.37, -0.05], [0.335, -0.05]], 0.03), grip, 0);
    m.add(tube(spline([[0, 0.03, -0.12], [0, -0.05, -0.22], [0.03, -0.17, -0.26]], 14), 0.017, { ribs: 100, ribDepth: 0.0025 }), rubber, 0);
    flankLine(m, -0.08, 0.15, 0.068, 0.032);
    pistolGrip(m);
    return { muzzle: sock([0, 0.066, 0.88]), foregrip: sock([0, -0.012, 0.35]), pilot: sock([0, 0.016, 0.86]) };
  },
};

/** The Advisor's: a slim suppressed carbine with a holo emitter. */
const eliteHunter: PropDef = {
  tris: 2200,
  atlas: 384,
  build(m) {
    m.add(side([[-0.09, 0.022], [-0.09, 0.082], [-0.03, 0.098], [0.17, 0.09], [0.22, 0.072], [0.22, 0.04], [0.08, 0.026]], 0.038), body(), 0);
    m.add(at(frameZ([0, 0.062, 0.37], [0, 0, 1]), prism(ngon(8, 0.026, 0.026, Math.PI / 8), 0.3, 0.007)), metal(), 0);
    for (let i = 0; i < 5; i++) m.add(torus([0, 0.062, 0.26 + i * 0.055], [0, 0, 1], 0.026, 0.0028), darkSteel, 0);
    m.add(cyl([0, 0.062, 0.51], [0, 0.062, 0.535], 0.013, 0.002), darkSteel, 0);
    m.add(side([[0.045, 0.028], [0.09, 0.028], [0.104, -0.088], [0.062, -0.095]], 0.024), metal(), 0);
    // Holo emitter: two prongs and a thin lit pane.
    m.add(cbox([0, 0.104, 0.02], [0.016, 0.008, 0.05], 0.004), darkSteel, 0);
    for (const x of [-0.013, 0.013]) m.add(cbox([x, 0.128, 0.05], [0.004, 0.022, 0.008], 0.002), darkSteel, 0);
    m.add(cbox([0, 0.136, 0.05], [0.01, 0.01, 0.0025], 0.001), redGlow(1), 0);
    for (const x of [-0.014, 0.014]) m.add(tube(spline([[x, 0.066, -0.08], [x, 0.07, -0.2], [x, 0.03, -0.225]], 10), 0.0055), darkSteel, 0);
    m.add(cbox([0, 0.02, -0.232], [0.02, 0.04, 0.01], 0.005), rubber, 0);
    m.add(cone([0, 0.022, 0.19], [0, -0.04, 0.2], 0.0135, 0.011), grip, 0);
    flankLine(m, -0.04, 0.14, 0.06, 0.02, 0.9);
    pistolGrip(m);
    return { muzzle: sock([0, 0.062, 0.54]), foregrip: sock([0, -0.018, 0.195]) };
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// The Bulwark's shield
// ---------------------------------------------------------------------------------------------------------------------

const S = ELITE_SHIELD;

/**
 * The centre slab, modelled with the handle at the origin and its face toward +Z: flat, with a raised keel, a viewing
 * slit lit red at his eyes, a firing window on his right (-X), bolted rails and hinge barrels. The wings hang on the
 * `hingeL` and `hingeR` sockets. Built to the game's hit surface (characters/elite/dims.ts).
 */
const eliteShield: PropDef = {
  tris: 3600,
  atlas: 512,
  voxelScale: 1.1,
  build(m) {
    const cx = -S.gripX, cy = -S.gripRise, cz = S.gripForward;
    const w = S.centreHalf, top = S.height / 2, bot = -S.height / 2;
    // Matte to the bone: a big flat face with any shine throws the player's torch straight back and reads white.
    const face: Mat = { ...carbon(0.14, 0x13161c), rough: 0.93, metal: 0, wear: 0.65 };
    const rim: Mat = { ...gunmetal(0.1), albedo: [0.15, 0.17, 0.2], rough: 0.72, metal: 0.3, wear: 0.75 };
    const chevron = { ...carbon(0.23, 0x70131b), rough: 0.93, metal: 0 };
    const T = S.thick;
    const P = S.port;
    // The slab, corners cut, the window let through it. Its back face sits on z = cz - T / 2.
    const slabShape = cut(
      at(frameE([cx, cy, cz - T / 2], 0, 0, 0), prism([[-w, bot + 0.1], [-w + 0.1, bot], [w - 0.1, bot], [w, bot + 0.1], [w, top - 0.12], [w - 0.12, top], [0.14, top], [0.07, top - 0.045], [-0.07, top - 0.045], [-0.14, top], [-w + 0.12, top], [-w, top - 0.12]], T, 0.014)),
      cbox([cx + (P.x0 + P.x1) / 2, cy + (P.y0 + P.y1) / 2, cz], [(P.x1 - P.x0) / 2, (P.y1 - P.y0) / 2, 0.2], 0.02),
    );
    m.add(slabShape, face, 0);
    const front = cz;
    // Spatter the flat paint first so the stain does not erase the relief on the face.
    m.paint(sphere([cx + 0.24, cy - 0.4, front], 0.2), { ...face, wear: 0, paint: (x, y, z, o) => bloodOn(o, x, y, z, 0.45) }, 0.08);
    // A frame round the window.
    for (const y of [P.y0 - 0.016, P.y1 + 0.016]) m.add(cbox([cx + (P.x0 + P.x1) / 2, cy + y, front - 0.004], [(P.x1 - P.x0) / 2 + 0.028, 0.017, 0.018], 0.008), rim, 0);
    for (const x of [P.x0 - 0.016, P.x1 + 0.016]) m.add(cbox([cx + x, cy + (P.y0 + P.y1) / 2, front - 0.004], [0.017, (P.y1 - P.y0) / 2, 0.018], 0.008), rim, 0);
    // The keel, left of centre of the window, and side rails.
    m.add(cbox([cx, cy - 0.1, front - 0.006], [0.036, top - 0.18, 0.028], 0.02), rim, 0);
    for (const s of [1, -1]) {
      m.add(cbox([cx + s * (w - 0.032), cy - 0.01, front - 0.008], [0.026, top - 0.14, 0.018], 0.009), rim, 0);
      m.add(at(frameE([cx + s * w * 0.5, cy + bot + 0.045, front - 0.006], 0, 0, 0), cbox([0, 0, 0], [w * 0.44, 0.04, 0.022], 0.014)), rim, 0);
      m.add(at(frameE([cx + s * w * 0.55, cy + top - 0.055, front - 0.006], 0, 0, s * -0.09), cbox([0, 0, 0], [w * 0.28, 0.022, 0.018], 0.008)), rim, 0);
      // Raised chevrons across the lower face: they point up to the keel.
      for (const y of [-0.22, -0.44]) {
        m.add(at(frameE([cx + s * w * 0.355, cy + y, front - 0.002], 0, 0, s * -0.24), cbox([0, 0, 0], [w * 0.28, 0.041, 0.016], 0.009)), chevron, 0);
      }
      // A thin vertical red line each side, the right one kept under the window.
      const lx = cx + s * w * 0.72;
      const ly = s > 0 ? -0.04 : P.y0 - 0.19, half = s > 0 ? 0.2 : 0.11;
      m.cut(cbox([lx, cy + ly, front], [0.012, half, 0.01], 0.002), { mat: darkSteel });
      m.add(cbox([lx, cy + ly, front - 0.009], [0.0065, half - 0.015, 0.005], 0.0015), redGlow(0.85), 0);
      for (const y of [bot + 0.12, -0.3, 0.3, top - 0.14]) {
        const bx = cx + s * (w - 0.08);
        if (s > 0 || y < P.y0 - 0.06 || y > P.y1 + 0.06) m.add(hexBolt([bx, cy + y, front + 0.004], [0, 0, 1], 0.017, 0.009), steel, 0);
      }
    }
    // The viewing slit: a hooded recess with a red-lit core, at his eye height.
    const sy = cy + S.slitHeight;
    m.cut(cbox([cx, sy, front], [0.22, 0.026, 0.035], 0.006), { mat: rubber });
    m.add(cbox([cx, sy, front - 0.028], [0.205, 0.011, 0.01], 0.004), redGlow(0.9), 0);
    m.add(at(frameE([cx, sy + 0.044, front + 0.008], 0.5, 0, 0), cbox([0, 0, 0], [0.24, 0.012, 0.034], 0.007)), rim, 0);
    m.add(cbox([cx, sy - 0.04, front], [0.235, 0.012, 0.016], 0.006), rim, 0);
    // Behind: the grip, its brackets to the slab, a forearm cradle and two struts.
    m.add(capsule([0, -0.09, 0], [0, 0.09, 0], 0.019), grip, 0);
    for (const y of [-0.12, 0.12]) m.add(capsule([0, y * 0.75, 0], [cx * 0.25, y, cz - T], 0.016), darkSteel, 0);
    m.add(cbox([cx * 0.7, -0.2, cz - T - 0.03], [0.06, 0.1, 0.03], 0.012), leather(0x14151a), 0);
    for (const y of [-0.44, 0.16]) m.add(cbox([cx, cy + y, cz - T - 0.014], [w - 0.08, 0.03, 0.018], 0.009), rim, 0);
    // Hinge barrels down both side edges.
    for (const s of [1, -1]) {
      for (const [y0, y1] of [[-0.52, -0.3], [-0.1, 0.1], [0.32, 0.52]] as const) m.add(cyl([cx + s * w, cy + y0, front - T / 2], [cx + s * w, cy + y1, front - T / 2], 0.028, 0.006), rim, 0);
    }
    return {
      hingeL: sock([cx + w, cy, front - T / 2]),
      hingeR: sock([cx - w, cy, front - T / 2]),
      centre: sock([cx, cy, front]),
    };
  },
};

/** One side wing, hinge line at the origin, lying flat toward +X. The runtime mirrors it for the other side. */
const eliteShieldWing: PropDef = {
  tris: 1400,
  atlas: 384,
  voxelScale: 1.1,
  build(m) {
    const top = S.height / 2 - 0.06, bot = -S.height / 2 + 0.04;
    const w = S.wingWidth;
    const face: Mat = { ...carbon(0.16, 0x13161c), rough: 0.93, metal: 0, wear: 0.65 };
    const rim: Mat = { ...gunmetal(0.1), albedo: [0.15, 0.17, 0.2], rough: 0.72, metal: 0.3, wear: 0.75 };
    m.add(prism([[0.03, bot], [w - 0.12, bot], [w, bot + 0.16], [w, top - 0.2], [w - 0.17, top], [0.03, top - 0.02]], S.thick * 0.8, 0.012), face, 0);
    m.add(cbox([w - 0.028, (bot + top) / 2 - 0.03, 0.018], [0.022, (top - bot) / 2 - 0.18, 0.015], 0.008), rim, 0);
    m.add(cbox([w * 0.44, bot + 0.042, 0.018], [w * 0.38, 0.038, 0.018], 0.012), rim, 0);
    for (const y of [-0.3, 0.02, 0.32]) m.add(at(frameE([w * 0.48, y, 0.022], 0, 0, -0.24), cbox([0, 0, 0], [w * 0.36, 0.019, 0.014], 0.008)), face, 0);
    m.cut(cbox([w * 0.66, -0.1, 0.018], [0.012, 0.17, 0.008], 0.002), { mat: darkSteel });
    m.add(cbox([w * 0.66, -0.1, 0.01], [0.006, 0.155, 0.005], 0.0015), redGlow(0.85), 0);
    for (const y of [bot + 0.15, -0.16, 0.18, top - 0.2]) m.add(hexBolt([w - 0.085, y, 0.024], [0, 0, 1], 0.015, 0.008), steel, 0);
    for (const [y0, y1] of [[-0.3, -0.1], [0.1, 0.32]] as const) m.add(cyl([0, y0, 0], [0, y1, 0], 0.028, 0.006), rim, 0);
    m.add(cbox([w * 0.4, -0.18, -0.032], [w * 0.3, 0.026, 0.015], 0.008), rim, 0);
    return {};
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// Back packs
// ---------------------------------------------------------------------------------------------------------------------

/** The Heavy Gunner's ammunition pack: an armoured magazine with a side drum, an outlet the belt runs from. */
const eliteDrum: PropDef = {
  tris: 3200,
  atlas: 512,
  voxelScale: 1,
  build(m) {
    const shell = carbon(0.2);
    m.add(cbox([0, 0.02, -0.02], [0.19, 0.215, 0.105], 0.045), shell, 0);
    m.add(cbox([0, 0.25, -0.03], [0.15, 0.03, 0.09], 0.016), gunmetal(0.15), 0);
    for (const x of [-0.1, 0.1]) m.add(tube(spline([[x - 0.05, 0.27, -0.03], [x - 0.04, 0.32, -0.03], [x + 0.04, 0.32, -0.03], [x + 0.05, 0.27, -0.03]], 14), 0.0125), darkSteel, 0);
    // The drum across the bottom.
    m.add(cyl([-0.2, -0.17, -0.05], [0.2, -0.17, -0.05], 0.1, 0.016), gunmetal(0.15), 0);
    for (const x of [-0.205, 0.205]) {
      m.add(cyl([x - 0.01, -0.17, -0.05], [x + 0.01, -0.17, -0.05], 0.06, 0.006), shell, 0);
      m.add(torus([x * 1.05, -0.17, -0.05], [1, 0, 0], 0.042, 0.0075), redGlow(0.9), 0);
    }
    // Rear face: a lit spine, vents, an armoured lid.
    m.add(cbox([0, 0.05, -0.135], [0.1, 0.14, 0.018], 0.01), gunmetal(0.12), 0);
    m.add(cbox([0.06, 0.06, -0.155], [0.0085, 0.1, 0.005], 0.0025), redGlow(1), 0);
    for (let i = 0; i < 5; i++) m.cut(cbox([-0.025, 0.14 - i * 0.034, -0.155], [0.045, 0.0085, 0.014], 0.003), { mat: rubber, detail: true });
    for (const [x, y] of [[-0.085, 0.17], [0.085, 0.17], [-0.085, -0.07], [0.085, -0.07]] as const) m.add(hexBolt([x, y, -0.155], [0, 0, -1], 0.014, 0.008), steel, 0);
    // The belt outlet on the right.
    m.add(cbox([-0.2, -0.05, 0.0], [0.045, 0.062, 0.072], 0.016), gunmetal(0.2), 0);
    m.cut(cbox([-0.25, -0.05, 0.0], [0.03, 0.034, 0.05], 0.004), { mat: rubber });
    // Twin exhaust stacks.
    for (const x of [-0.14, 0.14]) {
      m.add(cyl([x, 0.2, -0.08], [x, 0.34, -0.09], 0.028, 0.005), darkSteel, 0);
      m.cut(cyl([x, 0.31, -0.089], [x, 0.37, -0.092], 0.018, 0.002), { mat: rubber });
    }
    cable(m, [[0.16, 0.16, 0.0], [0.25, 0.1, 0.03], [0.24, -0.06, 0.04], [0.17, -0.12, 0.02]], 0, 0.018);
    bloodLine(m, [[-0.1, 0.22, 0.06], [-0.12, 0.28, 0.1], [-0.07, 0.3, 0.13]], 0, 0.016);
    return { outlet: sock([-0.25, -0.05, 0.0]) };
  },
};

/** Ordnance's armoured round pack: three tubes standing over the shoulder, a red vent in its face (the weak point). */
const eliteRocketPack: PropDef = {
  tris: 2800,
  atlas: 384,
  normalAtlas: 192,
  voxelScale: 1,
  build(m) {
    const frame = carbon(0.14);
    m.add(cbox([0, -0.08, -0.02], [0.22, 0.17, 0.072], 0.03), frame, 0);
    // Three guided missiles upright in the rack, the middle one highest: far over his head and wide of it, the shape that
    // says rocket man at range. Parallel, not fanned: spread out they read as fireworks.
    const skin: Mat = { albedo: [0.145, 0.165, 0.157], rough: 0.8, metal: 0.3, detail: 2, wear: 0.95, soft: 1 };
    const nose: Mat = { ...skin, albedo: [0.21, 0.24, 0.285], rough: 0.68, metal: 0.45 }, band: Mat = { ...skin, albedo: [0.24, 0.047, 0.035] };
    for (const [x, top] of [[-0.2, 0.79], [0, 0.87], [0.2, 0.79]] as const) {
      guidedMissile(m, [x, top, -0.02], -0.13, skin, nose, band, lensGlass);
      // Its clamp: a steel collar with a lug and a bolt.
      m.add(cyl([x, 0.115, -0.02], [x, 0.15, -0.02], 0.067, 0.005), gunmetal(0.12), 0);
      m.add(cbox([x, 0.1325, -0.09], [0.02, 0.0165, 0.012], 0.005), darkSteel, 0);
      m.add(hexBolt([x, 0.1325, -0.102], [0, 0, -1], 0.009, 0.006), steel, 0);
    }
    m.add(cbox([0, 0.1325, -0.02], [0.2, 0.013, 0.026], 0.006), darkSteel, 0);
    // The vent: where a round into him from behind sets the lot off.
    m.add(cbox([0, -0.11, -0.095], [0.1, 0.075, 0.016], 0.01), gunmetal(0.15), 0);
    for (let i = 0; i < 3; i++) m.add(cbox([0, -0.075 - i * 0.034, -0.112], [0.074, 0.0085, 0.005], 0.003), redGlow(1), 0);
    for (const x of [-0.14, 0.14]) for (const y of [-0.21, 0.05]) m.add(hexBolt([x, y, -0.095], [0, 0, -1], 0.012, 0.007), steel, 0);
    return {};
  },
};

/** The Pyrotech's twin tanks: fat, banded red, standing well apart over his shoulders with daylight beside his head. */
const eliteTanks: PropDef = {
  tris: 2800,
  atlas: 384,
  voxelScale: 1,
  build(m) {
    const paint = tankPaint();
    for (const s of [1, -1]) {
      const x = s * 0.29;
      m.add(capsule([x, -0.15, -0.02], [x, 0.54, -0.02], 0.122), paint, 0);
      for (const y of [-0.11, 0.24, 0.5]) m.add(cyl([x, y, -0.02], [x, y + 0.034, -0.02], 0.132, 0.007), gunmetal(0.12), 0);
      m.paint(cyl([x, 0.36, -0.02], [x, 0.4, -0.02], 0.19, 0.001), redGlow(0.55), 0.001);
      m.add(cyl([x, 0.66, -0.02], [x, 0.73, -0.02], 0.042, 0.007), darkSteel, 0);
      m.add(torus([x, 0.74, -0.02], [0, 1, 0], 0.04, 0.009), steel, 0);
      cable(m, [[x, -0.25, -0.02], [s * 0.3, -0.32, 0.03], [s * 0.22, -0.22, 0.09]], 0, 0.021, false);
      // Brackets in to the spine block.
      m.add(cbox([s * 0.14, 0.0, -0.02], [0.08, 0.03, 0.035], 0.012), gunmetal(0.15), 0);
      m.add(cbox([s * 0.14, 0.22, -0.02], [0.08, 0.026, 0.035], 0.011), gunmetal(0.15), 0);
    }
    m.add(cbox([0, 0.04, -0.02], [0.11, 0.24, 0.058], 0.02), carbon(0.1), 0);
    m.add(cbox([0, 0.07, -0.085], [0.0095, 0.13, 0.005], 0.0025), redGlow(1), 0);
    m.add(tube(spline([[-0.29, 0.72, -0.02], [-0.14, 0.82, -0.02], [0.14, 0.82, -0.02], [0.29, 0.72, -0.02]], 20), 0.022), gunmetal(0.1), 0);
    m.add(cyl([0, 0.82, -0.05], [0, 0.82, 0.05], 0.036, 0.007), steel, 0);
    return {};
  },
};

export const ELITE_PROPS: Record<string, PropDef> = {
  eliteCarbine, eliteSmg, eliteFlail, eliteShotgun, eliteMinigun, eliteMinigunBarrels, eliteLauncher, eliteMarksman, eliteSidearm,
  eliteLance, eliteHunter, eliteShield, eliteShieldWing, eliteDrum, eliteRocketPack, eliteTanks,
};
