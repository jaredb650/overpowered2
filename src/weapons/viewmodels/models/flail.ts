/** The Flail. The same assembly dresses the first-person rig and Procurement's turntable. */
import type { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, slot, slotRow } from '../kit/shapes';
import { hexX, knurl, rivet, screwX, screwY } from '../kit/details';
import type { ModLook, ViewDef } from '../def';
import { HANDS } from '../poses';
import { OPTIC_GLOWS, acog, acogShade, holoSight, redDot } from './optics';
import { LASER_GLOW, RIFLE_LAM_RANGE, lamSocket, weaponLam } from './laser';
import { bakeModAo } from './modAo';
import { BORE, DARK, IRONS, MUZZLE, MUZZLE_HEAVY, NICKEL, PAINT, POST, STEEL, flailFront } from './flailDesign';
import { BELT_PATH, CHARGE_TRAVEL, LINK_NAMES, WINDOW_LINKS, animateFlail } from './flailMotion';

const TOP = 0.078;
const HINGE = -0.165;
const LID = 0.231;
const RAIL = 0.098;
const FEED = -0.103;
const BOX_X = -0.016;

function receiver(m: Mesher): void {
  // A stepped casting with a low waist and a recess under the lid for the belt.
  m.use(DARK);
  m.side(poly([[0.124, 0.019], [0.124, 0.058], [0.102, 0.074], [0.06, 0.074],
    [0.053, 0.077], [-0.064, 0.077], [-0.069, 0.062], [-0.137, 0.062], [-0.143, 0.077],
    [-0.168, 0.077], [-0.193, 0.055], [-0.193, 0.016], [-0.157, 0.003],
    [-0.051, 0.003], [-0.033, 0.01], [0.102, 0.01]], 0.003), 0.049, { bevel: 0.003 });
  m.mirror(() => {
    // A flat stamped side with a shallow return and small domed fasteners.
    m.use(STEEL);
    m.at([0.0257, 0, 0], null, () => m.side(poly([
      [-0.057, 0.014], [-0.057, 0.062], [0.104, 0.062], [0.12, 0.053], [0.12, 0.019], [0.097, 0.014],
    ], 0.002), 0.004, { bevel: 0.0009, holes: [
      slot(-0.043, 0.032, 0.042, 0.032, 0.0045, 5),
    ] }));
    m.use(DARK);
    for (const y of [0.017, 0.059]) m.at([0.028, y, 0.02], null, () => m.box(0.003, 0.003, 0.144, 0.001));
    for (const z of [-0.05, 0.053, 0.107]) {
      for (const y of [0.024, 0.051]) m.at([0.0277, y, z], [0, Math.PI / 2, 0], () => rivet(m, 0.0029, DARK));
    }
    m.use(F.black);
    m.at([0.0249, 0.032, 0], null, () => m.box(0.001, 0.011, 0.098, 0));
    m.use(DARK);
    m.at([0.028, 0.035, 0.078], [0, Math.PI / 2, 0], () => m.cyl(0.009, 0.005, 16));
    m.at([0.031, 0.031, 0.088], [0.39, 0, 0], () => m.box(0.004, 0.007, 0.028, 0.001));
    screwX(m, 0.032, 0.035, 0.078, 1, 0.003);
    m.use(F.red);
    m.at([0.0278, 0.047, 0.087], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.0005, 8, 0));
    m.use(F.steelDark);
    m.at([0.024, 0, 0], null, () => m.side(poly([[-0.186, 0.02], [-0.184, 0.063], [-0.158, 0.075],
      [-0.137, 0.061], [-0.137, 0.02], [-0.153, 0.011]]), 0.008));
    hexX(m, 0.028, 0.029, -0.158, 1, 0.005, NICKEL);
    m.use(F.polymer);
    m.at([0.025, 0.034, FEED], null, () => m.side(rect(-0.029, -0.022, 0.029, 0.024, 0.007), 0.004, {
      holes: slotRow(-0.017, 0, 0.017, 0, 3, 0.016, 0.006, 1.24),
    }));
  });
  for (const side of [-1, 1]) {
    m.at([side * 0.0279, 0.051, -0.015], [0, side * Math.PI / 2, 0], () => m.decal('flail', 0.046, 0.007, PAINT));
    m.at([side * 0.0279, 0.0435, -0.015], [0, side * Math.PI / 2, 0], () => m.decal('serial', 0.043, 0.0045, 0x949591));
  }
  // Visible through the long cut on each face. Keep the slide behind the opening throughout its travel.
  m.part('slide', [0, 0.032, -0.01], () => {
    m.mirror(() => {
      m.use(NICKEL);
      m.at([0.0258, 0, -0.012], null, () => m.box(0.0016, 0.007, 0.052, 0.0005));
      m.use(DARK);
      m.at([0.0267, 0, -0.029], null, () => m.box(0.0005, 0.007, 0.012, 0));
    });
  });
  m.use(NICKEL);
  m.at([-0.004, 0.063, FEED], null, () => m.box(0.059, 0.003, 0.069, 0.001));
  m.use(F.black);
  for (const z of [-0.018, 0.016]) m.at([-0.004, 0.0645, FEED + z], null, () => m.box(0.05, 0.0008, 0.007, 0));
  m.use(DARK);
  for (const z of [-0.034, 0.034]) m.at([-0.006, 0.068, FEED + z], null, () => m.box(0.061, 0.011, 0.004, 0.001));
  m.at([0, 0.003, FEED], null, () => m.box(0.048, 0.012, 0.109, 0.002, 0.005));

  // The back edge is prominent in first person. Give the player a steel crosspin and a ribbed thumb pad.
  m.use(STEEL);
  m.at([0, 0.072, 0.094], null, () => m.box(0.048, 0.011, 0.048, 0.002, 0.004));
  m.use(DARK);
  m.at([0, 0.078, 0.092], null, () => m.box(0.02, 0.003, 0.032, 0.001));
  for (let i = 0; i < 6; i++) m.at([0, 0.08, 0.08 + 0.0045 * i], null, () => m.box(0.018, 0.002, 0.002, 0.0006));
  for (const x of [-0.017, 0.017]) screwY(m, x, 0.0775, 0.099, 0.0036, DARK);
  m.use(F.steelDark);
  m.at([0, 0.069, 0.113], [0, Math.PI / 2, 0], () => m.cyl(0.0045, 0.057, 14));
}

function lower(m: Mesher): void {
  // Fire control housing, the pistol grip, the guard.
  m.use(F.anodized);
  m.side(poly([[0.112, 0.006], [0.112, -0.004, 0.004], [0.094, -0.012, 0.004], [-0.048, -0.012, 0.003], [-0.052, 0.006]], 0.002), 0.038, { bevel: 0.0018 });
  const front = curve([[0.02, -0.002], [0.021, -0.024], [0.027, -0.042], [0.03, -0.06], [0.037, -0.08], [0.044, -0.1], [0.047, -0.116]], 4);
  const back = curve([[0.105, -0.116], [0.099, -0.082], [0.09, -0.048], [0.085, -0.022], [0.078, -0.002]], 4);
  m.use(F.polymerStipple);
  m.side([...front, [0.048, -0.122], [0.103, -0.122], ...back], 0.034, { bevel: 0.0045, smooth: 50 });
  m.use(F.polymer);
  m.at([0, -0.1245, 0.076], null, () => m.box(0.034, 0.005, 0.058, 0.0013, 0.003));
  m.use(F.anodized);
  const guardOut = poly([[-0.04, -0.0105], [-0.044, -0.034, 0.006], [-0.026, -0.047, 0.008], [0.03, -0.047, 0.008], [0.052, -0.016, 0.004], [0.052, -0.0105]], 0.002);
  const guardIn = poly([[-0.036, -0.0125], [-0.039, -0.033, 0.005], [-0.024, -0.0435, 0.005], [0.027, -0.0435, 0.005], [0.047, -0.0155, 0.003], [0.047, -0.0125]], 0.002);
  m.side(guardOut, 0.013, { bevel: 0.0009, holes: [guardIn] });
  m.mirror(() => {
    m.use(F.leatherGrey);
    m.at([0.017, 0, 0], null, () => m.side(poly([[0.037, -0.026], [0.071, -0.026],
      [0.093, -0.108], [0.056, -0.108]], 0.007), 0.003, { bevel: 0.001 }));
    for (let i = 0; i < 5; i++) {
      m.use(F.rubber);
      m.at([0.0186, -0.046 - i * 0.011, 0.049 + i * 0.003], [0.28, 0, 0], () => m.box(0.0015, 0.003, 0.018, 0));
    }
    hexX(m, 0.0185, -0.099, 0.08, 1, 0.0032);
  });
  m.part('trigger', [0, -0.0115, -0.002], () => {
    m.use(NICKEL);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009], [0.0038, -0.0225],
      [0.0005, -0.0235], [-0.0035, -0.0095]], 0.001), 0.0068, { bevel: 0.0007 });
  });
}

function stocks(m: Mesher): void {
  m.use(DARK);
  m.at([0, 0.041, 0.126], null, () => m.box(0.053, 0.06, 0.014, 0.003, 0.008));
  m.part('stockStd', [0, 0, 0], () => {
    // A continuous, slightly dished comb and rounded heel in oiled walnut.
    m.use({ ...F.walnut, color: 0x61412a, rough: 0.59, wear: 0.015 });
    m.side(poly([[0.124, 0.063], [0.177, 0.06], [0.205, 0.067], [0.334, 0.063],
      [0.355, 0.056], [0.35, -0.046], [0.324, -0.042], [0.272, -0.018], [0.223, 0.004],
      [0.19, 0.012], [0.124, 0.015]], 0.012), 0.044, { bevel: 0.009, smooth: 50 });
    m.use(DARK);
    m.at([0, 0.039, 0.14], null, () => m.box(0.047, 0.053, 0.02, 0.004, 0.007));
    m.mirror(() => screwX(m, 0.0235, 0.035, 0.14, 1, 0.004));
    m.use(F.rubber);
    m.side(poly([[0.348, 0.059], [0.361, 0.058], [0.356, -0.048], [0.343, -0.048]], 0.004), 0.046, { bevel: 0.003 });
    m.use(F.steelDark);
    m.at([0, -0.031, 0.306], [0.42, 0, 0], () => m.front(rect(-0.016, -0.012, 0.016, 0.004, 0.005),
      0.004, { holes: [rect(-0.0125, -0.009, 0.0125, 0.001, 0.003)], bevel: 0.0007 }));
  });
  m.part('stockEnh', [0, 0, 0], () => {
    // Folded steel frame with a leather cheek pad and two keepers.
    m.use(DARK);
    m.side(poly([[0.122, 0.065], [0.365, 0.065], [0.368, -0.042], [0.339, -0.042],
      [0.149, 0.01], [0.122, 0.016]], 0.006), 0.036, { bevel: 0.004, holes: [
      poly([[0.169, 0.043], [0.342, 0.043], [0.342, -0.022], [0.169, 0.024]], 0.006),
    ] });
    m.use(STEEL);
    m.at([0, 0.044, 0.145], null, () => m.box(0.05, 0.054, 0.036, 0.004));
    m.use({ ...F.leather, color: 0x48392a, wear: 0.018 });
    m.at([0, 0.071, 0.263], null, () => m.box(0.053, 0.036, 0.155, 0.009, 0.013));
    for (const z of [0.208, 0.317]) {
      m.use(F.webbing);
      m.at([0, 0.066, z], null, () => m.box(0.055, 0.049, 0.012, 0.004, 0.005));
    }
    m.mirror(() => {
      screwX(m, 0.025, 0.044, 0.145, 1, 0.006);
      for (const z of [0.208, 0.317]) screwX(m, 0.0275, 0.054, z, 1, 0.0034, NICKEL);
      m.use(STEEL);
      m.at([0.018, -0.006, 0.254], [0.264, 0, 0], () => m.box(0.003, 0.006, 0.184, 0.001));
      m.at([0.02, 0.017, 0.355], [0, Math.PI / 2, 0], () => m.pipe(0.009, 0.0065, 0.006, 16));
    });
    m.use(F.rubber);
    m.side(poly([[0.36, 0.077], [0.39, 0.079], [0.382, 0.017], [0.386, -0.049],
      [0.364, -0.049]], 0.005), 0.048, { bevel: 0.004 });
    m.mirror(() => {
      m.use(F.polymerGrey);
      for (let i = 0; i < 8; i++) m.at([0.024, -0.03 + i * 0.013, 0.375], null, () => m.box(0.002, 0.004, 0.012, 0.0006));
    });
  });
}

function cover(m: Mesher): ViewDef['mods'] {
  const looks: ViewDef['mods'] = {};
  m.part('cover', [0, TOP, HINGE], () => {
    m.use(DARK);
    m.side(poly([[0, 0], [0, 0.008], [0.019, 0.014], [0.197, 0.014],
      [LID, 0.008], [LID, -0.003], [0.115, -0.003], [0.1, 0.001], [0.027, 0.001]], 0.002), 0.055, { bevel: 0.002 });
    m.use(F.steelDark);
    m.at([0, 0.002, 0], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.064, 14));
    m.mirror(() => {
      m.use(STEEL);
      m.at([0.027, 0, 0], null, () => m.side(poly([[0.109, 0.001], [0.117, 0.011],
        [0.205, 0.011], [0.217, 0.001]], 0.001), 0.004, { bevel: 0.0008,
        holes: slotRow(0.135, 0.006, 0.188, 0.006, 4, 0.006, 0.004, 0) }));
      m.use(NICKEL);
      m.at([0.023, -0.004, 0.065], null, () => m.box(0.009, 0.002, 0.064, 0.0007));
      hexX(m, 0.032, 0.002, 0, 1, 0.0036, NICKEL);
    });
    // The open lid fills the upper half of the frame during the exchange.
    m.use(STEEL);
    m.at([0, -0.004, 0.159], null, () => m.top(rect(-0.019, -0.046, 0.019, 0.046, 0.006), 0.005, {
      holes: slotRow(-0.01, 0, 0.01, 0, 3, 0.062, 0.005),
    }));
    m.use(F.steelDark);
    m.at([0, -0.0005, 0.065], null, () => m.box(0.036, 0.0028, 0.048, 0.001));
    m.use(NICKEL);
    for (const z of [0.052, 0.075]) m.at([0, -0.003, z], [0, Math.PI / 2, 0], () => m.cyl(0.003, 0.033, 12));
    m.part('catch', [0, 0.003, LID - 0.007], () => {
      m.use(STEEL);
      m.box(0.06, 0.013, 0.015, 0.002, 0.003);
      m.use(F.rubber);
      for (let i = 0; i < 4; i++) m.at([0, 0.0067, -0.005 + i * 0.003], null, () => m.box(0.038, 0.0015, 0.001, 0));
      for (const x of [-0.023, 0.023]) m.at([x, 0, 0.0075], null, () => rivet(m, 0.003, NICKEL));
    });
    m.use(F.steelDark);
    m.at([0, 0.014, 0.115], null, () => m.box(0.016, 0.005, 0.188, 0.001));
    for (let i = 0; i < 17; i++) {
      m.at([0, 0.018, 0.026 + i * 0.011], null, () => m.box(0.022, 0.004, 0.0065, 0.0006));
    }
    m.part('latch', [-0.032, 0.008, LID - 0.01], () => {});
    m.part('irons', [0, RAIL - TOP, LID - 0.03], () => {
      m.use(DARK);
      m.box(0.03, 0.006, 0.015, 0.001);
      m.at([0, IRONS - RAIL, 0], null, () => {
        m.front(poly([[-0.014, -0.013], [-0.01, 0.003], [-0.005, 0.009], [0.005, 0.009],
          [0.01, 0.003], [0.014, -0.013]], 0.003), 0.006, { bevel: 0.0009, holes: [circle(0, 0, 0.006, 20)] });
        m.use({ ...F.white, color: 0xbebcae });
        m.mirror(() => m.at([0.0084, 0, 0.003], null, () => m.cyl(0.00075, 0.0005, 8, 0)));
      });
    });

    // Trim sits on the same moving lid as the shared optics. Each saddle follows its optic's footprint.
    const at = [0, RAIL - TOP, -0.027 - HINGE] as const;
    const trim = (look: ModLook, length: number, width: number): ModLook => {
      const name = look.part + 'Saddle';
      m.part(name, at, () => {
        m.use(STEEL);
        if (look.part === 'reddot') {
          m.at([0, 0.0345, 0.009], null, () => m.pipe(0.019, 0.017, 0.008, 24));
        } else if (look.part === 'holo') {
          m.at([0, 0, 0.008], null, () => m.front(poly([
            [-0.023, 0.029], [-0.023, 0.045], [-0.016, 0.054], [0.016, 0.054], [0.023, 0.045],
            [0.023, 0.029], [0.021, 0.029], [0.021, 0.044], [0.015, 0.052], [-0.015, 0.052],
            [-0.021, 0.044], [-0.021, 0.029],
          ], 0.0008), 0.015, { bevel: 0.0006 }));
        } else {
          m.at([0, 0.036, 0.057], null, () => m.pipe(0.0215, 0.0195, 0.006, 28));
        }
        m.mirror(() => {
          m.use(STEEL);
          m.at([width, 0, 0], null, () => m.side(poly([[-length, -0.003], [-length, 0.005],
            [-length + 0.008, 0.011], [length - 0.008, 0.011], [length, 0.006], [length, -0.003]],
          0.0015), 0.004, { bevel: 0.0009 }));
          screwX(m, width + 0.002, 0.003, length - 0.008, 1, 0.003);
        });
      });
      return { ...look, also: name, hides: 'post', relief: look.eye ? look.relief : 0.284,
        sight: [0, look.sight![1] + TOP, look.sight![2] + HINGE] };
    };
    looks.flailDot = trim(redDot(m, at), 0.023, 0.0165);
    looks.flailHolo = trim(holoSight(m, at), 0.035, 0.0175);
    looks.flailAcog = trim(acog(m, at), 0.039, 0.015);
  });
  return looks;
}

/** The pouch and wide case have a common mouth. The case gains capacity to the left. */
export const HARD_BOX = { w: 0.104, h: 0.12, d: 0.124, x: -0.012, z: -0.012 } as const;
export const POUCH = { w: 0.056, h: 0.116, d: 0.1 } as const;

function indicator(m: Mesher, name: string, x: number, z: number): void {
  m.use(F.black);
  m.at([x, -0.06, z], null, () => m.box(0.002, 0.076, 0.008, 0.0007));
  m.part(name, [x - 0.001, -0.095, z], () => {
    m.use({ ...F.brass, color: 0x95845c, metal: 0.55 });
    m.at([0, 0.035, 0], null, () => m.box(0.0008, 0.07, 0.003, 0));
  });
}

function pouch(m: Mesher): void {
  const { w, h, d } = POUCH;
  m.use({ ...F.fabric, color: 0x606242 });
  m.side(poly([[d / 2, -0.006], [d / 2 + 0.003, -0.086, 0.018], [0.042, -h, 0.014],
    [-0.035, -h, 0.014], [-d / 2 - 0.004, -0.092, 0.018], [-d / 2, -0.006]], 0.008), w, { bevel: 0.007 });
  m.use({ ...F.webbing, color: 0x45462b });
  for (const z of [-0.032, 0.032]) m.at([0, -0.064, z], null, () => m.box(w + 0.004, 0.109, 0.013, 0.0025, 0.006));
  m.use(DARK);
  m.at([0, -0.007, 0], null, () => m.box(w + 0.01, 0.014, d + 0.006, 0.002, 0.005));
  m.use({ ...F.fabric, color: 0x535634 });
  m.at([-0.029, -0.036, 0], null, () => m.side(poly([[-0.041, 0.021], [0.022, 0.021],
    [0.022, -0.011], [0.004, -0.023], [-0.029, -0.023], [-0.041, -0.012]], 0.004), 0.005));
  m.use({ ...F.webbing, color: 0x3d3d26 });
  m.at([-0.032, -0.033, -0.032], null, () => m.box(0.003, 0.046, 0.014, 0.001));
  m.at([-0.032, -0.035, -0.003], [0, -Math.PI / 2, 0], () => m.decal('cal556', 0.035, 0.006, PAINT));
  m.use({ ...F.fabric, color: 0x77765a });
  for (let i = 0; i < 8; i++) {
    for (const z of [-0.037, -0.027]) m.at([-0.0335, -0.016 - i * 0.005, z], null, () => m.box(0.0005, 0.003, 0.0008, 0));
  }
  m.use(NICKEL);
  m.at([-0.031, -0.061, -0.032], null, () => m.side(rect(-0.011, -0.011, 0.011, 0.011, 0.003), 0.004,
    { holes: [rect(-0.008, -0.007, 0.008, 0.007, 0.002)], bevel: 0.0007 }));
  indicator(m, 'countStd', -0.031, 0.032);
}

function hardBox(m: Mesher): void {
  const { w, h, d, x, z } = HARD_BOX;
  m.at([x, 0, z], null, () => {
    m.use({ ...F.oliveDark, wear: 0.2 });
    m.side(poly([[-d / 2, -0.006], [d / 2, -0.006], [d / 2, -0.101],
      [0.042, -h], [-0.043, -h], [-d / 2, -0.1]], 0.004), w, { bevel: 0.006 });
    m.use({ ...F.olive, color: 0x55583b, wear: 0.25 });
    m.at([0, -0.008, 0], null, () => m.box(w + 0.006, 0.016, d + 0.005, 0.002, 0.006));
    m.mirror(() => {
      m.use({ ...F.olive, color: 0x55583b, wear: 0.25 });
      m.at([w / 2, 0, 0], null, () => m.side(rect(-0.059, -0.093, 0.057, -0.018, 0.005), 0.005, {
        bevel: 0.001, holes: [rect(-0.041, -0.082, 0.004, -0.029, 0.003)],
      }));
      for (const z of [-0.051, 0.016, 0.03]) {
        m.at([w / 2 + 0.002, -0.056, z], null, () => m.side(slot(0, -0.027, 0, 0.027, 0.003), 0.005, { bevel: 0.001 }));
      }
      m.use(F.rubber);
      for (const side of [1, -1]) m.at([0.036, -0.059, side * d / 2], null, () => m.box(0.013, 0.09, 0.006, 0.001));
    });
    m.use(F.black);
    m.at([-w / 2, -0.056, -0.019], null, () => m.box(0.001, 0.056, 0.059, 0));
    // The other side carries a recessed inspection badge in the same opening.
    m.at([w / 2 + 0.0004, -0.056, -0.019], [0, Math.PI / 2, 0], () => {
      m.decal('cal556', 0.036, 0.008, PAINT);
      m.at([0, -0.018, 0], null, () => m.decal('serial', 0.041, 0.005, PAINT));
    });
    m.at([0, -0.061, -d / 2 - 0.0004], [0, Math.PI, 0], () => {
      m.decal('flail', 0.057, 0.01, PAINT);
      m.at([0, -0.015, 0], null, () => m.decal('serial', 0.048, 0.006, PAINT));
    });
    m.at([0, -0.062, d / 2 + 0.0003], null, () => {
      m.decal('cal556', 0.04, 0.008, PAINT);
      m.at([0, -0.018, 0], null, () => m.decal('serial', 0.043, 0.005, PAINT));
    });
    m.part('windowBelt', [-w / 2 - 0.0004, -0.034, 0.008], () => {
      WINDOW_LINKS.forEach((name, i) => m.part(name, [0, -i * 0.013, 0], () => linked(m, false)));
    });
    m.use(NICKEL);
    m.at([0, -0.018, 0.063], null, () => m.box(0.026, 0.03, 0.005, 0.001));
    m.use(DARK);
    m.at([0, -0.024, 0.066], null, () => m.box(0.016, 0.008, 0.002, 0.0006));
    m.at([-w / 2 - 0.0002, -0.101, -0.016], [0, -Math.PI / 2, 0], () => m.decal('cal556', 0.047, 0.008, PAINT));
  });
  indicator(m, 'countExt', x - w / 2 - 0.003, z + 0.043);
}

/** A dark paired link wraps each brass round in the chain. A pale tag every few links makes travel readable. */
function linked(m: Mesher, tagged: boolean): void {
  m.use({ ...F.brass, color: 0xba9651, metal: 0.78 });
  m.lathe([[0, 0, 0], [0.0055, 0], [0.0055, -0.0015], [0.0046, -0.002],
    [0.0053, -0.003], [0.005, -0.032], [0.0034, -0.036], [0.0034, -0.04, 0]], 10, { chamfer: 0 });
  m.use(F.copper);
  m.lathe([[0.0032, -0.04, 0], [0.0032, -0.044], [0, -0.056, 0]], 9, { chamfer: 0 });
  m.use(tagged ? NICKEL : F.blued);
  m.at([0, 0, -0.011], null, () => m.cyl(0.0061, 0.009, 10, 0.00045));
  m.at([0, 0, -0.028], null, () => m.cyl(0.0058, 0.0045, 10, 0));
  m.at([0, -0.0048, -0.02], null, () => m.box(0.006, 0.002, 0.017, 0));
  m.use(F.steelDark);
  m.at([0, -0.0045, -0.019], null, () => m.box(0.014, 0.0024, 0.005, 0));
  m.use(tagged ? F.brass : F.steelDark);
  m.at([0, 0, 0.00015], null, () => m.cyl(0.0028, 0.0005, 10, 0));
}

function feed(m: Mesher): void {
  m.part('box', [BOX_X, 0, FEED], () => {
    m.part('boxStd', [0, 0, 0], () => pouch(m));
    m.part('boxExt', [0, 0, 0], () => hardBox(m));
    m.use(F.rubber);
    m.at([-0.026, 0.001, 0], null, () => m.top(rect(-0.014, -0.035, 0.014, 0.035, 0.004), 0.008,
      { holes: [rect(-0.01, -0.03, 0.01, 0.03, 0.003)], bevel: 0.001 }));
    m.part('belt', [-BOX_X, 0, 0.028], () => {
      for (const [i, [x, y]] of BELT_PATH.entries()) {
        m.part(LINK_NAMES[i]!, [x, y, 0], () => linked(m, i % 4 === 1));
      }
      m.part('leader', [0, 0, 0], () => {});
    });
    // Small painted marks on the clip distinguish the four ammo options.
    for (const [name, color] of [['ap', 0x657888], ['hp', 0x8b6274], ['plusP', 0xab9144], ['api', 0x983f30]] as const) {
      m.part(name, [-0.016, 0, 0.039], () => {
        m.use({ ...F.parkerized, color, wear: 0.22 });
        m.box(0.014, 0.003, 0.026, 0.0006);
        m.at([0, -0.0065, 0.015], null, () => m.box(0.014, 0.011, 0.005, 0.001));
      });
    }
  });
}

function handle(m: Mesher): void {
  m.part('charge', [0.029, 0.046, -0.195], () => {
    m.use(DARK);
    m.box(0.009, 0.015, 0.026, 0.002);
    m.at([0.017, 0, 0], [0, -Math.PI / 2, 0], () => {
      m.use(NICKEL);
      m.cyl(0.006, 0.036, 12);
      m.at([0, 0, -0.011], null, () => knurl(m, 0.008, 0.019, F.polymer, 12));
    });
    m.part('boltLight', [0, 0, 0], () => {
      m.use(DARK);
      m.at([0.035, 0, 0], [0, -Math.PI / 2, 0], () => m.pipe(0.009, 0.004, 0.007, 14));
      m.use(NICKEL);
      m.at([0.006, 0, 0], null, () => m.side(poly([[-0.016, -0.01], [0.014, -0.01],
        [0.022, 0.002], [0.012, 0.011], [-0.016, 0.011]]), 0.005, { holes: [
          slot(-0.009, 0, 0.01, 0, 0.006),
        ] }));
    });
  });
  m.part('speedPlate', [0.029, 0.035, 0], () => {
    m.use(NICKEL);
    m.side(rect(-0.049, -0.006, 0.031, 0.006, 0.004), 0.002, {
      holes: slotRow(-0.038, 0, 0.02, 0, 5, 0.004, 0.007, 0), bevel: 0.0006,
    });
  });
}

export function flailDef(kit: Kit): ViewDef {
  const m = kit.mesher();
  receiver(m);
  lower(m);
  stocks(m);
  flailFront(m);
  const optics = cover(m);
  feed(m);
  handle(m);
  weaponLam(m, [0.0445, 0.023, -0.353], Math.PI / 2);
  // Never let an unfitted shell shade the one inside it, especially the fabric pouch and the open stocks.
  const core = ['cover', 'catch', 'slide', 'trigger', 'charge'];
  bakeModAo(m.tree, [{ on: core, shade: [
    ['', ...core], ['stockStd'], ['stockEnh'], ['frontStd', 'post'], ['frontHeavy'], ['lam'],
    ['irons'], ['reddot', 'reddotSaddle'], ['holo', 'holoSaddle'], ['acog', 'acogFront', 'acogSaddle'],
    ['box', 'boxStd'], ['boxExt', ...WINDOW_LINKS], LINK_NAMES, ['boltLight', 'speedPlate'],
  ] }], 0.0045, 0.85);
  const model = new Model(m, kit.mats, {
    ao: false,
    glows: { laser: LASER_GLOW, ...OPTIC_GLOWS },
  });
  acogShade(model, 'acog');
  lamSocket(model);
  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  model.socket('muzzleHeavy', [0, BORE, MUZZLE_HEAVY - 0.004]);
  model.socket('eject', [0.017, 0.002, -0.028], [0, 0, -Math.PI / 2]);
  model.hand('gripR', [0.018, -0.058, 0.074], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.001, -0.002, -0.294]);
  model.grasp('coverHold', [-0.009, 0.008, 0.012], [0.75, -0.56, 0.1], [0.52, 0.34, -0.82], 'latch');
  model.grasp('boxHold', [-0.034, -0.042, 0.01], [1, 0, 0], [0.16, 0.16, -0.97], 'box');
  model.grasp('boxHoldExt', [HARD_BOX.x - HARD_BOX.w / 2 - 0.005, -0.042, 0.01], [1, 0, 0], [0.16, 0.16, -0.97], 'box');
  model.grasp('beltHold', [-0.049, 0.001, 0.009], [0.8, -0.48, -0.18], [0.6, 0.22, -0.78], 'leader');
  // Hook the index finger under the knob with the knuckles up, clear of the side panel.
  const grip = model.grasp('chargeHold', [0.077, 0.01, 0.008], [-0.45, -0.87, -0.25], [-0.43, -0.09, -0.9], 'charge');
  // Same wrist transform at full travel, fixed to the receiver so the spring can run free of the hand.
  const rear = model.socket('chargeRelease', [0, 0, 0]);
  rear.position.copy(grip.position).add(model.parts.charge!.position);
  rear.position.z += CHARGE_TRAVEL;
  rear.quaternion.copy(grip.quaternion);
  return {
    id: 'flail', model, pos: [0.161, -0.142, -0.413], rot: [0.017, 0.115, 0],
    sight: [0, IRONS, POST], rear: [0, IRONS, HINGE + LID - 0.03], relief: 0.88,
    recoil: { back: 0.052, lift: 0.004, pitch: 0.022, yaw: 0, roll: 0, omega: 39, zeta: 0.58 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.008,
    mods: {
      ...optics,
      flailBox: { part: 'boxExt', hides: 'boxStd' },
      flailHeavy: { part: 'frontHeavy', hides: 'frontStd', muzzle: 'muzzleHeavy', alsoMoves: [{ part: 'lam', x: 0.0115 }] },
      flailBolt: { part: 'boltLight', also: 'speedPlate' },
      flailStock: { part: 'stockEnh', hides: 'stockStd' },
      flailLam: { part: 'lam', laser: 'lam', laserRange: RIFLE_LAM_RANGE },
      flailAp: { part: 'ap' }, flailHp: { part: 'hp' }, flailPlusP: { part: 'plusP' }, flailApi: { part: 'api' },
    },
    irons: 'irons',
    animate: animateFlail,
  };
}
