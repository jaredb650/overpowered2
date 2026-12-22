/**
 * The Lance: a railgun built like laboratory kit. Ceramic-white shell, two open rails lined with copper, coil packs
 * clamped along them, and a bank of four glass capacitors on the shoulder that fill one by one as the trigger is held.
 * The rails are open to the air, so the charge has nowhere to hide. Origin at the top of the grip.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Finish, Mesher } from '../kit/mesher';
import { curve, poly, rect, slotRow } from '../kit/shapes';
import { coil, hexX, rail, screwX, screwY } from '../kit/details';
import * as THREE from 'three';
import { clamp, lerp } from '../../../core/math';
import { LANCE_LOOK, MARKS } from '../../lance';
import { hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import type { Anim, ModLook, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { OPTIC_GLOWS, acog, acogShade } from './optics';

/** The marks of the charge (src/weapons/lance.ts), full last. A capacitor fills on the way to each. */
const STAGE_AT: readonly number[] = MARKS;
/** Seconds a capacitor flares white, and the gun jolts, as its mark lands. */
const STAGE_POP = 0.16;
/** Hum in the hands by mark reached: none, first, second, full. Metres. On top of it a shake that climbs with the cube of the charge. */
const HUM = [0, 0.0005, 0.0013, 0.0042] as const;
const SHAKE = 0.0065;
/** Every glow and its HDR level. Beam mode is each one's own colour; ball mode turns them all to `GREEN` over `TINT_TIME`. */
const GLOWS: Record<string, readonly [number, number]> = {
  ...OPTIC_GLOWS,
  sight: [0x35e8ff, 7], rail: [0x7ff4ff, 1], cell: [0x35e8ff, 2.4],
  cap0: [0x45e8ff, 1], cap1: [0x45e8ff, 1], cap2: [0x45e8ff, 1], cap3: [0x45e8ff, 1],
  overcap: [0xff4df2, 2.2],
  prism: [0x8cf8ff, 3.0],
  storage: [0x35e8ff, 2.6],
  rapidCoil: [0x4dff9b, 2.2],
  stickyTip: [0x3dff7a, 3.4],
  arcProng: [0x6be8ff, 3.8],
  implodeRing: [0xb45cff, 3.4],
};
const GREEN = new THREE.Color(0x4dff7a);
const MAGENTA = new THREE.Color(0xff4df2);
const AMBER = new THREE.Color(0xff6b22);
const TINT_TIME = 0.18;
const _tint = new THREE.Color();

const BORE = 0.074;
const RAIL_Z0 = -0.17;
const RAIL_Z1 = -0.74;
const CERAMIC: Finish = { color: 0xc4c8cc, rough: 0.42, metal: 0.04, wear: 0.9 };
const CERAMIC_DARK: Finish = { color: 0x2b2e34, rough: 0.5, metal: 0.2, wear: 0.5 };
const CAPS = ['cap0', 'cap1', 'cap2', 'cap3'] as const;

function body(m: Mesher): void {
  m.use(CERAMIC);
  // Bullpup slab: the mass sits behind the grip, the rails run clear in front of it.
  m.side(poly([[0.27, 0.01], [0.28, 0.1, 0.012], [0.25, 0.128, 0.014], [0.06, 0.13, 0.02], [-0.1, 0.122, 0.02], [-0.18, 0.106, 0.008], [-0.195, 0.048, 0.006], [-0.17, 0.014, 0.012], [-0.06, 0.004, 0.012]], 0.004), 0.066, { bevel: 0.0028, smooth: 34 });
  // Dark inset panels break up the white.
  const flank = poly([[0.24, 0.03], [0.245, 0.092, 0.01], [0.21, 0.11, 0.01], [0.09, 0.112, 0.012], [-0.05, 0.106, 0.012], [-0.12, 0.092, 0.006], [-0.12, 0.03, 0.01]], 0.003);
  m.use(CERAMIC_DARK);
  m.mirror(() => m.at([0.0322, 0, 0], null, () => m.side(flank, 0.0028, { bevel: 0.0008, holes: [...slotRow(0.17, 0.05, 0.225, 0.05, 5, 0.03, 0.0052, Math.PI / 2)] })));
  m.use(F.black);
  m.mirror(() => m.at([0.0314, 0.05, 0.198], null, () => m.box(0.0012, 0.036, 0.074, 0)));
  m.mirror(() => {
    screwX(m, 0.0336, 0.1, 0.2, 1, 0.0022);
    screwX(m, 0.0336, 0.04, -0.1, 1, 0.0022);
    screwX(m, 0.0336, 0.04, 0.23, 1, 0.0022);
  });
  m.at([-0.0338, 0.086, 0.16], [0, -Math.PI / 2, 0], () => m.decal('lance', 0.074, 0.0145, 0x3fd0e6));
  m.at([-0.0338, 0.041, 0.14], [0, -Math.PI / 2, 0], () => m.decal('hv', 0.066, 0.01, 0xd8c35a));
  m.at([-0.0338, 0.041, 0.075], [0, -Math.PI / 2, 0], () => m.decal('warn', 0.015, 0.015, 0xd8c35a));

  // Grip, guard and stock pad.
  m.use(F.polymerStipple);
  const front = curve([[0.02, 0.006], [0.021, -0.02], [0.028, -0.05], [0.036, -0.078], [0.044, -0.108]], 4);
  const back = curve([[0.098, -0.108], [0.094, -0.078], [0.086, -0.042], [0.082, 0.006]], 4);
  m.side([...front, [0.046, -0.114], [0.096, -0.114], ...back], 0.032, { bevel: 0.0036, smooth: 50 });
  m.use(CERAMIC_DARK);
  m.at([0, -0.1165, 0.071], null, () => m.box(0.033, 0.006, 0.056, 0.0014, 0.003));
  m.side(poly([[-0.04, 0.006], [-0.044, -0.018, 0.006], [-0.026, -0.034, 0.008], [0.03, -0.034, 0.008], [0.05, -0.006, 0.004], [0.05, 0.006]], 0.002), 0.0125, {
    bevel: 0.0012,
    holes: [poly([[-0.035, 0.002], [-0.037, -0.016, 0.005], [-0.023, -0.0285, 0.005], [0.022, -0.0285, 0.005], [0.041, -0.0055, 0.003], [0.042, 0.002]], 0.002)],
  });
  m.use(F.rubber);
  m.at([0, 0.056, 0.292], null, () => m.front(rect(-0.032, -0.048, 0.032, 0.048, 0.012), 0.026, { bevel: 0.0036 }));

  // Rail on the shoulder for the optic, and a low collimator hidden when `lanceScope` is fitted.
  m.use(F.anodized);
  m.at([0, 0.1315, 0.09], null, () => rail(m, 0.075, -0.075, 0.0212, F.anodized));
  m.part('collimator', [0, 0.139, 0.09], () => {
    m.use(CERAMIC_DARK);
    m.at([0, 0.006, 0], null, () => m.box(0.032, 0.012, 0.05, 0.0014, 0.003));
    const frameO = poly([[-0.021, 0.0], [0.021, 0.0], [0.024, 0.03, 0.008], [0.012, 0.042, 0.005], [-0.012, 0.042, 0.005], [-0.024, 0.03, 0.008]], 0.002);
    const frameI = poly([[-0.0172, 0.004], [0.0172, 0.004], [0.0196, 0.028, 0.006], [0.0098, 0.038, 0.004], [-0.0098, 0.038, 0.004], [-0.0196, 0.028, 0.006]], 0.002);
    m.at([0, 0.012, 0], null, () => m.front(frameO, 0.018, { bevel: 0.0012, holes: [frameI] }));
    m.sightGlass(() => m.at([0, 0.012, -0.002], null, () => m.front(frameI, 0.001, { bevel: 0 })));
    m.glow('sight', () => m.at([0, 0.032, -0.0015], null, () => {
      m.prism(rect(-0.0009, -0.0009, 0.0009, 0.0009, 0), 0.0002, { bevel: 0 });
      for (const s of [-1, 1]) m.at([s * 0.0078, 0, 0], null, () => m.prism(rect(-0.0028, -0.0004, 0.0028, 0.0004, 0), 0.0002, { bevel: 0 }));
    }));
  });
  // Charge screen tilted to the eye.
  m.at([0.0, 0.1255, 0.215], [-Math.PI / 2 + 0.2, 0, 0], () => {
    m.use(CERAMIC_DARK);
    m.prism(rect(-0.022, -0.036, 0.022, 0.036, 0.003), 0.003, { bevel: 0.0009 });
    m.use(F.black);
    m.at([0, 0, 0.0012], null, () => m.prism(rect(-0.0195, -0.0335, 0.0195, 0.0335, 0.0014), 0.001, { bevel: 0 }));
    m.at([0, 0, 0.0021], [0, 0, Math.PI / 2], () => m.screen('charge', 0.063, 0.036));
  });
}

function caps(m: Mesher): void {
  // Four capacitors on the left shoulder: end caps, glass sleeves, a core that lights as it fills.
  // Wrapped as `capsStock` so `lanceQuickCap` can swap in its sleek finned rapid-cycle bank.
  m.part('capsStock', [0, 0, 0], () => {
    const x = -0.0515;
    const y = 0.094;
    m.use(CERAMIC_DARK);
    m.at([x + 0.012, y - 0.008, 0.0], null, () => m.box(0.018, 0.024, 0.27, 0.002, 0.004));
    for (let i = 0; i < CAPS.length; i++) {
      const z = 0.1 - i * 0.066;
      m.at([x, y, z], null, () => {
        m.use(F.steel);
        m.lathe([[0.0072, 0.03, 0], [0.0138, 0.03], [0.0138, 0.022], [0.0122, 0.0205, 0]], 18);
        m.lathe([[0.0122, -0.0205, 0], [0.0138, -0.022], [0.0138, -0.03], [0.0072, -0.03, 0]], 18);
        m.use(F.copper);
        m.lathe([[0.0045, 0.033, 0], [0.0045, 0.03, 0]], 10);
        m.glow(CAPS[i]!, () => m.lathe([[0, 0.0205, 0], [0.0074, 0.0205], [0.0074, -0.0205], [0, -0.0205, 0]], 12, { chamfer: 0 }));
        m.use(F.copperCoil);
        coil(m, 0.0084, 0.0007, 0.037, 9, F.copperCoil);
        m.glass(() => m.lathe([[0.0122, 0.0205, 0], [0.0122, -0.0205, 0]], 18, { chamfer: 0 }));
      });
    }
    // Bus bar tying them together.
    m.use(F.copper);
    m.at([x + 0.0015, y + 0.0165, 0.0], null, () => m.box(0.008, 0.0024, 0.27, 0.0006));
    for (let i = 0; i < 4; i++) m.at([x + 0.0015, y + 0.0135, 0.1 - i * 0.066], null, () => m.box(0.0032, 0.007, 0.0065, 0.0005));
  });
}

function rails(m: Mesher): void {
  const len = RAIL_Z0 - RAIL_Z1;
  const zc = (RAIL_Z0 + RAIL_Z1) / 2;
  m.at([0, BORE, zc], null, () => {
    // Two steel beams with a copper face on the inside, and the channel between them where the shot runs.
    for (const s of [1, -1] as const) {
      m.at([0, s * 0.021, 0], null, () => {
        m.use(F.steelDark);
        m.front(poly([[-0.0185, -0.0095], [0.0185, -0.0095], [0.0185, 0.0095, 0.004], [-0.0185, 0.0095, 0.004]].map(q => [q[0]!, q[1]! * s, q[2]] as [number, number, number?]), 0.002), len, { bevel: 0.0014 });
        m.use(F.copperCoil);
        m.at([0, -s * 0.0105, 0], null, () => m.box(0.022, 0.0022, len - 0.006, 0.0005));
        m.glow('rail', () => m.at([0, -s * 0.0122, 0], null, () => m.box(0.012, 0.0009, len - 0.01, 0)));
      });
    }
    // Yokes every so often, each one wound with a coil pack.
    for (let i = 0; i < 7; i++) {
      const z = len / 2 - 0.05 - i * 0.082;
      m.at([0, 0, z], null, () => {
        m.use(i % 2 === 0 ? CERAMIC : CERAMIC_DARK);
        m.front(poly([[-0.034, -0.041], [0.034, -0.041], [0.034, 0.041, 0.012], [0.022, 0.044, 0.008], [-0.022, 0.044, 0.008], [-0.034, 0.041, 0.012]], 0.004), 0.018, { bevel: 0.0018, holes: [rect(-0.0195, -0.0112, 0.0195, 0.0112, 0.002)] });
        m.mirror(() => {
          screwX(m, 0.0345, 0.024, 0, 1, 0.0022);
          screwX(m, 0.0345, -0.024, 0, 1, 0.0022);
        });
      });
      if (i < 6) {
        m.at([0, 0, z - 0.041], null, () => {
          m.use(F.copperCoil);
          m.mirror(() => m.at([0.0255, 0, 0], null, () => { for (let k = 0; k < 11; k++) m.at([0, 0, -0.026 + k * 0.0052], null, () => m.lathe([[0.012, 0.0024, 0], [0.0148, 0.0024], [0.0148, -0.0024], [0.012, -0.0024, 0]], 12, { chamfer: 0.0009 })); }));
        });
      }
    }
    // Muzzle block.
    m.at([0, 0, -len / 2 - 0.012], null, () => {
      m.use(CERAMIC);
      m.front(poly([[-0.036, -0.044], [0.036, -0.044], [0.04, -0.032], [0.04, 0.032], [0.036, 0.044], [-0.036, 0.044], [-0.04, 0.032], [-0.04, -0.032]], 0.004), 0.03, { bevel: 0.0024, holes: [rect(-0.0195, -0.0112, 0.0195, 0.0112, 0.002)] });
      m.use(F.black);
      m.at([0, 0, 0.016], null, () => m.front(rect(-0.019, -0.011, 0.019, 0.011, 0.002), 0.002, { bevel: 0 }));
    });
  });
  // Foregrip bracket and the cabling that feeds it.
  m.use(CERAMIC_DARK);
  m.at([0, BORE - 0.052, -0.27], null, () => m.box(0.05, 0.016, 0.1, 0.0024, 0.004));
  m.use(F.polymerStipple);
  m.at([0, BORE - 0.062, -0.27], null, () => {
    const f = curve([[-0.021, 0], [-0.0245, -0.03], [-0.026, -0.06], [-0.022, -0.1]], 4);
    const b = curve([[0.022, -0.1], [0.024, -0.06], [0.022, -0.03], [0.02, 0]], 4);
    m.side([...f, ...b], 0.031, { bevel: 0.0036, smooth: 50 });
  });
  m.use(CERAMIC_DARK);
  m.at([0, BORE - 0.165, -0.27], null, () => m.box(0.034, 0.006, 0.05, 0.0014, 0.003));
  m.use(F.rubber);
  m.mirror(() => m.tube([[0.0235, BORE - 0.016, -0.19], [0.042, BORE - 0.02, -0.24], [0.046, BORE - 0.03, -0.34], [0.046, BORE - 0.026, -0.48], [0.038, BORE - 0.018, -0.56]], 0.0034, { seg: 7, samples: 22 }));
}

function vents(m: Mesher): void {
  // Louvres that lift off the back of the rails while the bank is hot.
  for (const [i, z] of [[0, -0.125], [1, -0.102], [2, -0.079]] as const) {
    m.part(`vent${i}`, [0, 0.124, z], () => {
      m.use(CERAMIC_DARK);
      m.at([0, 0.002, -0.0095], null, () => m.box(0.05, 0.0028, 0.021, 0.0009));
    });
  }
}

function cell(m: Mesher): void {
  // Power cell, seated in the left flank ahead of the grip. Glows when live.
  m.part('cell', [-0.0345, 0.052, -0.055], () => {
    m.use(CERAMIC_DARK);
    m.box(0.016, 0.052, 0.098, 0.0022, 0.005);
    m.use(F.anodizedGrey);
    m.at([-0.0092, 0, 0], null, () => m.side(rect(-0.042, -0.02, 0.042, 0.02, 0.003), 0.0024, { bevel: 0.0007, holes: slotRow(-0.024, 0, 0.024, 0, 3, 0.028, 0.0062, Math.PI / 2) }));
    m.glow('cell', () => m.at([-0.0086, 0, 0], null, () => m.box(0.0012, 0.03, 0.066, 0)));
    m.use(F.steelDark);
    m.at([-0.0125, 0, 0.0], null, () => m.tube([[0, 0, 0.03], [-0.008, 0, 0.022], [-0.008, 0, -0.022], [0, 0, -0.03]], 0.0024, { seg: 8, samples: 12 }));
  });
}

/** Mod: Overcharge Capacitor — twin heavy right-shoulder over-voltage cans, armored left shroud, and crossover copper bus. */
function modOvercharge(m: Mesher): void {
  m.part('overcharge', [0, 0, 0], () => {
    // Right shoulder heavy triple booster bank with ceramic cowl and magenta cores.
    const rx = 0.0555;
    const ry = 0.096;
    m.use(CERAMIC_DARK);
    m.at([rx - 0.014, ry - 0.006, 0.005], null, () => m.box(0.018, 0.028, 0.275, 0.0022, 0.004));
    for (let i = 0; i < 3; i++) {
      const z = 0.092 - i * 0.092;
      m.at([rx, ry, z], null, () => {
        m.use(F.steelDark);
        m.lathe([[0.009, 0.04, 0], [0.0172, 0.04], [0.0172, 0.029], [0.0154, 0.027, 0]], 16);
        m.lathe([[0.0154, -0.027, 0], [0.0172, -0.029], [0.0172, -0.04], [0.009, -0.04, 0]], 16);
        m.use(F.copper);
        m.lathe([[0.006, 0.044, 0], [0.006, 0.04, 0]], 10);
        m.glow('overcap', () => m.lathe([[0, 0.027, 0], [0.0095, 0.027], [0.0095, -0.027], [0, -0.027, 0]], 12, { chamfer: 0 }));
        m.use(F.copperCoil);
        coil(m, 0.0112, 0.0009, 0.049, 8, F.copperCoil);
        m.glass(() => m.lathe([[0.0154, 0.027, 0], [0.0154, -0.027, 0]], 16, { chamfer: 0 }));
      });
    }
    // Sculpted ceramic-white armor cowl capping the right booster bank, with vent slots.
    const cowl = poly([[0.142, 0.088], [0.146, 0.116, 0.008], [0.115, 0.128, 0.01], [-0.115, 0.128, 0.01], [-0.146, 0.112, 0.008], [-0.142, 0.088]], 0.002);
    m.use(CERAMIC);
    m.at([rx + 0.0185, 0, 0.002], null, () => m.side(cowl, 0.0055, { bevel: 0.0012, holes: slotRow(-0.085, 0.108, 0.085, 0.108, 4, 0.014, 0.028, 0) }));
    hexX(m, rx + 0.0215, 0.096, 0.126, 1, 0.0028);
    hexX(m, rx + 0.0215, 0.096, -0.122, 1, 0.0028);
    // Left flank outboard over-voltage cowl + magenta overload bar visible from first-person.
    const lShield = poly([[0.142, 0.072], [0.148, 0.114, 0.008], [0.118, 0.126, 0.008], [-0.118, 0.122, 0.008], [-0.146, 0.104, 0.006], [-0.142, 0.072]], 0.002);
    m.use(CERAMIC);
    m.at([-0.0685, 0, 0.0], null, () => m.side(lShield, 0.0046, { bevel: 0.001, holes: slotRow(-0.095, 0.095, 0.095, 0.095, 4, 0.018, 0.036, 0) }));
    m.use(CERAMIC_DARK);
    m.at([-0.063, 0.118, 0.0], null, () => m.box(0.015, 0.007, 0.255, 0.0012));
    m.glow('overcap', () => {
      m.at([-0.0712, 0.116, 0.0], null, () => m.box(0.0012, 0.0038, 0.215, 0));
      m.at([rx + 0.0216, 0.118, 0.002], null, () => m.box(0.0012, 0.0038, 0.215, 0));
    });
    // Heavy copper crossover bus bar tucked cleanly behind the optic rail (clear of scope and charge screen).
    m.use(F.copper);
    m.tube([[-0.056, 0.114, 0.135], [-0.048, 0.128, 0.176], [0, 0.131, 0.181], [0.048, 0.128, 0.176], [rx, 0.114, 0.135]], 0.0038, { seg: 8, samples: 18 });
    m.at([rx - 0.002, ry + 0.021, 0.002], null, () => m.box(0.009, 0.003, 0.26, 0.0008));
  });
}

/** Mod: Quick Capacitor — sleek low-profile ceramic & copper-finned fast-cycle bank replacing stock `capsStock`. */
function modQuickCap(m: Mesher): void {
  m.part('quickCap', [0, 0, 0], () => {
    const x = -0.0435;
    const y = 0.094;
    // Streamlined bevelled ceramic housing hugging closer to the receiver than stock.
    const housing = poly([[0.132, -0.014], [0.14, 0.008, 0.006], [0.106, 0.02, 0.006], [-0.116, 0.018, 0.006], [-0.14, 0.002, 0.005], [-0.13, -0.014]], 0.002);
    m.use(CERAMIC);
    m.at([x, y, 0.0], null, () => m.side(housing, 0.019, { bevel: 0.0018 }));
    // Dark recessed thermal channel on outer face.
    m.use(CERAMIC_DARK);
    m.at([x - 0.0095, y + 0.001, 0.0], null, () => m.box(0.004, 0.022, 0.236, 0.0008));
    // Ten precision milled copper cooling fins along the flank.
    m.use(F.copper);
    for (let i = 0; i < 10; i++) {
      const z = 0.108 - i * 0.024;
      m.at([x - 0.0112, y + 0.001, z], null, () => m.box(0.0075, 0.025, 0.0032, 0.0005));
    }
    // Four compact fast-cycle glow strips along the upper bevel, tied to cap0..cap3.
    for (let i = 0; i < CAPS.length; i++) {
      const z = 0.09 - i * 0.06;
      m.use(F.steelDark);
      m.at([x - 0.004, y + 0.0185, z], null, () => m.box(0.012, 0.0035, 0.044, 0.0006));
      m.glow(CAPS[i]!, () => m.at([x - 0.0055, y + 0.0204, z], null, () => m.box(0.007, 0.0014, 0.036, 0)));
    }
    // Brushed steel retention straps & socket screws.
    m.use(F.steel);
    for (const z of [0.122, -0.122]) {
      m.at([x - 0.001, y + 0.002, z], null, () => m.box(0.023, 0.032, 0.008, 0.001));
      screwX(m, x - 0.0128, y + 0.002, z, -1, 0.002);
    }
  });
}

/** Mod: Prism Splitter — triple-crystal beryllium beam-splitting yoke bolted ahead of the muzzle block. */
function modPrism(m: Mesher): void {
  m.part('prism', [0, BORE, RAIL_Z1 - 0.024], () => {
    // Clamping collar seated over the muzzle nose.
    m.use(CERAMIC_DARK);
    m.at([0, 0, 0.004], null, () => {
      m.front(poly([[-0.042, -0.034], [0.042, -0.034], [0.046, -0.02], [0.046, 0.02], [0.042, 0.034], [-0.042, 0.034], [-0.046, 0.02], [-0.046, -0.02]], 0.003), 0.022, { bevel: 0.0016, holes: [rect(-0.022, -0.013, 0.022, 0.013, 0.002)] });
    });
    // Wide flared horizontal splitter head with 3 faceted emitter ports.
    const headO = poly([
      [-0.056, -0.022], [0.056, -0.022], [0.062, -0.01], [0.062, 0.01],
      [0.056, 0.022], [-0.056, 0.022], [-0.062, 0.01], [-0.062, -0.01],
    ], 0.003);
    const portC = rect(-0.011, -0.0085, 0.011, 0.0085, 0.0018);
    const portL = rect(-0.046, -0.0085, -0.024, 0.0085, 0.0018);
    const portR = rect(0.024, -0.0085, 0.046, 0.0085, 0.0018);
    m.use(CERAMIC);
    m.at([0, 0, -0.028], null, () => m.front(headO, 0.036, { bevel: 0.0022, holes: [portC, portL, portR] }));
    // Brushed steel top/bottom structural clamps with screws.
    m.use(F.steel);
    for (const sy of [-1, 1] as const) {
      m.at([0, sy * 0.0245, -0.024], null, () => m.box(0.096, 0.0045, 0.032, 0.001));
    }
    screwY(m, -0.036, 0.0268, -0.024, 0.002, F.steelDark);
    screwY(m, 0.036, 0.0268, -0.024, 0.002, F.steelDark);
    screwY(m, 0, 0.0268, -0.024, 0.002, F.steelDark);
    // Copper thermal side bars.
    m.use(F.copper);
    m.mirror(() => m.at([0.063, 0, -0.026], null, () => m.box(0.0038, 0.014, 0.028, 0.0008)));
    // Three angled faceted crystal emitters inside the ports.
    for (const [x, yaw] of [[-0.035, 0.14], [0, 0], [0.035, -0.14]] as const) {
      m.at([x, 0, -0.032], [0, yaw, 0], () => {
        m.glow('prism', () => m.front(poly([[-0.0065, -0.0045], [0.0065, -0.0045], [0.008, 0], [0.0065, 0.0045], [-0.0065, 0.0045], [-0.008, 0]], 0.0006), 0.016, { bevel: 0.0008 }));
        m.glass(() => m.at([0, 0, -0.012], null, () => m.front(rect(-0.0095, -0.007, 0.0095, 0.007, 0.0012), 0.0012, { bevel: 0 })));
      });
    }
  });
}

/** Mod: Storage Cell — canted under-rail reserve capacitive cylinder ahead of the foregrip with live charge gauge. */
function modStorage(m: Mesher): void {
  m.part('storage', [0, BORE - 0.048, -0.44], () => {
    // Under-rail mounting saddle gripping the forward rail yokes.
    m.use(CERAMIC_DARK);
    m.at([0, 0.006, 0], null, () => m.box(0.048, 0.012, 0.15, 0.0018, 0.003));
    // Twin steel retention straps clamping the offset reserve cylinder.
    m.use(F.steel);
    for (const z of [-0.048, 0.048]) {
      m.at([-0.014, -0.008, z], [0, 0, 0.35], () => m.front(rect(-0.022, -0.019, 0.022, 0.019, 0.006), 0.011, { bevel: 0.001 }));
    }
    // Armored cylindrical reserve cell canted left-downward so it reads clearly in first-person.
    m.at([-0.02, -0.011, 0], null, () => {
      m.use(CERAMIC);
      m.lathe([[0.008, 0.078, 0], [0.0185, 0.074], [0.0195, 0.056], [0.0165, 0.052, 0]], 16);
      m.lathe([[0.0165, -0.052, 0], [0.0195, -0.056], [0.0185, -0.074], [0.008, -0.078, 0]], 16);
      m.use(F.steelDark);
      m.lathe([[0.005, 0.083, 0], [0.011, 0.083], [0.011, 0.078, 0]], 12);
      m.lathe([[0.011, -0.078, 0], [0.011, -0.083], [0.005, -0.083, 0]], 12);
      m.use(F.copperCoil);
      coil(m, 0.0128, 0.001, 0.096, 10, F.copperCoil);
      m.glow('storage', () => {
        m.lathe([[0, 0.051, 0], [0.0095, 0.051], [0.0095, -0.051], [0, -0.051, 0]], 12, { chamfer: 0 });
        // Segmented outer charge bar facing left-up toward the camera.
        for (let k = 0; k < 4; k++) {
          m.at([-0.0172, 0.0055, 0.036 - k * 0.024], [0, 0, -0.32], () => m.box(0.0016, 0.005, 0.016, 0));
        }
      });
      m.glass(() => m.lathe([[0.0164, 0.052, 0], [0.0164, -0.052, 0]], 16, { chamfer: 0 }));
    });
    // Braided copper power lead feeding cleanly back toward the receiver.
    m.use(F.copper);
    m.tube([[-0.02, -0.011, 0.08], [-0.034, -0.004, 0.125], [-0.036, 0.018, 0.21], [-0.028, 0.03, 0.275]], 0.0032, { seg: 8, samples: 16 });
  });
}

/** Mod: Rapid Cycler — triple-ring copper induction accelerator collar wrapped around the forward rails. */
function modRapid(m: Mesher): void {
  m.part('rapid', [0, BORE, -0.61], () => {
    // Split ceramic top/bottom clamping bridge spanning yokes 4–6.
    m.use(CERAMIC);
    for (const sy of [-1, 1] as const) {
      m.at([0, sy * 0.044, 0], null, () => m.box(0.042, 0.0085, 0.126, 0.0018, 0.003));
    }
    // Three stepped heavy copper induction accelerator collars encircling the rails.
    for (const z of [-0.042, 0, 0.042]) {
      m.at([0, 0, z], null, () => {
        m.use(F.copperCoil);
        m.front(poly([[-0.042, -0.042], [0.042, -0.042], [0.046, -0.028], [0.046, 0.028], [0.042, 0.042], [-0.042, 0.042], [-0.046, 0.028], [-0.046, -0.028]], 0.004), 0.014, { bevel: 0.0014, holes: [rect(-0.035, -0.035, 0.035, 0.035, 0.004)] });
      });
    }
    // Side cooling manifolds with fin slots & emerald-cyan cycle pulse strips.
    const finBar = poly([[-0.06, -0.018], [0.06, -0.018], [0.064, -0.008], [0.064, 0.008], [0.06, 0.018], [-0.06, 0.018], [-0.064, 0.008], [-0.064, -0.008]], 0.002);
    m.mirror(() => {
      m.use(F.anodizedGrey);
      m.at([0.045, 0, 0], null, () => m.side(finBar, 0.008, { bevel: 0.0012, holes: slotRow(-0.042, 0, 0.042, 0, 5, 0.018, 0.006, Math.PI / 2) }));
      m.glow('rapidCoil', () => m.at([0.0494, 0.012, 0], null, () => m.box(0.0012, 0.0026, 0.104, 0)));
      screwX(m, 0.0492, -0.012, 0.052, 1, 0.002);
      screwX(m, 0.0492, -0.012, -0.052, 1, 0.002);
    });
  });
}

/** Mod: Sticky Plasma — mirrored pressurized emerald gel-containment vials and twin cheek nozzles at the muzzle. */
function modSticky(m: Mesher): void {
  m.part('sticky', [0, BORE, RAIL_Z1 - 0.01], () => {
    m.mirror(() => {
      // Sculpted dark-ceramic cheek bracket gripping the muzzle block flank.
      m.use(CERAMIC_DARK);
      m.at([0.044, 0, 0.008], null, () => m.box(0.014, 0.028, 0.072, 0.0018, 0.003));
      // Pressurized emerald containment vial mounted outboard of the bracket.
      m.at([0.053, 0, 0.012], null, () => {
        m.use(F.steel);
        m.lathe([[0.005, 0.036, 0], [0.0105, 0.034], [0.0105, 0.025], [0.0088, 0.023, 0]], 14);
        m.lathe([[0.0088, -0.023, 0], [0.0105, -0.025], [0.0105, -0.034], [0.005, -0.036, 0]], 14);
        m.glow('stickyTip', () => m.lathe([[0, 0.023, 0], [0.006, 0.023], [0.006, -0.023], [0, -0.023, 0]], 10, { chamfer: 0 }));
        m.glass(() => m.lathe([[0.0088, 0.023, 0], [0.0088, -0.023, 0]], 14, { chamfer: 0 }));
      });
      // Angled injector nozzle pointing slightly inward ahead of the muzzle cheeks (clear of prism).
      m.at([0.049, 0, -0.036], [0, 0.16, 0], () => {
        m.use(F.steelDark);
        m.lathe([[0.0052, 0.016, 0], [0.0072, 0.014], [0.0046, -0.014], [0.0028, -0.016, 0]], 12);
        m.glow('stickyTip', () => m.at([0, 0, -0.0165], null, () => m.cyl(0.0026, 0.0012, 10, 0)));
      });
      m.use(F.copper);
      m.tube([[0.053, 0.008, 0.048], [0.046, 0.016, 0.068], [0.036, 0.014, 0.088]], 0.0022, { seg: 6, samples: 10 });
    });
  });
}

/** Mod: Arc Core — twin swept-forward Tesla discharge prongs with ribbed ceramic HV insulators at the muzzle. */
function modArc(m: Mesher): void {
  m.part('arc', [0, BORE, RAIL_Z1 - 0.01], () => {
    m.mirror(() => {
      // Upper-outer mounting shoulder bolted to the muzzle block bevel (clear of prism & sticky space).
      m.use(CERAMIC_DARK);
      m.at([0.036, 0.034, 0.004], [0, 0, -0.45], () => m.box(0.018, 0.016, 0.048, 0.0018, 0.003));
      // Swept forward HV prong with 4 ribbed ceramic insulator discs, copper choke collar, and glowing tip.
      m.at([0.043, 0.034, -0.048], [0.06, 0.05, 0], () => {
        m.use(F.steel);
        m.lathe([[0.0048, 0.046, 0], [0.0056, 0.044], [0.0032, -0.048], [0.0018, -0.058, 0]], 12);
        // Ribbed white ceramic HV insulator discs.
        m.use(CERAMIC);
        for (let k = 0; k < 4; k++) {
          m.at([0, 0, 0.022 - k * 0.013], null, () => m.lathe([[0.005, 0.0026, 0], [0.0102, 0.0022], [0.0102, -0.0022], [0.005, -0.0026, 0]], 14));
        }
        // Copper induction choke ring.
        m.use(F.copperCoil);
        coil(m, 0.0064, 0.0009, 0.018, 5, F.copperCoil);
        // Glowing electric-cyan Tesla emitter tip.
        m.glow('arcProng', () => {
          m.at([0, 0, -0.058], null, () => m.lathe([[0, 0.004, 0], [0.0034, 0.002], [0.0034, -0.002], [0, -0.0055, 0]], 10, { chamfer: 0 }));
        });
      });
    });
  });
}

/** Mod: Implosion Core — gyroscopic dual-ring singularity containment halo ringing the muzzle block. */
function modImplosion(m: Mesher): void {
  m.part('implosion', [0, BORE, RAIL_Z1 + 0.004], () => {
    // Top and bottom dark-ceramic gimbal yoke mounts gripping the muzzle block.
    m.use(CERAMIC_DARK);
    for (const sy of [-1, 1] as const) {
      m.at([0, sy * 0.049, 0], null, () => m.box(0.026, 0.012, 0.026, 0.0016, 0.003));
      m.use(F.steel);
      m.at([0, sy * 0.056, 0], [Math.PI / 2, 0, 0], () => m.cyl(0.0045, 0.008, 10));
      m.use(CERAMIC_DARK);
    }
    // Outer stationary stabilizer ring framing the spinning inner gyro.
    m.use(F.anodized);
    m.pipe(0.062, 0.057, 0.012, 32);
    // Spinning inner titanium/copper singularity containment halo (`implodeGyro` animated in `clip`).
    m.part('implodeGyro', [0, 0, 0], () => {
      m.use(F.steel);
      m.pipe(0.0545, 0.049, 0.014, 32);
      // Four radial copper field-focusing nodes around the ring.
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        m.at([Math.cos(a) * 0.052, Math.sin(a) * 0.052, 0], [0, 0, a], () => {
          m.use(F.copper);
          m.box(0.009, 0.009, 0.018, 0.0012);
          m.glow('implodeRing', () => m.at([-0.0045, 0, 0], null, () => m.box(0.0022, 0.0055, 0.012, 0)));
        });
      }
      // Continuous thin violet singularity filament along the inner bevel.
      m.glow('implodeRing', () => m.pipe(0.0492, 0.0478, 0.0055, 32));
    });
  });
}

function buildLance(kit: Kit): { model: Model; scope: ModLook } {
  const m = kit.mesher();
  m.bevel = 0.0016;
  body(m);
  caps(m);
  rails(m);
  vents(m);
  cell(m);
  const scope = acog(m, [0, 0.139, 0.09], 'lanceScope');
  modOvercharge(m);
  modQuickCap(m);
  modPrism(m);
  modStorage(m);
  modRapid(m);
  modSticky(m);
  modArc(m);
  modImplosion(m);
  m.part('bolt', [-0.0345, 0.106, 0.02], () => {
    m.use(F.steelDark);
    m.at([-0.004, 0, 0], null, () => m.box(0.0085, 0.009, 0.014, 0.0012));
    m.use(F.red);
    m.at([-0.012, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.008, 12));
  });
  m.part('trigger', [0, 0.004, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0065, { bevel: 0.0007 });
  });
  const model = new Model(m, kit.mats, {
    glows: GLOWS,
    screens: { charge: [192, 112] },
  });
  acogShade(model, 'lanceScope');
  model.socket('muzzle', [0, BORE, RAIL_Z1 - 0.03]);
  model.socket('eject', [0.036, 0.09, 0.05]);
  model.hand('gripR', [0.018, -0.046, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.foregrip('gripL', [-0.018, BORE - 0.112, -0.27]);
  model.hand('cellHold', [-0.03, 0, 0.0], [-0.1, 0.1, -0.98], [0.9, 0.05, -0.2], 'cell');
  model.hand('boltHold', [-0.022, 0, 0.0], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'bolt');
  return { model, scope };
}

function drawScreen(a: Anim): void {
  const s = a.model!.screens.charge;
  if (!s) return;
  const { g, canvas, texture } = s;
  const w = canvas.width;
  const h = canvas.height;
  const vent = LANCE_LOOK.vent > 0;
  const over = !vent && LANCE_LOOK.overcharge > 0;
  const stored = !vent && !over && LANCE_LOOK.stored > 0;
  const full = a.charge >= 0.999;
  const ink = vent ? '#ff6b22' : over ? '#ff6bf5' : LANCE_LOOK.ball ? '#4dff7a' : '#35e8ff';
  g.fillStyle = '#03090d';
  g.fillRect(0, 0, w, h);
  g.fillStyle = (full || stored) && !vent ? '#ffffff' : ink;
  g.font = '800 44px "Courier New", monospace';
  g.textBaseline = 'top';
  const main = vent ? 'VENT' : over ? 'OVER' : stored ? 'HOLD' : full ? 'MAX' : `${String(Math.round(a.charge * 100)).padStart(3, '0')}%`;
  g.fillText(main, 8, 6);
  // The mode: what a tap and a full charge fire.
  g.font = '800 26px "Courier New", monospace';
  g.fillText(LANCE_LOOK.ball ? 'BALL' : 'BEAM', 118, 14);
  g.font = '700 20px "Courier New", monospace';
  g.fillText(`CELL ${a.mag}/${a.magSize}`, 8, 54);
  g.fillStyle = '#123';
  g.fillRect(8, 84, w - 16, 18);
  g.fillStyle = (full || stored) && !vent ? '#ffffff' : ink;
  const bar = vent ? clamp(LANCE_LOOK.vent) : over ? clamp(LANCE_LOOK.overcharge) : stored ? clamp(LANCE_LOOK.stored) : a.charge;
  g.fillRect(8, 84, (w - 16) * bar, 18);
  // A notch at each stage short of full.
  g.fillStyle = '#03090d';
  for (let i = 0; i < STAGE_AT.length - 1; i++) g.fillRect(8 + (w - 16) * STAGE_AT[i]! - 2, 84, 4, 18);
  texture.needsUpdate = true;
}

/** Stages the charge has reached: 0 under the first, up to the number there are. */
function stageOf(charge: number): number {
  let n = 0;
  for (let i = 0; i < STAGE_AT.length; i++) if (charge >= STAGE_AT[i]! - 1e-6) n = i + 1;
  return n;
}

/** The stage seen last frame and when it landed, for the flare, and the mode the screen and the glows last showed. One Lance is ever in the hands. */
let seenStage = 0;
let stageLanded = -99;
let shownBall = false;
let shownSpecial = '';
let tint = 0;
let flipAt = -99;

/** `a.glow` in the mode's colour: the glow's own in beam mode, green in ball mode, magenta on overcharge, amber while venting. */
function glow(a: Anim, name: string, level: number): void {
  a.glow(name, level);
  const m = a.model!.glows[name];
  const spec = GLOWS[name];
  if (!m || !spec) return;
  if (LANCE_LOOK.vent > 0) {
    _tint.copy(AMBER).multiplyScalar(spec[1] * level);
    m.color.lerp(_tint, clamp(LANCE_LOOK.vent * 1.4));
    return;
  }
  if (LANCE_LOOK.overcharge > 0) {
    _tint.copy(MAGENTA).multiplyScalar(spec[1] * level);
    m.color.lerp(_tint, clamp(LANCE_LOOK.overcharge));
    return;
  }
  if (tint <= 0) return;
  _tint.copy(GREEN).multiplyScalar(spec[1] * level);
  m.color.lerp(_tint, tint);
}

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.1, 0.3);
  const c = a.charge;
  const t = a.sinceFire;
  const over = LANCE_LOOK.overcharge;
  const stored = LANCE_LOOK.stored;
  const ventFrac = LANCE_LOOK.vent;
  // A beam pouring out holds the bank at the flash of a shot for as long as it lasts.
  const beam = LANCE_LOOK.beam;
  // The bank discharges in a flash, then bleeds down over the half-second after a shot.
  const burst = Math.max(t < 0.5 ? (1 - t / 0.5) ** 2 * a.strength : 0, beam);
  tint = clamp(tint + (LANCE_LOOK.ball ? 1 : -1) * a.dt / TINT_TIME);
  const special = `${ventFrac > 0 ? Math.round(ventFrac * 10) : ''}|${over > 0 ? Math.round(over * 10) : ''}|${stored > 0 ? Math.round(stored * 10) : ''}`;
  if (LANCE_LOOK.ball !== shownBall || special !== shownSpecial) {
    if (LANCE_LOOK.ball !== shownBall) flipAt = a.time;
    shownBall = LANCE_LOOK.ball;
    shownSpecial = special;
    drawScreen(a);
  }
  // A toggle flares the bank in its new colour.
  const flip = clamp(1 - (a.time - flipAt) / 0.25);

  // A stage landing flares its capacitor white and jolts the gun, so the charge is read in steps and not as a ramp.
  const stage = stageOf(c);
  if (stage > seenStage) stageLanded = a.time;
  seenStage = stage;
  const pop = clamp(1 - (a.time - stageLanded) / STAGE_POP);

  // Three capacitors fill on the way to the three stages and burn once theirs is reached. The fourth is the full charge.
  for (let i = 0; i < CAPS.length; i++) {
    let level = 0.3 + burst * 3;
    if (i < STAGE_AT.length) {
      const from = i === 0 ? 0 : STAGE_AT[i - 1]!;
      const reached = stage > i;
      level += clamp((c - from) / (STAGE_AT[i]! - from)) * 2 + (reached ? 6 : 0) + (stage === i + 1 ? pop * 10 : 0);
    } else if (stage >= STAGE_AT.length) {
      level += 8 + 3 * Math.sin(a.time * 44) + pop * 10;
    }
    if (ventFrac > 0) level = 0.15 + 0.35 * ventFrac;
    glow(a, CAPS[i]!, level + flip * 6 + beam * (4 + 4 * Math.sin(a.time * 70 + i)) + over * 6);
  }
  const full = c >= 0.999 ? 1 + 0.25 * Math.sin(a.time * 44) : 0;
  glow(a, 'rail', 0.06 + c * c * 5 + stage * 2 + pop * 6 + full * 5 + burst * 16 + flip * 3 + over * 8);
  glow(a, 'sight', 0.9 + c * 0.8 + flip);
  glow(a, 'cell', 0.7 + c * 1.1 + flip * 2 + beam * 2 + over * 3);

  // Mod-specific emissive pulses and animated gyro ring.
  glow(a, 'overcap', 0.35 + over * (5.5 + 2.2 * Math.sin(a.time * 52)) + beam * 4 + burst * 3);
  glow(a, 'prism', 0.45 + c * 2.2 + burst * 5 + over * 3.5);
  glow(a, 'storage', 0.35 + (stored > 0 ? 2.6 + 1.1 * Math.sin(a.time * 18) : c * 1.4));
  a.glow('rapidCoil', 0.45 + (LANCE_LOOK.ball ? 1.4 : 0.3) + burst * 3.5);
  a.glow('stickyTip', 0.65 + (LANCE_LOOK.ball ? 1.2 + 0.35 * Math.sin(a.time * 8) : 0.2) + burst * 2.5);
  a.glow('arcProng', 0.6 + (LANCE_LOOK.ball ? 1.3 + 0.6 * Math.sin(a.time * 36) : 0.25) + burst * 3.5);
  a.glow('implodeRing', 0.65 + (LANCE_LOOK.ball ? 1.3 + 0.45 * Math.sin(a.time * 14) : 0.3) + burst * 3);
  if (P.implodeGyro) P.implodeGyro.rotation.z = a.time * (1.8 + c * 5 + beam * 7 + (LANCE_LOOK.ball ? 1.2 : 0));

  // Hum in the hands: small and fast, stepping up with each stage, under a shake that climbs to a fight to hold it at full
  // and holds there while a beam pours out.
  const shake = Math.max(c * c * c, beam * 0.85, over * 1.15);
  const hum = c * c * 0.0006 + HUM[Math.min(stage, HUM.length - 1)]! + shake * SHAKE * (0.75 + 0.25 * Math.sin(a.time * 13));
  a.gunP.x += Math.sin(a.time * 91) * hum;
  a.gunP.y += Math.sin(a.time * 107 + 1) * hum;
  a.gunR.z += Math.sin(a.time * 83) * hum * 2.2;
  a.gunR.x += Math.sin(a.time * 97 + 2) * hum * 0.9;
  a.gunR.y += Math.sin(a.time * 71 + 3) * hum * 0.6;
  // A beam pushes the gun back into the shoulder.
  a.gunP.z += beam * 0.03;
  // The arms brace as it charges, and take the jolt of each stage.
  a.gunP.z += c * 0.018 + pop * 0.006;
  a.gunP.y -= c * 0.004;
  a.gunR.x += pop * 0.012;

  const vent = Math.max(seg(c, 0.3, 1), over, ventFrac * 1.2, t < 0.8 ? 1 - seg(t, 0.25, 0.8) : 0);
  P.vent0!.rotation.x -= vent * 0.75;
  P.vent1!.rotation.x -= vent * 0.75;
  P.vent2!.rotation.x -= vent * 0.75;

  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunR.z += k * 0.2;
    a.gunP.x += k * 0.05;
  }
  const p = a.reload;
  if (p < 0) return;

  // Latch, pull, drop. New cell in, slam, then the charging bolt wakes the bank up.
  const out = inOut(seg(p, 0.1, 0.26));
  const inn = 1 - outCubic(seg(p, 0.42, 0.66));
  const cl = P.cell!;
  const away = p < 0.34 ? out : inn;
  cl.position.x -= away * 0.2 + (p < 0.34 ? inQuad(seg(p, 0.2, 0.34)) * 0.1 : inn * 0.1);
  cl.position.y -= away * 0.28;
  cl.position.z += away * 0.05;
  cl.rotation.z += away * 0.9;
  if (p > 0.3 && p < 0.38) cl.visible = false;
  const seat = p >= 0.655 ? thud(seg(p, 0.655, 0.78)) : 0;
  const rack = hold(p, 0.76, 0.84, 0.86, 0.92);
  P.bolt!.position.z += rack * 0.06;
  glow(a, 'cell', p > 0.3 && p < 0.7 ? 0.05 : 0.2 + seg(p, 0.86, 1) * 0.6);
  for (let i = 0; i < CAPS.length; i++) glow(a, CAPS[i]!, lerp(0.05, 0.3, seg(p, 0.86, 1)));

  const present = hold(p, 0, 0.12, 0.86, 1);
  a.gunR.z -= present * 0.3;
  a.gunR.x += present * 0.16 + seat * 0.04;
  a.gunP.x -= present * 0.05;
  a.gunP.y += present * 0.03;
  a.gunP.z += present * 0.07 + rack * 0.01;

  const h = a.left;
  h.fingerRate = 36;
  h.to('cellHold', inOut(seg(p, 0.03, 0.11)));
  h.to('pouchL', inOut(seg(p, 0.22, 0.34)));
  h.to('cellHold', inOut(seg(p, 0.38, 0.48)));
  h.to('boltHold', inOut(seg(p, 0.68, 0.76)));
  h.to('gripL', inOut(seg(p, 0.9, 1)));
  h.shape(HANDS.cup, hold(p, 0.04, 0.1, 0.62, 0.68));
  h.shape(HANDS.pinch, hold(p, 0.7, 0.76, 0.88, 0.93));
}

export function lanceDef(kit: Kit): ViewDef {
  const { model, scope } = buildLance(kit);
  return {
    id: 'lance',
    model,
    pos: [0.205, -0.225, -0.47],
    rot: [0.012, 0.06, 0],
    recoil: { back: 0.1, lift: 0.016, pitch: 0.1, yaw: 0.012, roll: 0.04, omega: 26, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.foregrip },
    irons: 'collimator',
    mods: {
      lanceScope: scope,
      lanceOvercharge: { part: 'overcharge' },
      lanceQuickCap: { part: 'quickCap', hides: 'capsStock' },
      lancePrism: { part: 'prism' },
      lanceStorage: { part: 'storage' },
      lanceRapid: { part: 'rapid' },
      lanceSticky: { part: 'sticky' },
      lanceArc: { part: 'arc' },
      lanceImplosion: { part: 'implosion' },
    },
    animate: clip,
    readout: drawScreen,
  };
}

