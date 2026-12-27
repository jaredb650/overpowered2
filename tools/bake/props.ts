/**
 * Baked props. Authored with the grip at the origin, barrel along +Z and up along +Y, so every weapon mounts
 * on a hand socket the same way. `muzzle` and `foregrip` sockets tell the runtime where the shot leaves and
 * where the off hand goes.
 */
import { archetypeById, unitRigFor, type ArchetypeDef } from '../../src/characters/archetypes';
import type { Socket } from '../../src/characters/format';
import { Model, type Mat } from './model';
import {
  at, blend, capsule, cone, cut, cyl, ellipsoid, fbm, frameE, frustum, hexBolt, inter, rbox, rows, sphere, spline, torus, tube,
  type V3,
} from './sdf';
import { brute, gunner, gunnerHelmet, riotHelmet, rocketeerHelmet, trooper, trooperHelmet } from './archetypes/soldiers';
import { mpHelmet } from './archetypes/overtime';
import { ELITE_HELMETS } from './archetypes/elites';
import { ELITE_PROPS } from './eliteProps';
import { husk } from './archetypes/creatures';
import { blastHelmet, coveredHelmet, cyclopsHelmet, drumHelmet, facePlate, flashHelmet, heavyHelmet, leadCap, leadHelmet, medicHelmet, patrolCap, plainHelmet, runnerGoggles, smokeHood, spotterHelmet, vetBeret } from './archetypes/variants';
import { VARIANT_PROPS } from './variantProps';
import { buildBloaterCyst, buildButcherHook, CYST_AMBER } from './archetypes/sumpCreaturesA';
import { buildTitanHoistShackle, buildTitanStumpCables } from './archetypes/sumpCreaturesB';
import { headOnly, sideBlown, toHead, topBlown } from './parts/headWreck';
import { launcherRound } from './parts/ordnance';
import { B, Sk } from './parts/skeleton';
import { cloth, darkSteel, glass, glow, hazard, hexc, leather, paintedMetal, rubber, rust, scrapPaint, steel } from './parts/materials';

export interface PropDef {
  build(m: Model): Record<string, Socket>;
  tris: number;
  voxelScale?: number;
  scale?: number;
  atlas?: number;
  /** Normal map size, when smaller than the colour atlas (the Elites share one size budget). */
  normalAtlas?: number;
  accent?: readonly [number, number, number];
}

const sock = (pos: V3): Socket => ({ bone: 0, pos, rot: [0, 0, 0, 1] });
const gun = paintedMetal(0x181b20, 0.45, 1);
const gunLight = paintedMetal(0x2c3036, 0.5, 1);
const grip = leather(0x141414);

function vents(m: Model, z0: number, z1: number, y: number, x: number, n: number): void {
  const step = (z1 - z0) / n;
  m.cut(rows(rbox([0, y, z0], [x, 0.012, step * 0.26], 0.002), 2, step, n), { detail: true, mat: darkSteel });
}

function pistolGrip(m: Model, mat: Mat = grip): void {
  m.add(rbox([0, -0.02, -0.012], [0.017, 0.058, 0.024], 0.012), mat, 0);
  m.cut(rows(rbox([0, -0.06, 0.016], [0.02, 0.0018, 0.012], 0.001), 1, 0.012, 6), { detail: true });
}

const smg: PropDef = {
  tris: 2600,
  atlas: 512,
  build(m) {
    m.add(rbox([0, 0.052, 0.09], [0.024, 0.036, 0.16], 0.008), gun, 0);
    m.add(rbox([0, 0.09, 0.09], [0.012, 0.006, 0.13], 0.003), darkSteel, 0);
    m.cut(rows(rbox([0, 0.097, -0.03], [0.016, 0.0028, 0.0034], 0.001), 2, 0.012, 20), { detail: true });
    m.add(cyl([0, 0.056, 0.22], [0, 0.056, 0.4], 0.02, 0.003), gunLight, 0);
    vents(m, 0.25, 0.38, 0.056, 0.03, 8);
    m.add(cyl([0, 0.056, 0.39], [0, 0.056, 0.44], 0.013, 0.003), darkSteel, 0);
    pistolGrip(m);
    m.add(rbox([0, -0.06, 0.08], [0.015, 0.09, 0.024], 0.006), gunLight, 0);
    m.add(rbox([0, 0.006, 0.09], [0.012, 0.018, 0.04], 0.004), darkSteel, 0);
    m.add(rbox([0, 0.005, 0.25], [0.012, 0.012, 0.03], 0.005), gun, 0);
    m.add(cone([0, -0.005, 0.255], [0, -0.078, 0.265], 0.016, 0.013), grip, 0);
    m.add(tube(spline([[0.02, 0.06, -0.06], [0.02, 0.066, -0.16], [0.02, 0.05, -0.24]], 10), 0.0065), darkSteel, 0);
    m.add(tube(spline([[-0.02, 0.06, -0.06], [-0.02, 0.066, -0.16], [-0.02, 0.05, -0.24]], 10), 0.0065), darkSteel, 0);
    m.add(rbox([0, 0.04, -0.245], [0.026, 0.05, 0.012], 0.006), grip, 0);
    m.add(rbox([0, 0.104, 0.14], [0.013, 0.012, 0.03], 0.004), gunLight, 0);
    m.add(rbox([0.026, 0.05, 0.03], [0.002, 0.008, 0.05], 0.0015), glow([0.15, 0.85, 1], 1), 0, { detail: true });
    return { muzzle: sock([0, 0.056, 0.445]), foregrip: sock([0, -0.03, 0.258]) };
  },
};

const pistol: PropDef = {
  tris: 1400,
  atlas: 256,
  build(m) {
    m.add(rbox([0, 0.044, 0.07], [0.016, 0.02, 0.1], 0.005), gun, 0);
    m.cut(rows(rbox([0, 0.064, -0.02], [0.02, 0.008, 0.0016], 0.001), 2, 0.007, 6), { detail: true });
    m.add(rbox([0, 0.018, 0.07], [0.014, 0.011, 0.08], 0.004), darkSteel, 0);
    m.add(cyl([0, 0.046, 0.16], [0, 0.046, 0.18], 0.0095, 0.002), darkSteel, 0);
    pistolGrip(m);
    return { muzzle: sock([0, 0.046, 0.185]) };
  },
};

const shotgun: PropDef = {
  tris: 3000,
  atlas: 512,
  build(m) {
    const wood = leather(0x2a1f18);
    m.add(rbox([0, 0.058, 0.06], [0.026, 0.038, 0.12], 0.009), gun, 0);
    m.add(cyl([0, 0.076, 0.14], [0, 0.076, 0.62], 0.0185, 0.003), gunLight, 0);
    m.add(cyl([0, 0.036, 0.14], [0, 0.036, 0.56], 0.0165, 0.003), darkSteel, 0);
    m.add(cyl([0, 0.076, 0.6], [0, 0.076, 0.64], 0.024, 0.003), darkSteel, 0);
    m.add(rbox([0, 0.036, 0.31], [0.03, 0.03, 0.07], 0.012), wood, 0);
    m.cut(rows(rbox([0, 0.036, 0.25], [0.034, 0.034, 0.002], 0.001), 2, 0.012, 11), { detail: true });
    m.add(torus([0, 0.06, 0.54], [0, 0, 1], 0.03, 0.006), steel, 0);
    pistolGrip(m, wood);
    m.add(blend(0.02, rbox([0, 0.03, -0.11], [0.02, 0.03, 0.08], 0.01), rbox([0, 0.014, -0.23], [0.024, 0.056, 0.06], 0.02)), wood, 0);
    for (let i = 0; i < 5; i++) m.add(cyl([0.03, 0.03 + i * 0, -0.17 + i * 0.024], [0.04, 0.03, -0.17 + i * 0.024], 0.0096), hazard(0xb02010, 0xb02010), 0);
    return { muzzle: sock([0, 0.076, 0.645]), foregrip: sock([0, 0.005, 0.31]) };
  },
};

const minigun: PropDef = {
  tris: 5200,
  atlas: 512,
  build(m) {
    // The Brute's magenta, not red: red is the Bureau's (docs/proposals/mission-2-plan.md, section 4).
    const red = glow(hexc(0xff2ab4), 1);
    m.add(rbox([0, 0.04, 0.02], [0.07, 0.076, 0.19], 0.02), gun, 0);
    m.add(cyl([0, 0.04, 0.2], [0, 0.04, 0.33], 0.082, 0.01), gunLight, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 0.046, y = 0.04 + Math.sin(a) * 0.046;
      m.add(cyl([x, y, 0.3], [x, y, 0.92], 0.0145, 0.002), darkSteel, 0);
      m.cut(cyl([x, y, 0.9], [x, y, 0.95], 0.008, 0.001), { mat: rubber });
    }
    for (const z of [0.56, 0.86]) m.add(cyl([0, 0.04, z], [0, 0.04, z + 0.03], 0.074, 0.006), gunLight, 0);
    m.add(cyl([0, 0.04, 0.33], [0, 0.04, 0.9], 0.018, 0.002), steel, 0);
    pistolGrip(m);
    m.add(tube(spline([[0, 0.11, -0.05], [0, 0.17, 0.05], [0, 0.17, 0.2], [0, 0.11, 0.3]], 12), 0.012), grip, 0);
    const drum = cyl([-0.14, 0.02, -0.06], [-0.14, 0.02, 0.14], 0.13, 0.012);
    m.add(drum, paintedMetal(0x3a1412, 0.5, 1), 0);
    m.add(rbox([-0.08, 0.02, 0.04], [0.03, 0.05, 0.08], 0.01), gun, 0);
    m.add(cyl([-0.14, 0.02, 0.14], [-0.14, 0.02, 0.155], 0.05), red, 0, { k: 0.002 });
    m.add(tube(spline([[-0.14, 0.15, 0.02], [-0.06, 0.18, 0.04], [0, 0.128, 0.14]], 18), 0.016, { ribs: 90, ribDepth: 0.004 }), steel, 0);
    return { muzzle: sock([0, 0.04, 0.93]), foregrip: sock([0, 0.17, 0.12]) };
  },
};

const launcher: PropDef = {
  tris: 3600,
  atlas: 512,
  build(m) {
    const tubeMat = paintedMetal(0x2e3d36, 0.55, 1);
    const teal = glow(hexc(0x10ffb0), 1);
    m.add(cut(cyl([0, 0.1, -0.5], [0, 0.1, 0.62], 0.072, 0.008), cyl([0, 0.1, 0.46], [0, 0.1, 0.7], 0.058, 0.002), 0.004), tubeMat, 0);
    m.add(frustum([0, 0.1, -0.52], [0, 0.1, -0.68], 0.066, 0.1, 0.006), darkSteel, 0);
    m.cut(frustum([0, 0.1, -0.56], [0, 0.1, -0.72], 0.05, 0.09, 0.004), { mat: rubber });
    m.add(cyl([0, 0.1, 0.56], [0, 0.1, 0.64], 0.082, 0.008), darkSteel, 0);
    m.add(cyl([0, 0.1, 0.1], [0, 0.1, 0.14], 0.082, 0.006), darkSteel, 0);
    m.add(cyl([0, 0.1, -0.3], [0, 0.1, -0.26], 0.082, 0.006), darkSteel, 0);
    pistolGrip(m);
    m.add(rbox([0, 0.03, 0.02], [0.02, 0.03, 0.06], 0.008), gun, 0);
    m.add(rbox([0, 0.006, 0.28], [0.014, 0.05, 0.02], 0.008), grip, 0);
    m.add(rbox([0.084, 0.13, 0.08], [0.014, 0.024, 0.06], 0.006), gun, 0);
    m.add(cyl([0.084, 0.13, 0.14], [0.084, 0.13, 0.145], 0.018), teal, 0);
    m.add(sphere([0, 0.1, 0.5], 0.05), hazard(0xd8d8d0, 0x10a070, 0.03), 0);
    return { muzzle: sock([0, 0.1, 0.65]), foregrip: sock([0, -0.02, 0.28]) };
  },
};

const sniperRifle: PropDef = {
  tris: 3400,
  atlas: 512,
  build(m) {
    // The Sniper's violet, not red.
    const red = glow(hexc(0x9a5cff), 0.35);
    m.add(rbox([0, 0.06, 0.06], [0.021, 0.034, 0.17], 0.008), gun, 0);
    m.add(cyl([0, 0.066, 0.2], [0, 0.066, 1.02], 0.014, 0.002), darkSteel, 0);
    m.add(cyl([0, 0.066, 0.2], [0, 0.066, 0.62], 0.024, 0.004), gunLight, 0);
    vents(m, 0.24, 0.6, 0.066, 0.034, 16);
    m.add(cyl([0, 0.066, 0.98], [0, 0.066, 1.08], 0.024, 0.005), gun, 0);
    m.cut(rows(rbox([0, 0.066, 1.0], [0.03, 0.006, 0.006], 0.001), 2, 0.02, 4), { detail: true });
    pistolGrip(m);
    m.add(rbox([0, 0.0, 0.05], [0.012, 0.05, 0.02], 0.006), gunLight, 0);
    m.add(blend(0.02, rbox([0, 0.05, -0.16], [0.018, 0.03, 0.11], 0.012), rbox([0, 0.024, -0.3], [0.022, 0.066, 0.04], 0.016)), gun, 0);
    m.add(cyl([0, 0.14, -0.06], [0, 0.14, 0.26], 0.026, 0.004), darkSteel, 0);
    m.add(frustum([0, 0.14, 0.24], [0, 0.14, 0.32], 0.026, 0.038, 0.003), gun, 0);
    m.add(cyl([0, 0.14, 0.3], [0, 0.14, 0.325], 0.03, 0.002), red, 0);
    m.add(rbox([0, 0.104, 0.06], [0.012, 0.012, 0.03], 0.004), gun, 0);
    m.add(cone([0, 0.03, 0.6], [0.05, -0.16, 0.66], 0.008, 0.005), darkSteel, 0);
    m.add(cone([0, 0.03, 0.6], [-0.05, -0.16, 0.66], 0.008, 0.005), darkSteel, 0);
    return { muzzle: sock([0, 0.066, 1.085]), foregrip: sock([0, 0.03, 0.42]), laser: sock([0, 0.14, 0.33]) };
  },
};

/** The riot shield: `face` is its paint, `band` an optional stripe daubed across it. The Bailiffs carry it dark, the militia's Riot blue. */
const shieldOf = (face: Mat, band?: Mat): PropDef => ({
  tris: 2600,
  atlas: 512,
  build(m) {
    const blue = glow(hexc(0x2a6cff), 1);
    // Authored with the face toward +Z and the handle at the origin. About chin to shin on a soldier.
    const shell = cut(ellipsoid([0, 0.06, -0.26], [0.4, 0.74, 0.36]), ellipsoid([0, 0.06, -0.285], [0.4, 0.74, 0.36]));
    const trimmed = cut(cut(shell, rbox([0, 0.06, -0.55], [1, 1, 0.5], 0.002)), rbox([0, -0.68, 0.1], [0.6, 0.12, 0.6], 0.03));
    const clipped = cut(cut(trimmed, rbox([0.54, 0.06, 0], [0.24, 1, 0.6], 0.02)), rbox([-0.54, 0.06, 0], [0.24, 1, 0.6], 0.02));
    m.add(clipped, face, 0);
    m.add(rbox([0, 0.34, 0.08], [0.13, 0.04, 0.03], 0.012), glass, 0);
    m.add(rbox([0, 0.34, 0.095], [0.14, 0.05, 0.02], 0.012), darkSteel, 0, { detail: true });
    for (const x of [-0.19, 0.19]) m.add(rbox([x, -0.02, 0.07], [0.0055, 0.34, 0.012], 0.004), blue, 0);
    for (let i = 0; i < 4; i++) m.add(rbox([0, -0.34 + i * 0.13, 0.085], [0.12, 0.01, 0.01], 0.005), darkSteel, 0, { detail: true });
    m.add(rbox([0, 0, -0.02], [0.016, 0.1, 0.012], 0.006), grip, 0);
    m.add(rbox([0, 0.09, 0.02], [0.03, 0.012, 0.03], 0.006), gun, 0);
    m.add(rbox([0, -0.09, 0.02], [0.03, 0.012, 0.03], 0.006), gun, 0);
    if (band) m.paint(rbox([0, -0.2, 0.1], [0.5, 0.05, 0.2], 0.002), band, 0.004);
    return {};
  },
});
const riotShield = shieldOf(paintedMetal(0x20262e, 0.5, 1));
const militiaShield = shieldOf(scrapPaint(0x2b5cc4, 0.5), { albedo: hexc(0xe0b82c), rough: 0.6, metal: 0.1, detail: 2, wear: 0.6 });

/**
 * Curved Roman-scutum MP ballistic shield: cylindrical wrap-around arc, thick solid wall with generous
 * rear hand/forearm clearance (grip at [0,0,-0.018], inner wall at z = +0.090 at centerline so fingers
 * never poke through), raised bolted dark-steel perimeter rim, recessed curved ballistic glass viewport
 * with vertical guard bars, subtle central spine & bolted boss/umbo plate, and crisp curved white MP band.
 */
const mpShield: PropDef = {
  tris: 3400,
  atlas: 512,
  voxelScale: 0.85,
  build(m) {
    const CZ = -0.350;
    const R_OUT = 0.470;
    const R_IN = 0.440;
    const arcZ = (x: number, r = R_OUT) => CZ + Math.sqrt(Math.max(0.01, r * r - x * x));
    const face: Mat = {
      albedo: hexc(0x1f252e), rough: 0.44, metal: 0.24, detail: 2, wear: 0.35,
      paint: (x, y, z, o) => {
        const n = fbm(x * 10, y * 10, z * 10, 2);
        const f = 0.92 + n * 0.16;
        o.r *= f; o.g *= f; o.b *= f;
      },
    };
    const rimMat = darkSteel;
    const boltMat = steel;
    const whiteBand: Mat = {
      albedo: hexc(0xedf2f8), rough: 0.36, metal: 0.08, detail: 2, wear: 0.18,
      paint: (x, y, z, o) => {
        const f = 0.95 + fbm(x * 12, y * 12, z * 12, 2) * 0.10;
        o.r *= f; o.g *= f; o.b *= f;
      },
    };
    const stencilDark: Mat = { albedo: hexc(0x141920), rough: 0.45, metal: 0.12, detail: 2 };
    const visorGlass: Mat = { albedo: [0.025, 0.038, 0.055], rough: 0.06, metal: 0.72, detail: 2 };
    const padLeather = leather(0x16181d);
    const iceEdge = glow(hexc(0x76c4ff), 0.45);

    // Cylindrical hollow shell wrapped gracefully around +Z (30 mm solid wall).
    const hollow = cut(
      cyl([0, -0.72, CZ], [0, 0.76, CZ], R_OUT, 0.008),
      cyl([0, -0.76, CZ], [0, 0.80, CZ], R_IN, 0.004),
    );
    // Scutum silhouette: 0.60 m wide x 1.14 m tall, gracefully arched Roman crown & smooth rounded-arch base (no corner-step notch!).
    const bodyMask = inter(
      rbox([0, 0.03, 0.02], [0.300, 0.565, 0.30], 0.052),
      ellipsoid([0, 0.02, 0.02], [0.45, 0.68, 0.44]),
    );
    const baseShield = inter(hollow, bodyMask, 0.008);
    // Carve recessed ballistic viewport pocket on front face (y = +0.34).
    const vpCut = rbox([0, 0.335, 0.115], [0.140, 0.048, 0.052], 0.012);
    m.add(cut(baseShield, vpCut, 0.004), face, 0);

    // Raised curved dark-steel perimeter armor rim (bumper frame following exact cylinder arc).
    const rimShell = cut(
      cyl([0, -0.72, CZ], [0, 0.76, CZ], R_OUT + 0.011, 0.006),
      cyl([0, -0.76, CZ], [0, 0.80, CZ], R_IN - 0.006, 0.004),
    );
    const innerHole = inter(
      rbox([0, 0.03, 0.02], [0.270, 0.534, 0.36], 0.040),
      ellipsoid([0, 0.02, 0.02], [0.42, 0.648, 0.48]),
    );
    const rim = cut(inter(rimShell, bodyMask, 0.006), innerHole, 0.004);
    m.add(rim, rimMat, 0);

    // Curved armored glass viewport + bolted steel surround bezel + 2 vertical protective guard bars.
    const glassArc = inter(
      cut(cyl([0, 0.25, CZ], [0, 0.42, CZ], R_OUT - 0.007, 0.002), cyl([0, 0.24, CZ], [0, 0.43, CZ], R_IN + 0.003, 0.002)),
      rbox([0, 0.335, 0.08], [0.145, 0.050, 0.14], 0.010),
    );
    m.add(glassArc, visorGlass, 0);
    // Subtle slim LED slit along lower viewport edge (tactical inspection bar).
    m.paint(rbox([0, 0.296, 0.115], [0.11, 0.005, 0.04], 0.001), iceEdge, 0.001);
    const bezelArc = cut(
      inter(
        cut(cyl([0, 0.22, CZ], [0, 0.45, CZ], R_OUT + 0.013, 0.004), cyl([0, 0.21, CZ], [0, 0.46, CZ], R_OUT - 0.012, 0.002)),
        rbox([0, 0.335, 0.08], [0.168, 0.070, 0.16], 0.014),
      ),
      rbox([0, 0.335, 0.10], [0.132, 0.039, 0.16], 0.008),
      0.002,
    );
    m.add(bezelArc, rimMat, 0);
    // Two vertical protective viewport guard bars following arc depth.
    for (const gx of [-0.052, 0.052]) {
      const gz = arcZ(gx, R_OUT + 0.008);
      m.add(capsule([gx, 0.292, gz], [gx, 0.378, gz], 0.0065), rimMat, 0);
    }

    // Subtle Roman scutum central vertical spine rib + low-profile bolted umbo/boss strike plate!
    m.add(capsule([0, -0.46, arcZ(0, R_OUT + 0.004)], [0, 0.24, arcZ(0, R_OUT + 0.004)], 0.016), rimMat, 0);
    m.add(ellipsoid([0, 0.02, arcZ(0, R_OUT + 0.002)], [0.068, 0.092, 0.024]), rimMat, 0);
    for (const [bx, by] of [[-0.044, 0.062], [0.044, 0.062], [-0.044, -0.022], [0.044, -0.022]] as const) {
      const bz = arcZ(bx, R_OUT + 0.012);
      m.add(hexBolt([bx, by, bz], [bx / R_OUT, 0, (bz - CZ) / R_OUT], 0.0075, 0.008), boltMat, 0);
    }

    // Two curved horizontal reinforcing ribs below the viewport.
    for (const ry of [-0.21, 0.18]) {
      const ribPts = spline([-0.24, -0.14, 0, 0.14, 0.24].map(rx => [rx, ry, arcZ(rx, R_OUT + 0.005)] as V3), 16);
      m.add(tube(ribPts, 0.0095), rimMat, 0);
    }

    // Perimeter hex bolts hugging the exact curved surface.
    for (const by of [-0.40, -0.18, 0.04, 0.26, 0.46]) {
      for (const sx of [-1, 1]) {
        const bx = sx * 0.285;
        const bz = arcZ(bx, R_OUT + 0.011);
        m.add(hexBolt([bx, by, bz], [bx / R_OUT, 0, (bz - CZ) / R_OUT], 0.008, 0.007), boltMat, 0);
      }
    }
    for (const bx of [-0.18, -0.09, 0.09, 0.18]) {
      for (const by of [-0.505, 0.545]) {
        const bz = arcZ(bx, R_OUT + 0.011);
        m.add(hexBolt([bx, by, bz], [bx / R_OUT, 0, (bz - CZ) / R_OUT], 0.008, 0.007), boltMat, 0);
      }
    }

    // Crisp curved bright-white painted MP upper band + lower stripe + clean geometric 'MP' glyph!
    m.paint(rbox([0, 0.485, 0.04], [0.270, 0.056, 0.24], 0.002), whiteBand, 0.002);
    m.paint(rbox([0, -0.37, 0.04], [0.270, 0.026, 0.24], 0.002), whiteBand, 0.002);
    // In right-handed coords (+Y up, shield front facing +Z), viewer looking at front sees -X on LEFT and +X on RIGHT.
    const zBand = 0.105;
    // 'M' on viewer's LEFT (around x = -0.050)
    m.paint(rbox([-0.080, 0.485, zBand], [0.008, 0.036, 0.10], 0.001), stencilDark, 0.001);
    m.paint(rbox([-0.020, 0.485, zBand], [0.008, 0.036, 0.10], 0.001), stencilDark, 0.001);
    m.paint(at(frameE([-0.065, 0.494, zBand], 0, 0, 0.52), rbox([0, 0, 0], [0.007, 0.028, 0.10], 0.001)), stencilDark, 0.001);
    m.paint(at(frameE([-0.035, 0.494, zBand], 0, 0, -0.52), rbox([0, 0, 0], [0.007, 0.028, 0.10], 0.001)), stencilDark, 0.001);
    // 'P' on viewer's RIGHT (around x = +0.050, vertical stem at +0.026, loop extending to +0.074)
    m.paint(rbox([0.026, 0.485, zBand], [0.008, 0.036, 0.10], 0.001), stencilDark, 0.001);
    m.paint(rbox([0.052, 0.513, zBand], [0.028, 0.008, 0.10], 0.001), stencilDark, 0.001);
    m.paint(rbox([0.052, 0.485, zBand], [0.028, 0.008, 0.10], 0.001), stencilDark, 0.001);
    m.paint(rbox([0.074, 0.499, zBand], [0.008, 0.021, 0.10], 0.001), stencilDark, 0.001);

    // Back-side ergonomics (9+ cm clear behind inner arc at z = +0.090): vertical handle at [0,0,-0.018],
    // angled steel standoff brackets, curved padded leather forearm cradle & inner stiffening cross-bars.
    m.add(capsule([0, -0.088, -0.018], [0, 0.088, -0.018], 0.016), grip, 0);
    m.add(capsule([0, 0.090, -0.018], [0, 0.125, arcZ(0, R_IN + 0.006)], 0.013), gun, 0);
    m.add(capsule([0, -0.090, -0.018], [0, -0.125, arcZ(0, R_IN + 0.006)], 0.013), gun, 0);
    // Padded leather knuckle guard pad on inner wall behind grip.
    m.add(rbox([0, 0, arcZ(0, R_IN - 0.008)], [0.056, 0.115, 0.014], 0.006), padLeather, 0);
    // Curved forearm brace pad & cuff strap slightly outward along -X/lower.
    m.add(rbox([-0.145, -0.02, arcZ(-0.145, R_IN - 0.012)], [0.044, 0.115, 0.018], 0.008), padLeather, 0);
    const strapLoop = spline([
      [-0.145, 0.075, arcZ(-0.145, R_IN - 0.006)],
      [-0.145, 0.055, arcZ(-0.145, R_IN - 0.068)],
      [-0.145, -0.095, arcZ(-0.145, R_IN - 0.068)],
      [-0.145, -0.115, arcZ(-0.145, R_IN - 0.006)],
    ], 14);
    m.add(tube(strapLoop, 0.010), rubber, 0);
    // Two inner horizontal steel stiffening struts visible in Back 3/4 view.
    for (const iy of [-0.30, 0.16]) {
      const strutPts = spline([-0.23, -0.12, 0, 0.12, 0.23].map(ix => [ix, iy, arcZ(ix, R_IN - 0.006)] as V3), 14);
      m.add(tube(strutPts, 0.009), rimMat, 0);
    }

    return {};
  },
};

const blade: PropDef = {
  tris: 1400,
  atlas: 256,
  build(m) {
    const violet = glow(hexc(0xa040ff), 1);
    const edge: Mat = {
      albedo: [0.72, 0.74, 0.8], rough: 0.2, metal: 1, detail: 2, wear: 0,
      paint: (x, y, z, o) => {
        const n = fbm(x * 90, y * 90, z * 12, 3);
        o.rough += n * 0.1;
      },
    };
    pistolGrip(m, leather(0x18121c));
    m.add(rbox([0, 0.044, 0.012], [0.045, 0.012, 0.02], 0.006), darkSteel, 0);
    const b = blend(0.002, rbox([0, 0.34, 0.012], [0.0075, 0.3, 0.036], 0.002), cone([0, 0.6, 0.016], [0, 0.86, 0.055], 0.016, 0.002));
    m.add(cut(b, rbox([0, 0.36, 0.066], [0.02, 0.31, 0.016], 0.002), 0.002), edge, 0);
    m.add(rbox([0, 0.34, 0.002], [0.0086, 0.26, 0.0036], 0.001), violet, 0);
    return { tip: sock([0, 0.86, 0.055]) };
  },
};

const flamer: PropDef = {
  tris: 3000,
  atlas: 512,
  build(m) {
    const fire = glow(hexc(0xff8a20), 1);
    const brass: Mat = { albedo: [0.55, 0.38, 0.18], rough: 0.4, metal: 1, detail: 2, wear: 0.5 };
    m.add(cyl([0, 0.06, -0.14], [0, 0.06, 0.22], 0.034, 0.006), gun, 0);
    m.add(frustum([0, 0.06, 0.22], [0, 0.06, 0.5], 0.03, 0.018, 0.002), steel, 0);
    m.add(frustum([0, 0.06, 0.5], [0, 0.06, 0.62], 0.024, 0.042, 0.003), darkSteel, 0);
    m.cut(frustum([0, 0.06, 0.56], [0, 0.06, 0.66], 0.014, 0.034, 0.002), { mat: rubber });
    for (let i = 0; i < 6; i++) m.add(torus([0, 0.06, 0.26 + i * 0.04], [0, 0, 1], 0.03 - i * 0.002, 0.0032), brass, 0);
    m.add(cyl([0, 0.024, 0.6], [0, 0.024, 0.64], 0.007), fire, 0);
    pistolGrip(m);
    m.add(rbox([0, -0.024, 0.28], [0.014, 0.05, 0.02], 0.008), grip, 0);
    m.add(cyl([0.04, 0.1, 0.0], [0.04, 0.1, 0.18], 0.028, 0.006), hazard(0xc04810, 0x181818, 0.04), 0);
    m.add(tube(spline([[0, 0.02, -0.14], [0, -0.06, -0.24], [0.02, -0.18, -0.26]], 14), 0.012, { ribs: 120, ribDepth: 0.002 }), rubber, 0);
    return { muzzle: sock([0, 0.06, 0.64]), foregrip: sock([0, -0.05, 0.28]), pilot: sock([0, 0.024, 0.645]) };
  },
};

const wardenStaff: PropDef = {
  tris: 3000,
  atlas: 512,
  build(m) {
    const gold = glow(hexc(0xffe9a0), 1);
    const iron = paintedMetal(0x2a2622, 0.5, 1);
    // Staff runs along +Y through the fist. Socket handling rotates it to stand upright.
    m.add(cyl([0, -1.05, 0], [0, 0.95, 0], 0.016, 0.003), iron, 0);
    for (const y of [-0.3, 0.12, 0.5]) m.add(cyl([0, y, 0], [0, y + 0.05, 0], 0.024, 0.004), darkSteel, 0);
    m.add(cone([0, -1.05, 0], [0, -1.18, 0], 0.016, 0.003), steel, 0);
    m.add(torus([0, 1.08, 0], [0, 0, 1], 0.16, 0.014), iron, 0);
    m.add(sphere([0, 1.08, 0], 0.06), gold, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      m.add(cone([Math.cos(a) * 0.17, 1.08 + Math.sin(a) * 0.17, 0], [Math.cos(a) * 0.25, 1.08 + Math.sin(a) * 0.25, 0], 0.014, 0.002), iron, 0);
    }
    m.add(capsule([0, 0.95, 0], [0, 1.0, 0], 0.03), darkSteel, 0);
    return { emitter: sock([0, 1.08, 0]) };
  },
};

/** Backpack fuel tank for the bomber. Shootable, so it is a separate model that can vanish on detonation. */
const fuelTank: PropDef = {
  tris: 2600,
  atlas: 512,
  voxelScale: 1,
  build(m) {
    const yellow = hazard(0xe0b800, 0x141414, 0.11);
    m.add(capsule([0, -0.2, 0], [0, 0.32, 0], 0.17), yellow, 0);
    for (const y of [-0.16, 0.06, 0.28]) m.add(cyl([0, y, 0], [0, y + 0.03, 0], 0.178, 0.004), darkSteel, 0);
    m.add(cyl([0, 0.46, 0], [0, 0.54, 0], 0.05), steel, 0);
    m.add(hexBolt([0, 0.56, 0], [0, 1, 0], 0.036, 0.012), rust, 0);
    m.add(sphere([0.12, 0.18, 0.12], 0.02), glow(hexc(0xffd800), 1), 0);
    m.add(tube(spline([[0, 0.54, 0], [0.1, 0.6, 0.02], [0.2, 0.42, 0.06]], 12), 0.012, { ribs: 100, ribDepth: 0.002 }), rubber, 0);
    m.paint(rbox([0, 0.1, 0.17], [0.09, 0.05, 0.03], 0.002), { albedo: [0.05, 0.05, 0.05], rough: 0.5, detail: 2 });
    return {};
  },
};

/** Twin pressure bottles for the burner. */
const twinTanks: PropDef = {
  tris: 2800,
  atlas: 512,
  voxelScale: 1,
  build(m) {
    const paint = paintedMetal(0x8c2a10, 0.45, 1);
    for (const s of [1, -1]) {
      m.add(capsule([s * 0.1, -0.16, 0], [s * 0.1, 0.22, 0], 0.095), paint, 0);
      m.add(cyl([s * 0.1, 0.32, 0], [s * 0.1, 0.38, 0], 0.03), steel, 0);
      for (const y of [-0.1, 0.1]) m.add(cyl([s * 0.1, y, 0], [s * 0.1, y + 0.022, 0], 0.1, 0.003), darkSteel, 0);
    }
    m.add(rbox([0, 0.02, -0.02], [0.05, 0.24, 0.05], 0.012), darkSteel, 0);
    m.add(tube(spline([[-0.1, 0.38, 0], [0, 0.44, 0], [0.1, 0.38, 0]], 12), 0.012), steel, 0);
    m.add(cyl([0, 0.42, -0.02], [0, 0.42, 0.05], 0.024), glass, 0);
    return {};
  },
};

/** The rocketeer's pack: a canvas carrier with three spare rounds strapped in it, warheads up behind his shoulders. */
const rocketPack: PropDef = {
  tris: 3600,
  atlas: 512,
  voxelScale: 1,
  build(m) {
    const canvas = cloth(0x33342a, 0.6);
    const frame = paintedMetal(0x262b26, 0.6, 1);
    const web = cloth(0x1d1f18, 0.4);
    const z = -0.014;
    // The bag the tails stand in, its lip, and a pouch with a flap on the back.
    m.add(rbox([0, -0.2, -0.025], [0.2, 0.09, 0.07], 0.022), canvas, 0);
    m.add(rbox([0, -0.112, -0.025], [0.206, 0.011, 0.075], 0.008), web, 0);
    m.add(rbox([0, -0.215, -0.1], [0.115, 0.058, 0.022], 0.014), canvas, 0);
    m.add(rbox([0, -0.17, -0.106], [0.121, 0.022, 0.022], 0.01), canvas, 0);
    for (const s of [1, -1]) {
      m.add(rbox([s * 0.07, -0.185, -0.129], [0.0125, 0.045, 0.004], 0.003), web, 0);
      m.add(rbox([s * 0.07, -0.196, -0.133], [0.017, 0.011, 0.004], 0.003), steel, 0);
      // The frame: a rail up each side and a bar across his back.
      m.add(tube(spline([[s * 0.196, -0.24, 0.03], [s * 0.202, -0.05, 0.034], [s * 0.188, 0.07, 0.034], [s * 0.15, 0.09, 0.034]], 14), 0.0105), frame, 0);
    }
    m.add(rbox([0, 0.09, 0.034], [0.155, 0.011, 0.01], 0.005), frame, 0);
    m.add(rbox([0, -0.02, 0.036], [0.195, 0.02, 0.008], 0.004), frame, 0);
    for (const [x, top] of [[-0.142, 0.42], [0, 0.468], [0.142, 0.42]] as const) launcherRound(m, [x, top, z], -0.2);
    // One strap round all three motor tubes, with a buckle.
    m.add(rbox([0, 0.046, z - 0.037], [0.184, 0.0165, 0.0055], 0.004), web, 0);
    for (const s of [1, -1]) m.add(rbox([s * 0.184, 0.046, 0.0], [0.0055, 0.0165, 0.042], 0.004), web, 0);
    m.add(rbox([0.071, 0.046, z - 0.044], [0.024, 0.022, 0.006], 0.004), steel, 0);
    // His team light: one thin line on the pouch.
    m.add(rbox([0, -0.243, -0.1215], [0.06, 0.0045, 0.003], 0.002), glow(hexc(0x10ffb0), 0.8), 0);
    return {};
  },
};

/**
 * A soldier's helmet as its own model, so the helmet you see is the plate that gets shot off. Built where it sits on that
 * archetype's head, then moved so the head bone is the origin: it mounts on the `head` socket, which is that origin.
 */
function wornOnHead(archetype: string, build: (m: Model, sk: Sk, def: ArchetypeDef) => void): PropDef {
  return {
    tris: 2400,
    atlas: 512,
    // The body's own voxel, so the shell comes out exactly as it was when it was baked into him.
    voxelScale: 1,
    build(m) {
      const def = archetypeById(archetype);
      const sk = new Sk(unitRigFor(def));
      const on = new Model();
      build(on, sk, def);
      toHead(on.edits, sk, m);
      return {};
    },
  };
}

/**
 * A partial head wound's stand-in for the head (docs/proposals/partial-head-wounds.md): the archetype's own head, cut out of
 * the whole body so it matches him where it is whole, then wrecked. Mounted on the head bone where the helmet goes.
 */
function partialHead(archetype: string, body: (m: Model, sk: Sk, def: ArchetypeDef) => unknown, wreck: typeof sideBlown): PropDef {
  return {
    tris: 7000,
    atlas: 1024,
    voxelScale: 0.6,
    build(m) {
      const def = archetypeById(archetype);
      const sk = new Sk(unitRigFor(def));
      const whole = new Model();
      body(whole, sk, def);
      const on = new Model();
      const box = headOnly(whole.edits, sk, on.edits);
      wreck(on, sk, box, def);
      toHead(on.edits, sk, m);
      return {};
    },
  };
}

/** Broadcast field-reporter handheld microphone with royal-blue press flag cube and glowing ON-AIR tally ring. */
const pressMic: PropDef = {
  tris: 900,
  atlas: 256,
  build(m) {
    const body = paintedMetal(0x1b2028, 0.42, 0.85);
    const flagBlue = paintedMetal(0x1756cc, 0.35, 0.15);
    const badgeCyan = glow([0.24, 0.82, 1.0], 0.7);
    const onAirRed = glow([1.0, 0.18, 0.14], 1.1);
    const foam = rubber;
    // Handle aligned along +Y/+Z out of the gripping hand
    m.add(cyl([0, -0.06, 0.0], [0, 0.12, 0.04], 0.015, 0.004), body, 0);
    // Square broadcast mic flag (unmistakable news-reporter silhouette)
    m.add(rbox([0, 0.12, 0.04], [0.036, 0.036, 0.036], 0.006), flagBlue, 0);
    m.paint(rbox([0, 0.12, 0.04], [0.042, 0.014, 0.042], 0.002), badgeCyan, 0.001);
    // Foam windscreen capsule + subtle glowing red live-broadcast tally ring
    m.add(ellipsoid([0, 0.185, 0.055], [0.026, 0.042, 0.026]), foam, 0);
    m.add(cyl([0, 0.148, 0.046], [0, 0.156, 0.048], 0.02, 0.002), onAirRed, 0);
    return {};
  },
};

/**
 * The Hook Butcher's meat hook (docs/notes/sump-models.md 3.3). Rests on his `hookGrip` socket; in flight it leaves the hand, and
 * the chain from his `chainAnchor` to this prop's `chain` socket is drawn at run time.
 */
const butcherHook: PropDef = {
  tris: 700,
  atlas: 256,
  accent: hexc(0xff7a1a),
  build: buildButcherHook,
};

/**
 * One of the Vat Bloater's four brood cysts (docs/notes/sump-models.md 3.4), authored at 0.20 m radius and bulging along +Z.
 * Mounted on `cyst1..4`; scale it by that socket's radius over 0.20. Removed when the cyst pops: the crater is baked under it.
 */
const bloaterCyst: PropDef = {
  tris: 700,
  atlas: 256,
  accent: CYST_AMBER,
  build: buildBloaterCyst,
};

/**
 * What hangs out of the Damaged Titan's right arm where the cannon was (docs/notes/sump-models.md 4.2). Authored at the
 * Titan's modelling scale, hanging along -Y from the stump's face: mount it on the upper-arm bone at the elbow.
 */
const titanStumpCables: PropDef = {
  tris: 400,
  atlas: 256,
  accent: hexc(0xff5a1e),
  build: buildTitanStumpCables,
};

/**
 * The lifting yoke the rendering crane holds the Damaged Titan by (docs/notes/sump-models.md 4.2). Mounted on the Titan's
 * `back` socket; its own `hook` socket is where the crane's hook bears.
 */
const titanHoistShackle: PropDef = {
  tris: 600,
  atlas: 512,
  build: buildTitanHoistShackle,
};

export const PROPS: Record<string, PropDef> = {
  smg, pistol, shotgun, minigun, launcher, sniperRifle, riotShield, militiaShield, mpShield, blade, flamer, wardenStaff, fuelTank, twinTanks, rocketPack, pressMic,
  butcherHook, bloaterCyst, titanStumpCables, titanHoistShackle,
  trooperHelmet: wornOnHead('trooper', trooperHelmet),
  gunnerHelmet: wornOnHead('gunner', gunnerHelmet),
  rocketeerHelmet: wornOnHead('rocketeer', rocketeerHelmet),
  riotHelmet: wornOnHead('riot', riotHelmet),
  mpHelmet: wornOnHead('ot_mp', mpHelmet),
  trooperHeadPartialSide: partialHead('trooper', trooper, sideBlown),
  trooperHeadPartialTop: partialHead('trooper', trooper, topBlown),
  gunnerHeadPartialSide: partialHead('gunner', gunner, sideBlown),
  gunnerHeadPartialTop: partialHead('gunner', gunner, topBlown),
  huskHeadPartialSide: partialHead('husk', husk, sideBlown),
  huskHeadPartialTop: partialHead('husk', husk, topBlown),
  bruteHeadPartialSide: partialHead('brute', brute, sideBlown),
  bruteHeadPartialTop: partialHead('brute', brute, topBlown),
  // The regular troops' subtypes (variantProps.ts, archetypes/variants.ts). Anything named `...Helmet` gets its own shards.
  ...VARIANT_PROPS,
  patrolCap: { ...wornOnHead('trooper', patrolCap), tris: 1400, atlas: 256, voxelScale: 0.75 },
  vetBeret: { ...wornOnHead('trooper', vetBeret), tris: 1400, atlas: 256, voxelScale: 0.75 },
  runnerGoggles: { ...wornOnHead('trooper', runnerGoggles), tris: 1400, atlas: 256, voxelScale: 0.75 },
  leadCap: { ...wornOnHead('trooper', leadCap), tris: 2400, atlas: 384, voxelScale: 0.7 },
  leadHelmet: { ...wornOnHead('trooper', leadHelmet), tris: 3000, atlas: 384 },
  medicHelmet: { ...wornOnHead('trooper', medicHelmet), tris: 2800, atlas: 384 },
  cyclopsHelmet: { ...wornOnHead('heavySniperBody', cyclopsHelmet), tris: 4200, atlas: 512 },
  spotterHelmet: { ...wornOnHead('spotterBody', spotterHelmet), tris: 3600, atlas: 512 },
  plainHelmet: wornOnHead('trooper', plainHelmet),
  coveredHelmet: wornOnHead('trooper', coveredHelmet),
  heavyHelmet: wornOnHead('trooper', heavyHelmet),
  drumHelmet: wornOnHead('gunner', drumHelmet),
  facePlate: { ...wornOnHead('gunnerLight', facePlate), tris: 1800, voxelScale: 0.8 },
  blastHelmet: wornOnHead('rocketeer', blastHelmet),
  flashHelmet: wornOnHead('rocketeer', flashHelmet),
  smokeHood: { ...wornOnHead('rocketeer', smokeHood), tris: 2800 },
  // The Elite Troops (eliteProps.ts, archetypes/elites.ts).
  ...ELITE_PROPS,
  ...Object.fromEntries(Object.entries(ELITE_HELMETS).map(([id, [archetype, build]]) => [id, { ...wornOnHead(archetype, build), tris: 3200, atlas: 384 }])),
};

