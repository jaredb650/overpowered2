/**
 * The Breacher: a pump twelve-gauge. Parkerized receiver, oiled walnut, a corn-cob forend on a real slide, a slatted
 * heat shield you can see the barrel through, and a toothed breaching choke. The side saddle carries spare shells.
 * The full barrel and the short one accept the same eccentric suppressor.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { circle, poly, rect, slot, type V2 } from '../kit/shapes';
import { rail, screw, screwX } from '../kit/details';
import { bump, hold, inOut, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { GREASE } from '../../mods';
import { HANDS } from '../poses';
import { drawCount, pullTrigger, shell12 } from './common';
import { TORCH } from './light';
import { LASER_GLOW, lamSocket } from './laser';
import { OPTIC_GLOWS } from './optics';
import { BLUE, BRONZE, DART, loadBand, lockingRing, OIL, PARK, reflex, section, sideMount, walnut } from './shotgunParts';

const BORE = 0.03;
const TUBE = 0.0;
const PUMP_TRAVEL = 0.088;

function receiver(m: Mesher): void {
  // Rolled receiver bridge over the open bolt race. The left shell rack sits
  // below a separate lip so the full counter is readable from the hip.
  m.use(PARK);
  m.loft([section(-175, 19, 52, 42), section(-170, 21, 55, 40, 0.46),
    section(15, 21, 55, 40, 0.46), section(33, 20, 53, 40, 0.53)], { capStart: true });
  m.loft([section(23, 21, 54, -19, 0.4), section(39, 21, 52, -20, 0.43),
    section(55, 21, 46, -22, 0.56), section(64, 20, 39, -21), section(71, 18, 32, -18)], { capEnd: true });
  const cheek = rect(-0.174, -0.02, 0.035, 0.045, 0.005);
  m.at([-0.013, 0, 0], null, () => m.side(cheek, 0.016, { bevel: 0.0016 }));
  m.at([0.018, 0, 0], null, () => m.side(cheek, 0.006, { bevel: 0.0011,
    holes: [rect(-0.115, 0.014, -0.02, 0.041, 0.006)] }));
  m.use(F.black);
  m.at([0, 0.012, -0.069], null, () => m.box(0.016, 0.062, 0.205, 0.002));
  m.use(BLUE);
  m.at([0, -0.018, -0.068], null, () => m.top(rect(-0.019, -0.102, 0.019, 0.103, 0.006), 0.008, {
    holes: [rect(-0.012, -0.081, 0.012, 0.003, 0.009)], bevel: 0.001 }));
  m.mirror(() => {
    for (const z of [-0.158, 0.017]) screwX(m, 0.021, -0.006, z, 1, 0.0035);
  });
  m.at([-0.022, 0.043, -0.075], [0, -Math.PI / 2, 0], () => {
    m.use(F.blued);
    m.front(rect(-0.055, -0.008, 0.055, 0.008, 0.005), 0.006, { bevel: 0.001 });
    m.at([0, 0, 0.0032], null, () => m.screen('ammo', 0.094, 0.0082));
  });
  m.at([-0.0211, 0.018, 0.015], [0, -Math.PI / 2, 0], () => m.decal('cal12', 0.036, 0.006, 0xc3b59c));
  m.at([0.0211, 0, -0.074], [0, Math.PI / 2, 0], () => m.decal('crucible', 0.071, 0.007, 0xaca690));
  m.use(F.blued);
  m.side(poly([[-0.038, -0.017], [-0.03, -0.043, 0.012], [-0.016, -0.051, 0.01],
    [0.021, -0.051, 0.01], [0.04, -0.019]], 0.002), 0.013,
    { holes: [rect(-0.026, -0.046, 0.026, -0.021, 0.011)], bevel: 0.00085 });
  m.at([0, -0.027, 0.025], [0, Math.PI / 2, 0], () => m.cyl(0.004, 0.022, 14, 0.0007));
  irons(m);
  m.at([0, 0.0405, 0.061], [-0.91, 0, 0], () => screw(m, 0.004, BRONZE));
}

/** Original ghost ring and protective ears on a dovetailed foot. The web
 * reaches into the bottom of the ring and stops below the clear aperture. */
function irons(m: Mesher): void {
  m.at([0, 0.0535, -0.05], null, () => rail(m, 0.04, -0.15, 0.0212, BLUE));
  m.part('rearSight', [0, 0.0615, 0.04], () => {
    m.use(BLUE);
    m.loft([section(-52, 8, -2, -10), section(-47, 10, -1, -10), section(-14, 10, 1, -10),
      section(8, 11, 1, -12), section(12, 9, -1, -13), section(15, 7, -9, -15)], { capStart: true, capEnd: true });
    m.use(F.blued);
    m.at([0, 0.0015, 0], null, () => m.top(rect(-0.014, -0.015, 0.014, 0.015, 0.004), 0.006, { bevel: 0.001 }));
    m.use(F.steel);
    for (let i = -2; i <= 2; i++) {
      m.at([i * 0.003, 0.0015, 0.015], null, () => m.box(0.0005, i ? 0.0015 : 0.003, 0.0003, 0));
    }
    m.use(F.steelDark);
    m.mirror(() => {
      m.at([0.0115, 0.009, 0], null, () => m.side(poly([[-0.012, -0.006], [0.012, -0.006],
        [0.004, 0.014, 0.003], [-0.004, 0.014, 0.003]], 0.001), 0.0035, { bevel: 0.0007 }));
      screwX(m, 0.013, 0.007, 0, 1, 0.0024);
    });
    m.use(BLUE);
    m.front(poly([[-0.007, 0.003], [0.007, 0.003], [0.003, 0.0137], [-0.003, 0.0137]], 0.0008),
      0.005, { bevel: 0.00055 });
    m.at([0, 0.018, 0], null, () => {
      m.use(F.steelDark);
      m.lathe([[0.0035, 0.0016], [0.0039, 0.002], [0.0059, 0.002], [0.0062, 0.0015],
        [0.0062, -0.002], [0.0035, -0.002], [0.0035, 0.0016]], 32, { chamfer: 0.00025 });
      m.glow('sight', () => {
        for (const a of [0.5, 1.15, 1.85]) m.at([Math.cos(a * Math.PI) * 0.0049, Math.sin(a * Math.PI) * 0.0049, 0.0021],
          null, () => m.cyl(0.0007, 0.0004, 12, 0));
      });
    });
  });
}

/** Twelve individual curved slats crimped over longitudinal rails. */
function trenchShield(m: Mesher): void {
  m.use(PARK);
  for (let i = 0; i < 12; i++) {
    const z = -0.222 - i * 0.0275;
    m.at([0, 0, z], null, () => m.lathe([[0.0161, 0.0065], [0.0179, 0.0065], [0.0185, 0.0054],
      [0.0185, -0.0054], [0.0179, -0.0065], [0.0161, -0.0065], [0.0161, 0.0065]], 18,
      { a0: -0.42, a1: Math.PI + 0.42, chamfer: 0.00025 }));
  }
  m.use(BLUE);
  for (const a of [-0.38, Math.PI / 2, Math.PI + 0.38]) {
    m.at([Math.cos(a) * 0.0175, Math.sin(a) * 0.0175, -0.372], [0, 0, a],
      () => m.front(rect(-0.0014, -0.003, 0.0014, 0.003, 0.001), 0.324, { bevel: 0.00045 }));
  }
  for (const z of [-0.215, -0.529]) m.at([0, 0, z], null, () => {
    m.lathe([[0.0117, 0.006], [0.0194, 0.005], [0.0194, -0.005], [0.0117, -0.006]], 24,
      { a0: -0.56, a1: Math.PI + 0.56, chamfer: 0.00065 });
    m.mirror(() => screwX(m, 0.0191, 0, 0, 1, 0.0026));
  });
}

function breacher(m: Mesher): void {
  m.part('breacher', [0, 0, 0], () => {
    m.use(PARK);
    m.lathe([[0.0115, -0.625], [0.0145, -0.628], [0.0145, -0.666], [0.0153, -0.669],
      [0.0153, -0.673], [0.0098, -0.673], [0.0095, -0.668], [0.0095, -0.633], [0, -0.633]], 28);
    for (let i = 0; i < 4; i++) {
      m.at([0, 0, -0.683], [0, 0, i * Math.PI / 2 + Math.PI / 4], () => {
        const tooth: V2[] = [];
        for (const r of [0.0146, 0.0104]) {
          for (let j = 0; j <= 6; j++) {
            const a = (j - 3) * (r > 0.012 ? 0.155 : -0.155);
            tooth.push([Math.cos(a) * r, Math.sin(a) * r]);
          }
        }
        m.front(tooth, 0.024, { bevel: 0.0008 });
      });
    }
    m.use(F.black);
    m.mirror(() => {
      for (const z of [-0.64, -0.652]) m.at([0.0144, 0, z], null,
        () => m.side(slot(0.001, -0.004, -0.001, 0.004, 0.0022), 0.001, { bevel: 0.0004 }));
    });
  });
}

function barrel(m: Mesher, short: boolean): void {
  const end = short ? -0.456 : -0.634;
  const band = short ? -0.428 : -0.522;
  m.at([0, BORE, 0], null, () => {
    m.use(F.barrel);
    m.lathe([[0.016, -0.168], [0.016, -0.2], [0.0136, -0.214], [0.0123, end + 0.04], [0.0123, end]], 28);
    if (short) {
      m.use(F.steel);
      m.lathe([[0.0122, end + 0.007], [0.013, end + 0.006], [0.013, end], [0.0096, end]], 24);
      m.use(F.black);
      m.lathe([[0.0096, end], [0.009, end + 0.026], [0, end + 0.026]], 20);
    } else {
      trenchShield(m);
      breacher(m);
    }
    // The ramp starts inside the sleeve and clears the suppressor spine.
    const z = short ? -0.444 : -0.6685;
    const y = short ? 0.031 : 0.028;
    m.use(BLUE);
    m.at([0, 0, z], null, () => {
      if (short) m.lathe([[0.012, 0.017], [0.014, 0.013], [0.014, -0.005], [0.012, -0.007]], 24);
      m.side(poly([[0.02, 0.011], [0.003, y], [-0.004, y], [-0.004, 0.011]], 0.001), 0.0042, { bevel: 0.0006 });
      m.at([0, y, 0], null, () => {
        m.cyl(0.0022, 0.007, 16, 0.0005);
        m.glow('sight', () => m.cyl(0.0014, 0.0074, 12, 0));
      });
    });
  });
  const tip = short ? -0.455 : -0.602;
  m.use(F.blued);
  m.lathe([[0.0136, -0.17], [0.0136, tip + 0.024], [0.0155, tip + 0.021], [0.0155, tip + 0.004],
    [0.013, tip], [0.009, tip], [0.008, tip + 0.002], [0, tip + 0.002]], 26, { chamfer: 0.0006 });
  lockingRing(m, tip + 0.013, 0.0166, 0.013, 22);
  m.at([0, 0.015, band], null, () => {
    m.use(PARK);
    m.front(slot(0, -0.015, 0, 0.015, 0.0178, 12), 0.016, { bevel: 0.0008,
      holes: [circle(0, 0.015, 0.0123, 24), circle(0, -0.015, 0.0135, 24)] });
    m.mirror(() => screwX(m, 0.0178, 0, 0, 1, 0.0032));
  });
}

function choke(m: Mesher): void {
  m.part('choke', [0, BORE, 0], () => {
    m.use(F.steelDark);
    m.lathe([[0.012, -0.622], [0.0148, -0.626], [0.0148, -0.661], [0.013, -0.668],
      [0.0118, -0.723], [0.0126, -0.733], [0.0126, -0.749], [0.011, -0.752], [0.0085, -0.752]], 28);
    lockingRing(m, -0.643, 0.016, 0.024, 24);
    m.use(BRONZE);
    m.lathe([[0.012, -0.73], [0.013, -0.732], [0.013, -0.736], [0.012, -0.738]], 24);
    m.use(F.black);
    m.lathe([[0.0085, -0.752], [0.0078, -0.734], [0.009, -0.696], [0, -0.696]], 20);
  });
}

/** An eccentric stack of rounded baffles. The expansion chamber hangs
 * below the bore so the front bead clears the full length of the can. */
function suppressor(m: Mesher): void {
  m.part('can', [0, BORE, -0.63], () => {
    m.use(BLUE);
    m.lathe([[0.012, 0.004], [0.0145, 0.002], [0.0145, -0.028], [0.012, -0.031]], 24);
    lockingRing(m, -0.012, 0.0158, 0.014, 24);
    // The sight line falls past the bead. Lower the last baffles to clear it even on the long choke.
    const rib = (z: number, r = 0) => {
      const drop = 4.5 * Math.max(0, (-z - 200) / 140);
      return section(z, 29 + r, 17 + r - drop, -53 - r, 0.61, 0, -0.085);
    };
    const stack = [rib(-341, -1)];
    for (let i = 0; i < 10; i++) {
      const z = -339 + i * 30;
      stack.push(rib(z), rib(z + 4, 0.5), rib(z + 25, 0.5), rib(z + 27), rib(z + 28, -1.7));
    }
    stack.push(rib(-38), rib(-32, -2), section(-23, 17, 14, -22), section(-21, 14, 14, -14));
    m.use({ ...F.anodized, wear: 0.15 });
    m.loft(stack, { capEnd: true });
    m.use(F.steelDark);
    const outline = rib(-341).map(([x, y]): V2 => [x, y]);
    m.at([0, 0, -0.341], null, () => m.front(outline, 0.01, { bevel: 0.001, holes: [circle(0, 0, 0.0103, 24)] }));
    m.use(F.black);
    m.lathe([[0.0103, -0.346], [0.0098, -0.309], [0, -0.309]], 20);
    for (const x of [-0.014, 0.014]) m.at([x, -0.034, -0.346], [0, Math.PI, 0], () => screw(m, 0.0035));
    m.mirror(() => {
      m.use(F.blued);
      m.at([0.029, -0.022, -0.189], null, () => m.side(slot(-0.14, 0, 0.14, 0, 0.004), 0.004, { bevel: 0.001 }));
    });
  });
}

function saddle(m: Mesher): void {
  m.at([-0.023, 0.004, -0.076], null, () => {
    m.use(BLUE);
    m.side(rect(-0.058, -0.02, 0.058, 0.021, 0.007), 0.006, { bevel: 0.0015 });
    const rack = (marks: boolean) => {
      for (let i = 0; i < 4; i++) {
        m.at([-0.012, 0.026, -0.039 + i * 0.026], [-Math.PI / 2, 0, 0], () => {
          if (marks) return loadBand(m, DART);
          shell12(m);
          m.use(F.copper);
          m.at([0, 0, 0.0006], null, () => m.cyl(0.0034, 0.0005, 12, 0));
          m.use(F.webbing);
          m.lathe([[0.0094, -0.03], [0.0114, -0.031], [0.0114, -0.048], [0.0094, -0.049]], 20);
        });
      }
    };
    rack(false);
    m.part('dartRack', [0, 0, 0], () => rack(true));
  });
}

function pump(m: Mesher): void {
  m.part('pump', [0, TUBE, -0.325], () => {
    // Corn-cob grooves fade into the flats under the barrel.
    const ring = (z: number, r: number) => section(z, r, 15, -r - 1, 0.83);
    const rings = [ring(-89, 18), ring(-86, 23), ring(-80, 25), ring(-74, 25)];
    for (let i = 0; i < 8; i++) {
      const z = -71 + i * 17.2;
      rings.push(ring(z, 24), ring(z + 2, 21), ring(z + 8, 21), ring(z + 10, 24), ring(z + 14, 24.5));
    }
    rings.push(ring(70, 25), ring(76, 27), ring(81, 26), ring(85, 19));
    m.use(OIL);
    m.loft(rings, { capStart: true, capEnd: true });
    m.use(F.blued);
    m.lathe([[0.017, -0.086], [0.017, -0.091], [0.014, -0.093]], 22);
    m.mirror(() => m.at([0.015, 0, 0.138], null, () => m.box(0.002, 0.009, 0.116, 0.0007)));
    m.part('greaseBars', [0, 0, 0], () => {
      m.use(F.steel);
      m.mirror(() => m.at([0.0156, 0, 0.138], null, () => m.side(slot(-0.055, 0, 0.055, 0, 0.005), 0.003, { bevel: 0.0006 })));
      m.use(BRONZE);
      m.lathe([[0.014, 0.096], [0.018, 0.094], [0.018, 0.084], [0.016, 0.08]], 24);
    });
  });
}

function buildShotgun(kit: Kit): { model: Model; dotLook: NonNullable<ViewDef['mods']>['shotgunDot'] } {
  const m = kit.mesher();
  m.bevel = 0.0014;
  receiver(m);
  walnut(m, false);
  m.part('barrelFull', [0, 0, 0], () => barrel(m, false));
  m.part('sawedOff', [0, 0, 0], () => barrel(m, true));
  choke(m);
  suppressor(m);
  saddle(m);
  pump(m);
  const dotLook = reflex(m, 0.0615, -0.055, 0.006, BLUE, BRONZE);
  m.part('bolt', [0, BORE - 0.002, -0.068], () => {
    m.use(F.steelDark);
    m.at([0.011, 0, 0], null, () => m.side(rect(-0.052, -0.015, 0.053, 0.015, 0.008), 0.006, { bevel: 0.001 }));
    m.use(F.blued);
    m.at([0.014, 0.006, 0], null, () => m.side(slot(-0.039, 0, 0.01, 0, 0.002), 0.001, { bevel: 0.0004 }));
    m.part('greaseBolt', [0, 0, 0], () => {
      m.use(F.steel);
      m.at([0.014, 0, 0], null, () => m.side(rect(-0.051, -0.015, 0.053, 0.015, 0.007), 0.002, { bevel: 0.0006 }));
      m.use(BLUE);
      for (let i = 0; i < 5; i++) m.at([0.015, 0, -0.01 + i * 0.008], null, () => m.side(slot(-0.003, -0.008, 0.003, 0.008, 0.0016), 0.0006, { bevel: 0.00025 }));
      screwX(m, 0.015, 0, -0.03, 1, 0.0035, BRONZE);
    });
  });

  m.part('trigger', [0, -0.018, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0065, { bevel: 0.0007 });
  });
  // The shell in the hand during a reload. Its part origin is the head of the shell.
  m.part('shell', [0, -0.03, -0.1], () => {
    shell12(m);
    m.part('dartShell', [0, 0, 0], () => loadBand(m, DART));
  });
  sideMount(m, [-0.034, 0.019, -0.517], false);
  sideMount(m, [0.034, 0.019, -0.517], true);

  const model = new Model(m, kit.mats, {
    glows: { sight: [0x9cff3a, 6], dot: OPTIC_GLOWS.dot, torch: TORCH, laser: LASER_GLOW },
    screens: { ammo: [240, 22] },
  });
  lamSocket(model);
  model.socket('muzzle', [0, BORE, -0.702]);
  model.socket('muzzleChoke', [0, BORE, -0.756]);
  model.socket('muzzleSawed', [0, BORE, -0.46]);
  // On the suppressor itself so muzzle flash and tracers ride along onto the sawn-off stub or extended choke.
  model.socket('muzzleCan', [0, 0, -0.350], [0, 0, 0], 'can');
  model.socket('eject', [0.022, 0.03, -0.065]);
  model.hand('gripR', [0.019, -0.06, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('pumpL', [-0.002, -0.0235, -0.012], 'pump');
  model.hand('shellHold', [-0.017, 0.0, -0.03], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'shell');
  return { model, dotLook: { ...dotLook, hides: 'rearSight' } };
}

/** Time to get one shell from the pouch to the port, as a fraction of the reload. */
const FETCH = 0.13;
/** Reload fractions the foley says a shell goes home. */
const SHELLS = [0.12, 0.34, 0.56] as const;

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a);
  // Hand-cycled: the off hand throws the pump between shots, deliberately. With Greased bolt (`shotgunBolt`), the whole
  // cycle and its foley (mods.ts) run at GREASE (75%): back at 0.20 s, home at 0.35 s, fitting inside the 0.4125 s refire.
  const cycle = a.mods?.has('shotgunBolt') ? GREASE : 1;
  const t = a.sinceFire / cycle;
  let rack = t < 0.48 ? hold(t, 0.13, 0.27, 0.31, 0.47) : 0;
  a.gunP.z += rack * 0.012;
  a.gunR.z -= rack * 0.035;
  a.gunR.x += rack * 0.012;
  a.glow('sight', 1);
  a.glow('dot', 1);

  if (a.draw < 1) rack = Math.max(rack, hold(a.draw, 0.3, 0.58, 0.62, 0.95));

  P.shell!.visible = false;
  const p = a.reload;
  if (p >= 0) {
    // The gun rolls onto its right side to show the port, and rests on a slight rise as each shell goes in.
    const dynamic = a.reloadShells > 0;
    const count = dynamic ? a.reloadShells : SHELLS.length;
    const fetch = dynamic ? a.reloadStep * 0.72 : FETCH;
    const presentIn = dynamic ? Math.min(0.09, a.reloadStart * 0.85) : 0.09;
    const presentEnd = dynamic ? a.reloadStart + count * a.reloadStep : 0.68;
    const presentOut = dynamic ? Math.min(1, presentEnd + (a.reloadFromEmpty ? 0.06 : Math.max(0.04, 1 - presentEnd))) : 0.8;
    const present = hold(p, 0, presentIn, presentEnd, presentOut);
    const pushOut = dynamic ? a.reloadStep * 0.18 : 0.05;
    const seatDur = dynamic ? a.reloadStep * 0.35 : 0.09;
    let seat = 0;
    let hand = 0;
    for (let i = 0; i < count; i++) {
      const at = dynamic ? a.reloadStart + (i + 0.72) * a.reloadStep : SHELLS[i]!;
      const k = seg(p, at - fetch, at);
      if (p > at - fetch && p < at + pushOut) {
        const pushEnd = dynamic ? pushOut * 0.25 : 0.012;
        P.shell!.visible = p < at + pushEnd;
        const u = inOut(k);
        const sh = P.shell!;
        // Up from the belt, then pushed forward past the carrier.
        sh.position.x += (1 - u) * -0.16;
        sh.position.y += (1 - u) * -0.3 - 0.014 * u;
        sh.position.z += (1 - u) * 0.12 + (p > at ? seg(p, at, at + pushEnd) * -0.05 : 0);
        sh.rotation.x += (1 - u) * 1.3;
        sh.rotation.y += (1 - u) * -0.5;
        hand = Math.max(hand, hold(p, at - fetch, at - fetch + fetch * 0.38, at + pushOut * 0.6, at + pushOut * 1.4));
      }
      seat = Math.max(seat, p >= at ? thud(seg(p, at, at + seatDur)) : 0);
    }
    a.gunR.z -= present * 0.62;
    a.gunR.x += present * 0.2 + seat * 0.022;
    a.gunR.y -= present * 0.1;
    a.gunP.x -= present * 0.03;
    a.gunP.y += present * 0.05 + seat * 0.005;
    a.gunP.z += present * 0.05;

    if (!dynamic || a.reloadFromEmpty) {
      const rackStart = dynamic ? presentEnd : 0.8;
      const rackEnd = dynamic ? Math.min(0.98, rackStart + (1 - rackStart) * 0.92) : 0.98;
      const last = bump(p, rackStart, rackEnd);
      rack = Math.max(rack, last);
      a.gunR.x -= last * 0.04;
      a.gunP.z += last * 0.01;
    }

    a.left.fingerRate = 42;
    a.left.to('shellHold', hand);
    a.left.shape(HANDS.pinch, hand);
  }
  P.pump!.position.z += rack * PUMP_TRAVEL;
  P.bolt!.position.z += rack * PUMP_TRAVEL;
}

export function shotgunDef(kit: Kit): ViewDef {
  const { model, dotLook } = buildShotgun(kit);
  return {
    id: 'shotgun',
    model,
    pos: [0.142, -0.112, -0.395],
    rot: [0.03, 0.08, 0],
    // ADS: the bead through the ghost ring.
    sight: [0, 0.058, -0.6685], rear: [0, 0.0795, 0.0421], relief: 0.81,
    recoil: { back: 0.062, lift: 0.012, pitch: 0.1, yaw: 0.012, roll: 0.03, omega: 30, zeta: 0.52 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'pumpL', pose: HANDS.support },
    heatPerShot: 0.09,
    animate: clip,
    readout: a => drawCount(a, 'ammo', 0, a.magSize, '#9cff3a'),
    mods: {
      // Reflex sight before sawed-off so fitting both uses the red dot's ADS sight picture.
      // The short barrel also supplies an aim point but still uses the ring.
      shotgunDot: dotLook,
      // Suppressor first among muzzle mods so its muzzle socket (`muzzleCan`, parented to `can`) wins whenever fitted, and rides along
      // when `shotgunSawedOff` pulls `can` back onto the sawn-off crown or `shotgunChoke` extends it to the choke tip.
      shotgunCan: { part: 'can', hides: 'breacher', muzzle: 'muzzleCan' },
      shotgunChoke: { part: 'choke', hides: 'breacher', muzzle: 'muzzleChoke', moves: { part: 'can', z: -0.118 } },
      shotgunSawedOff: {
        part: 'sawedOff', hides: 'barrelFull', muzzle: 'muzzleSawed',
        sight: [0, 0.061, -0.444], rear: [0, 0.0795, 0.0421], relief: 0.65,
        moves: { part: 'light', z: 0.072 },
        alsoMoves: [{ part: 'lam', z: 0.072 }, { part: 'can', z: 0.178 }],
      },
      shotgunBolt: { part: 'greaseBolt', also: 'greaseBars' },
      shotgunFlechette: { part: 'dartRack', also: 'dartShell' },
      shotgunLight: { part: 'light' },
      shotgunLam: { part: 'lam', laser: 'lam' },
    },
  };
}

