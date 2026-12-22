/**
 * The Thresher: a full-auto drum shotgun, the pump's loud brother on slot 2. A long moulded polymer receiver with the
 * stock in line behind it, a carry handle with the sights on it, a barrel under a slotted shroud ending in a fat ported
 * brake, and the drum: a twenty-shell steel can hung under the gun, which comes out on a latch and goes back in with a
 * slap. Grey and black where the pump is walnut and parkerized, so the two are told apart before the shape.
 * Origin at the top of the grip.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { poly, rect, slot } from '../kit/shapes';
import { screw, screwX } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { drawCount, fill, pullTrigger } from './common';
import { TORCH } from './light';
import { LASER_GLOW, lamSocket } from './laser';
import { OPTIC_GLOWS } from './optics';
import { aperture, BLUE, DART, DRAGON, PARK, reflex, section, sideMount } from './shotgunParts';

const BORE = 0.05;
const FRONT = -0.2;
const MUZZLE = -0.575;
/** The drum: where its axle sits under the gun, its radius and its width. */
const DRUM_Z = -0.135;
const DRUM_Y = -0.088;
const DRUM_R = 0.078;
const DRUM_W = 0.064;
const BOLT_TRAVEL = 0.07;

const SLATE = { ...F.polymerGrey, color: 0x575f61, rough: 0.44, wear: 0.09 };
const GRAPHITE = { ...F.polymerStipple, color: 0x292c30, rough: 0.58, wear: 0.08 };

function receiver(m: Mesher): void {
  // Two moulded shells around a recessed steel action. A raised spine and
  // swept magazine well carry the lines of the handle down into the drum.
  m.use(SLATE);
  m.loft([section(-211, 19, 78, 67), section(-198, 26, 87, 66, 0.5), section(-164, 26, 89, 66, 0.48),
    section(119, 26, 89, 66, 0.48), section(151, 25, 85, 65, 0.54)], { capStart: true });
  const skin = poly([[-0.206, 0.031], [-0.204, 0.073], [-0.18, 0.082], [0.147, 0.082, 0.009],
    [0.15, 0.028], [0.099, 0.014, 0.018], [-0.062, 0.012], [-0.094, 0.019], [-0.189, 0.016]], 0.006);
  m.at([0.0225, 0, 0], null, () => m.side(skin, 0.007, { bevel: 0.0015,
    holes: [rect(-0.106, 0.044, -0.016, 0.072, 0.008)] }));
  m.at([-0.0225, 0, 0], null, () => m.side(skin, 0.007, { bevel: 0.0015,
    holes: [slot(-0.137, 0.068, -0.032, 0.068, 0.006)] }));
  m.use(GRAPHITE);
  m.loft([section(-207, 20, 74, 23), section(-194, 24, 75, 9, 0.45), section(-163, 25, 70, 0, 0.46),
    section(-106, 25, 65, 0, 0.46), section(-78, 24, 69, 5, 0.46), section(36, 24, 74, 4, 0.44),
    section(112, 24, 74, 12, 0.55), section(157, 24, 78, 20, 0.58)], { capEnd: true });
  m.at([0, 0.006, DRUM_Z], null, () => m.top(rect(-0.029, -0.046, 0.029, 0.046, 0.013), 0.023, { bevel: 0.004 }));
  m.mirror(() => {
    m.use(GRAPHITE);
    m.at([0.026, 0, 0], null, () => {
      m.side(slot(0.004, 0.059, 0.113, 0.059, 0.003), 0.002, { bevel: 0.0008 });
      for (let i = 0; i < 5; i++) {
        const z = -0.188 + i * 0.011;
        m.side(slot(z, 0.048, z + 0.009, 0.067, 0.0025), 0.0016, { bevel: 0.0006 });
      }
    });
    for (const z of [-0.19, -0.062, 0.119]) screwX(m, 0.026, 0.033, z, 1, 0.0038, BLUE);
  });
  m.at([-0.0261, 0.047, -0.082], [0, -Math.PI / 2, 0], () => m.decal('thresher', 0.096, 0.018, 0xd3d7cb));
  m.at([-0.0261, 0.035, 0.068], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.056, 0.006, 0xa4a59b));
  m.at([-0.027, 0.026, -0.124], [0, -Math.PI / 2, 0], () => {
    m.use(F.blued);
    m.front(rect(-0.047, -0.009, 0.047, 0.009, 0.006), 0.005, { bevel: 0.001 });
    m.at([0, 0, 0.0027], null, () => m.screen('ammo', 0.08, 0.0094));
  });
  m.use(GRAPHITE);
  m.side(poly([[-0.062, 0.01], [-0.041, -0.042, 0.015], [-0.02, -0.048, 0.012], [0.042, -0.046, 0.015],
    [0.065, 0.009]], 0.004), 0.017, { bevel: 0.0018, holes: [rect(-0.035, -0.04, 0.037, 0.001, 0.016)] });
  m.part('latch', [0, -0.002, -0.058], () => {
    m.use(F.steelDark);
    m.side(slot(0, 0, 0.005, -0.02, 0.004), 0.019, { bevel: 0.001 });
    m.at([0, -0.019, 0.005], null, () => m.cyl(0.006, 0.007, 14));
  });
  m.part('selector', [-0.026, 0.027, 0.031], () => {
    m.use(BLUE);
    m.at([0, 0, 0], [0, -Math.PI / 2, 0], () => m.cyl(0.008, 0.006, 18, 0.001));
    m.at([-0.003, 0, 0], null, () => m.side(slot(0, 0, -0.019, -0.004, 0.0036), 0.004, { bevel: 0.001 }));
    m.use(F.yellow);
    m.at([-0.005, 0, 0], null, () => m.side(slot(-0.002, 0, -0.01, -0.0018, 0.0008), 0.0006, { bevel: 0.0002 }));
  });
}

function furniture(m: Mesher): void {
  // Grip stations run up the hand, the backstrap broadening into the stock.
  m.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => {
    m.use(GRAPHITE);
    m.loft([section(-122, 16, -44, -107), section(-117, 19, -41, -109),
      section(-106, 18, -42, -101), section(-78, 18, -35, -96), section(-54, 19, -27, -90),
      section(-32, 18, -25, -80), section(-22, 17, -23, -79), section(-9, 19, -20, -87),
      section(5, 22, -15, -109), section(18, 22, -12, -122)], { capStart: true, capEnd: true });
    m.use(F.rubber);
    m.loft([section(-127, 16, -45, -105), section(-124, 19, -41, -109), section(-117, 19, -41, -109)], { capStart: true });
  });
  m.use(SLATE);
  m.loft([section(137, 24, 84, 17), section(155, 26, 87, 19), section(180, 26, 87, 26),
    section(224, 24, 86, 30), section(280, 23, 85, 25), section(337, 24, 85, 12),
    section(373, 25, 84, -3), section(392, 25, 82, -6)], { capEnd: true });
  m.use(GRAPHITE);
  m.loft([section(140, 25, 88, 17), section(147, 27, 89, 16), section(154, 26, 87, 18)], { capStart: true });
  m.loft([section(168, 18, 86, 68), section(195, 24, 92, 65), section(221, 25, 93, 64),
    section(331, 24, 92, 64), section(358, 22, 89, 64), section(373, 16, 84, 67)], { capStart: true, capEnd: true });
  m.use(F.rubber);
  m.loft([section(390, 25, 82, -6), section(395, 27, 84, -9), section(407, 27, 83, -9),
    section(413, 23, 80, -6)], { capEnd: true });
  m.mirror(() => {
    m.use(F.black);
    m.at([0.024, 0.03, 0.367], null, () => m.side(slot(-0.009, -0.003, 0.008, 0.003, 0.004), 0.004, { bevel: 0.001 }));
  });
  // Swept carry handle with an open sight channel and reinforced feet.
  m.use(GRAPHITE);
  m.side(poly([[0.133, 0.083], [0.094, 0.124, 0.013], [-0.11, 0.124, 0.012], [-0.158, 0.082],
    [-0.121, 0.082], [-0.1, 0.108, 0.009], [0.076, 0.108, 0.009], [0.093, 0.082]], 0.004),
    0.026, { bevel: 0.003 });
  m.mirror(() => {
    m.use(SLATE);
    m.at([0.0128, 0.116, 0], null, () => m.side(slot(-0.106, 0, 0.09, 0, 0.003), 0.002, { bevel: 0.0007 }));
  });
  aperture(m, 0.138, 0.085, 0.016, 0.00185);
  m.use(BLUE);
  m.at([0, BORE, -0.47], null, () => {
    m.lathe([[0.018, 0.019], [0.024, 0.014], [0.024, -0.012], [0.019, -0.015]], 24);
    m.side(poly([[0.037, 0.018], [0.012, 0.066, 0.005], [-0.008, 0.073, 0.004], [-0.018, 0.018]], 0.002),
      0.012, { holes: [poly([[0.023, 0.026], [0.006, 0.058], [-0.003, 0.059], [-0.008, 0.026]], 0.003)], bevel: 0.001 });
    m.at([0, 0.071, 0.003], null, () => m.front(slot(-0.009, -0.003, 0.009, -0.003, 0.004), 0.016, { bevel: 0.001 }));
    m.mirror(() => m.at([0.009, 0.075, 0.003], [0, 0, -0.23], () => m.side(slot(0, -0.007, 0, 0.009, 0.003), 0.003, { bevel: 0.0007 })));
    m.at([0, 0.076, 0.0055], [-Math.PI / 2, 0, 0], () => m.cyl(0.0027, 0.014, 12, 0.0004));
    m.glow('sight', () => m.at([0, 0.083, 0.0055], null, () => m.cyl(0.0019, 0.005, 12, 0)));
  });
}

/** Hollow roll over two stamped cheeks. The cut-outs expose the barrel. */
function jacket(m: Mesher): void {
  const rear = -0.21, nose = -0.484, r = 0.022, slots = 8, height = 0.0105;
  const step = (rear - nose - 0.018) / slots;
  const holes = Array.from({ length: slots }, (_, i) => {
    const z = rear - 0.009 - (i + 0.5) * step;
    const run = step * 0.39 - height / 2;
    return slot(z - run, 0.001, z + run, 0.001, height / 2, 4);
  });
  m.use(BLUE);
  m.lathe([[r - 0.002, rear], [r, rear], [r, nose], [r - 0.002, nose]], 20, { a0: Math.asin(0.008 / r), a1: Math.PI - Math.asin(0.008 / r), chamfer: 0.0005 });
  // Only the upper sweep above the windows remains curved.
  m.mirror(() => {
    m.at([Math.sqrt(r * r - 0.008 ** 2) - 0.001, 0, 0], null, () => m.side(rect(nose, -0.008, rear, 0.009, 0.002), 0.0022, { holes, bevel: 0.0005 }));
  });
}

function barrel(m: Mesher): void {
  m.at([0, BORE, 0], null, () => {
    m.use(F.barrel);
    m.lathe([[0.017, FRONT + 0.01], [0.017, -0.227], [0.014, -0.25], [0.014, -0.51]], 26);
    jacket(m);
    // Round, three-port compensator. The two webs leave daylight on the sides.
    m.use(F.barrelBlack);
    m.lathe([[0.014, -0.495], [0.02, -0.501], [0.02, -0.515], [0.011, -0.515], [0.01, -0.51], [0, -0.51]], 26);
    for (const z of [-0.532, -0.551, MUZZLE + 0.004]) {
      m.at([0, 0, z], null, () => m.pipe(0.02, 0.0105, 0.008, 26));
    }
    m.use(BLUE);
    for (const roll of [0, Math.PI]) m.at([0, 0, -0.54], [0, 0, roll], () => {
      m.front(poly([[-0.015, 0.013], [-0.009, 0.018], [0.009, 0.018], [0.015, 0.013]], 0.002), 0.061, { bevel: 0.00075 });
    });
  });
  m.use(GRAPHITE);
  const rings = [section(-392, 19, 0, -23), section(-385, 26, 0, -34), section(-377, 27, 0, -36)];
  for (let i = 0; i < 7; i++) {
    const z = -368 + i * 22;
    rings.push(section(z, 25, 0, -31), section(z + 5, 23, 0, -28), section(z + 16, 25, 0, -32));
  }
  rings.push(section(-210, 27, 0, -34), section(-197, 25, 0, -30));
  m.at([0, 0.028, 0], null, () => m.loft(rings, { capStart: true, capEnd: true }));
  m.use(SLATE);
  m.at([0, 0.03, -0.293], null, () => m.side(rect(-0.092, -0.009, 0.094, 0.014, 0.009), 0.048, { bevel: 0.003 }));
}

function drum(m: Mesher): void {
  m.part('drum', [0, 0.004, DRUM_Z], () => {
    m.use(F.blued);
    m.at([0, -0.014, 0], null, () => m.top(rect(-0.019, -0.03, 0.019, 0.03, 0.006), 0.054, { bevel: 0.003 }));
    m.at([0, DRUM_Y, 0], null, () => {
      const h = DRUM_W / 2;
      // Corrugated pressed shell between two rolled rims.
      m.use(BLUE);
      m.surface(96, 4, (u, v, out) => {
        const a = u * Math.PI * 2;
        const r = DRUM_R - 0.004 + Math.cos(16 * a) * 0.002 * Math.sin(v * Math.PI);
        out.set(Math.cos(a) * r, Math.sin(a) * r, (v - 0.5) * DRUM_W);
      }, { wrapU: true });
      for (const side of [0, Math.PI]) m.at([0, 0, 0], [0, side, 0], () => {
        m.use(PARK);
        m.lathe([[0, h], [0.022, h], [0.029, h - 0.003], [0.055, h - 0.003], [0.059, h],
          [0.067, h], [0.07, h + 0.002], [0.076, h + 0.002], [DRUM_R, h], [DRUM_R, h - 0.006], [0.073, h - 0.009]], 40, { chamfer: 0.0007 });
        m.use(F.blued);
        m.at([0, 0, h], null, () => m.cyl(0.022, 0.009, 26));
        for (let i = 0; i < 8; i++) {
          const a = Math.PI * i / 4;
          m.at([0, 0, 0], [0, 0, a], () => {
            m.use(BLUE);
            m.at([0.042, 0, h - 0.003], null, () => m.front(slot(-0.012, 0, 0.012, 0, 0.004), 0.005, { bevel: 0.0015 }));
            m.at([0.063, 0, h], null, () => screw(m, 0.0028));
          });
        }
      });
      m.use(F.steelDark);
      m.at([0, 0, h + 0.005], null, () => m.cyl(0.012, 0.009, 24));
      m.at([0, 0, h + 0.01], [0, 0, -0.35], () => m.front(slot(-0.018, 0, 0.018, 0, 0.004), 0.007, { bevel: 0.0015 }));
      m.at([0, 0.062, h + 0.0004], null, () => m.decal('drum20', 0.043, 0.007, 0xe1c77b));
      for (const [part, color] of [['dartDrum', DART], ['dragonDrum', DRAGON]] as const) {
        m.part(part, [0, 0, 0], () => {
          m.use(color);
          m.lathe([[0.0783, h - 0.001], [0.0783, h - 0.005]], 40);
          m.lathe([[0.0783, -h + 0.005], [0.0783, -h + 0.001]], 40);
        });
      }
    });
  });
}

function buildThresher(kit: Kit): { model: Model; dotLook: NonNullable<ViewDef['mods']>['thresherDot'] } {
  const m = kit.mesher();
  m.bevel = 0.0016;
  receiver(m);
  furniture(m);
  barrel(m);
  drum(m);
  const dotLook = reflex(m, 0.124, -0.02, 0.004, GRAPHITE, F.steelDark);
  m.part('bolt', [0.0228, 0.06, -0.06], () => {
    m.use(F.steelDark);
    m.side(rect(-0.048, -0.016, 0.054, 0.014, 0.005), 0.0038, { bevel: 0.001 });
    m.use(F.blued);
    m.at([0.0019, 0.003, 0], null, () => m.side(slot(-0.04, 0, 0.02, 0, 0.002), 0.001, { bevel: 0.0004 }));
    screwX(m, 0.002, -0.006, -0.028, 1, 0.003);
  });
  m.part('charge', [-0.0256, 0.068, -0.12], () => {
    m.use(BLUE);
    m.at([0, 0, 0], [0, -Math.PI / 2, 0], () => {
      m.lathe([[0, 0.023], [0.007, 0.023], [0.007, 0.016], [0.005, 0.012], [0.005, -0.006]], 20);
      screw(m, 0.003);
    });
  });
  m.part('trigger', [0, -0.0075, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0225, 0.0015], [0.0005, -0.0235, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0068, { bevel: 0.0007 });
  });

  // The shop's weapon light and laser sight (weapons/mods.ts), hidden until fitted. Opposite flanks at the handguard's front.
  sideMount(m, [-0.039, 0.035, -0.352], false);
  sideMount(m, [0.039, 0.035, -0.352], true);
  const model = new Model(m, kit.mats, {
    glows: { sight: [0xff6a2a, 6], dot: OPTIC_GLOWS.dot, torch: TORCH, laser: LASER_GLOW },
    screens: { ammo: [240, 28] },
  });
  lamSocket(model);
  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  model.socket('eject', [0.026, 0.062, -0.06]);
  model.hand('gripR', [0.018, -0.054, 0.072], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.004, -0.004, -0.3]);
  // The palm on the drum's left rim, fingers forward round it.
  model.grasp('drumHold', [-DRUM_R - 0.006, DRUM_Y + 0.01, 0.0], [1, 0.15, 0], [0, -0.3, -0.95], 'drum');
  model.hand('chargeHold', [-0.022, 0.0, 0.004], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'charge');
  return { model, dotLook };
}

function clip(a: Anim): void {
  const P = a.parts;
  // The bolt runs on every shot and is home before the next, five a second.
  const cycle = 0.11;
  const c = a.sinceFire < cycle ? a.sinceFire / cycle : 1;
  const run = Math.sin(c * Math.PI) * BOLT_TRAVEL;
  P.bolt!.position.z += run;
  pullTrigger(a, 0.1, 0.3);
  a.glow('sight', 1);
  a.glow('dot', 1);
  // The muzzle hops and twists a little on each shell, on top of the spring.
  if (a.sinceFire < 0.14) {
    const k = bump(a.sinceFire, 0, 0.14) * a.strength;
    a.gunR.x += k * 0.02;
    a.gunR.z -= k * (a.shots % 2 === 0 ? 0.012 : -0.008);
  }
  // A drum running low rides a little higher in the hand.
  a.gunP.y += (1 - fill(a)) * 0.003;

  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.07;
    a.gunR.x -= k * 0.5;
    a.gunR.z += k * 0.25;
  }

  const p = a.reload;
  if (p < 0) return;
  const empty = a.reloadFromEmpty || a.mag <= 0;
  const out = empty ? seg(p, 0.06, 0.22) : seg(p, 0.06, 0.28);
  const inn = empty ? seg(p, 0.36, 0.52) : seg(p, 0.44, 0.64);
  const d = P.drum!;
  const away = inQuad(out) * (1 - outCubic(inn));
  // It tips forward off the catch, then drops; the new one comes up the same way.
  d.rotation.x -= Math.min(1, away * 3) * 0.4;
  d.position.y -= away * 0.4;
  d.position.z += away * 0.04;
  d.position.x -= away * 0.06;
  if (empty ? p > 0.24 && p < 0.34 : p > 0.3 && p < 0.42) d.visible = false;
  P.latch!.rotation.x -= bump(p, 0.02, 0.1) * 0.5;
  const seat = empty ? (p >= 0.52 ? thud(seg(p, 0.52, 0.64)) : 0) : (p >= 0.64 ? thud(seg(p, 0.64, 0.78)) : 0);
  const rack = empty ? bump(p, 0.74, 0.9) : 0;
  P.charge!.position.z += rack * BOLT_TRAVEL;
  P.bolt!.position.z += rack * BOLT_TRAVEL;

  // Rolled onto its right side so the drum is shown to the shooter.
  const present = hold(p, 0.0, 0.12, empty ? 0.88 : 0.78, 1);
  a.gunR.z -= present * 0.5 + seat * 0.05;
  a.gunR.x += present * 0.2 + seat * 0.06 - rack * 0.06;
  a.gunR.y += present * 0.08;
  a.gunP.x -= present * 0.05;
  a.gunP.y += present * 0.04 + seat * 0.016;
  a.gunP.z += present * 0.05 + rack * 0.02;

  const h = a.left;
  h.fingerRate = 36;
  if (empty) {
    h.to('drumHold', inOut(seg(p, 0.0, 0.06)));
    h.to('pouchL', inOut(seg(p, 0.2, 0.3)));
    h.to('drumHold', inOut(seg(p, 0.34, 0.44)));
    h.to('chargeHold', inOut(seg(p, 0.66, 0.74)));
    h.to('gripL', inOut(seg(p, 0.92, 1)));
    h.shape(HANDS.cup, hold(p, 0.0, 0.06, 0.56, 0.62));
    h.shape(HANDS.pinch, hold(p, 0.68, 0.74, 0.9, 0.94));
  } else {
    h.to('drumHold', inOut(seg(p, 0.0, 0.08)));
    h.to('pouchL', inOut(seg(p, 0.26, 0.38)));
    h.to('drumHold', inOut(seg(p, 0.42, 0.54)));
    h.to('gripL', inOut(seg(p, 0.74, 0.96)));
    h.shape(HANDS.cup, hold(p, 0.0, 0.08, 0.7, 0.78));
  }
}

export function thresherDef(kit: Kit): ViewDef {
  const { model, dotLook } = buildThresher(kit);
  return {
    mods: {
      thresherFlechette: { part: 'dartDrum' },
      thresherDragon: { part: 'dragonDrum' },
      thresherDot: dotLook,
      thresherLight: { part: 'light' },
      thresherLam: { part: 'lam', laser: 'lam' },
    },
    id: 'thresher',
    model,
    irons: 'rearSight',
    pos: [0.15, -0.14, -0.42],
    rot: [0.026, 0.08, 0],
    // ADS: the front post's tip through the carry handle's aperture.
    sight: [0, 0.133, -0.4645], rear: [0, 0.138, 0.085], relief: 0.65,
    recoil: { back: 0.052, lift: 0.01, pitch: 0.075, yaw: 0.014, roll: 0.03, omega: 34, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.05,
    animate: clip,
    readout: a => drawCount(a, 'ammo', 2, 10, '#ffb020'),
  };
}
