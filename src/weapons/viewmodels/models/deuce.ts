/**
 * The Deuce: a side-by-side double twelve-gauge, cut short. A boxlock action in parkerized steel, two fat barrels on a
 * monoblock with a flat rib between them, a walnut beavertail and a low-combed stock. It breaks open on a hinge pin to
 * load: the top lever goes over, the barrels drop, the ejectors throw both empties and two shells go in by hand.
 * The quad adds a second pair under a tall breech. The speed loader seats two shells together
 * and carries two spare clips in a leather cuff on the stock.
 * Origin at the top of the grip.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { poly, rect, slot } from '../kit/shapes';
import { screwX, screwY } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { BREAK } from '../../data';
import { HANDS } from '../poses';
import { pullTrigger, shell12 } from './common';
import { BLUE, BRONZE, DART, loadBand, OXBLOOD, reflex, section, sideMount, walnut } from './shotgunParts';
import { TORCH } from './light';
import { LASER_GLOW, lamSocket } from './laser';
import { OPTIC_GLOWS } from './optics';

const BORE = 0.034;
/** Each barrel's axis sits this far either side of the middle: the two touch along the rib. */
const BX = 0.0168;
const R = 0.0165;
const BREECH = -0.012;
const MUZZLE = -0.46;
const LONG_MUZZLE = -0.7;
/** Just ahead of the walnut beavertail forend: where the short and long front barrel sets swap cleanly. */
const SPLIT = -0.305;
const R_SPLIT = R - 0.0019;
/** The hinge pin, at the front of the action under the barrels. Barrels-part space is measured from it. */
const HY = 0.004;
const HZ = -0.088;
/** The quad's upper pair: its axis, just clear of the lower barrels. */
const UP = BORE + 2 * R + 0.0012;
/** Radians the barrels drop when it breaks open. */
const OPEN = 0.6;
/** Seconds to bring a shell or a clip from the belt to its chambers. */
const FETCH = 0.195;
/** Chamber `i` in the barrels' frame: 0 and 1 the lower pair (right, left, as they fire), 2 and 3 the quad's upper pair. */
const cx = (i: number) => (i % 2 === 0 ? BX : -BX);
const cy = (i: number) => (i < 2 ? BORE : UP) - HY;

function action(m: Mesher): void {
  // Broad fences flow down into a narrow wrist behind the polished boxlock.
  m.use(BLUE);
  m.loft([section(-12, 33, 52, -21, 0.52), section(0, 34, 53, -24, 0.46),
    section(31, 34, 52, -24, 0.46), section(47, 33, 50, -22, 0.52),
    section(60, 31, 46, -21), section(72, 25, 35, -19)], { capStart: true, capEnd: true });
  m.side(poly([[-0.104, 0.003, 0.014], [-0.094, 0.014], [0.023, 0.014],
    [0.016, -0.023], [-0.056, -0.019, 0.018], [-0.095, -0.01, 0.008]], 0.004), 0.061, { bevel: 0.003 });
  m.mirror(() => {
    // Bronze edging around scalloped side locks and a concentric hinge pin.
    m.use(BRONZE);
    const lock = poly([[-0.015, 0.009], [-0.004, 0.031, 0.009], [0.012, 0.04, 0.013],
      [0.044, 0.037, 0.009], [0.051, 0.022, 0.008], [0.046, 0.002, 0.008],
      [0.026, -0.009, 0.012], [-0.031, -0.01, 0.009], [-0.056, 0.001, 0.005]], 0.004);
    m.at([0.0325, 0, 0], null, () => m.side(lock, 0.005, { bevel: 0.001 }));
    m.use(F.steelDark);
    m.at([0.0348, 0.0007, 0.0003], null, () => m.scaled(0.946, () => m.side(lock, 0.0023, { bevel: 0.0008 })));
    m.at([0.03, HY, HZ], [0, Math.PI / 2, 0], () => {
      m.use(BLUE);
      m.lathe([[0, 0.006], [0.011, 0.006], [0.014, 0.004], [0.014, -0.006]], 26);
      m.use(BRONZE);
      m.at([0, 0, 0.006], null, () => m.pipe(0.009, 0.0076, 0.001, 24));
    });
    screwX(m, 0.036, HY, HZ, 1, 0.005);
    screwX(m, 0.0358, 0.002, -0.025, 1, 0.0031, BRONZE);
    screwX(m, 0.0358, 0.031, 0.037, 1, 0.0026, BRONZE);
    m.use(BLUE);
    m.at([BX, BORE, BREECH + 0.009], null, () => m.lathe([[0.013, 0.013], [0.019, 0.003],
      [0.019, -0.006], [0.016, -0.009]], 24, { a0: 0, a1: Math.PI }));
  });
  m.at([-0.0361, 0.02, 0.02], [0, -Math.PI / 2, 0], () => m.decal('deuce', 0.043, 0.011, 0xe7c590));
  m.at([-0.0361, 0.007, 0.02], [0, -Math.PI / 2, 0], () => m.decal('cal12', 0.033, 0.005, 0xbdb5ac));
  m.use(F.blued);
  m.side(poly([[-0.046, -0.016], [-0.035, -0.046, 0.015], [-0.015, -0.056, 0.015],
    [0.023, -0.055, 0.012], [0.049, -0.015]], 0.004), 0.013, {
    holes: [rect(-0.031, -0.05, 0.028, -0.024, 0.012)], bevel: 0.0009 });
  m.use(BRONZE);
  m.at([0, -0.024, 0.014], null, () => m.side(poly([[-0.004, 0.002], [0.004, 0.002],
    [0.002, -0.009, 0.005], [0.006, -0.019], [0.002, -0.019], [-0.004, -0.009, 0.005]], 0.001), 0.006, { bevel: 0.0007 }));
}

function chamber(m: Mesher, name: string, x: number, y: number): void {
  m.part(name, [x, y, BREECH - HZ], () => {
    m.at([0, 0, 0.0006], null, () => shell12(m));
    m.part(name + 'Dart', [0, 0, 0.0006], () => loadBand(m, DART));
  });
}

/** Both tiers share the same figure-eight breech and extractor. */
function breech(m: Mesher, y: number, upper: boolean): void {
  const rear = BREECH - HZ;
  const split = SPLIT - HZ;
  m.mirror(() => {
    m.at([BX, y, 0], null, () => {
      m.use(F.barrel);
      m.lathe([[R, rear], [R, 0.001], [0.0156, -0.027], [R_SPLIT, split]], 26);
      m.use(BLUE);
      m.lathe([[0.011, rear + 0.0004], [0.016, rear + 0.0004], [0.018, rear - 0.002],
        [0.018, 0.019], [0.017, 0.01], [0.016, 0.007]], 28, { chamfer: 0.0006 });
      m.use(BRONZE);
      m.lathe([[0.0104, rear], [0.0115, rear], [0.0115, rear - 0.004]], 24);
      m.use(F.black);
      m.lathe([[0, rear - 0.04], [0.0104, rear - 0.04], [0.0104, rear]], 24);
    });
  });
  m.use(F.steelDark);
  m.at([0, y, rear - 0.033], null, () => m.front(rect(-0.006, -0.014, 0.006, 0.014, 0.003), 0.066, { bevel: 0.001 }));
  m.use(F.steel);
  m.at([0, y, rear], null, () => m.front(slot(0, -0.006, 0, 0.006, 0.003), 0.002, { bevel: 0.0005 }));
  if (upper) {
    m.use(F.steelDark);
    m.mirror(() => m.at([BX, y - 0.017, 0.039], null, () => m.front(rect(-0.009, -0.007, 0.009, 0.007, 0.004), 0.07, { bevel: 0.002 })));
  }
  rib(m, y, rear, split);
  chamber(m, upper ? 'shell2' : 'shell0', BX, y);
  chamber(m, upper ? 'shell3' : 'shell1', -BX, y);
}

function rib(m: Mesher, y: number, rear: number, end: number): void {
  m.use(BLUE);
  m.at([0, y, (rear + end) / 2], null, () => {
    m.front(poly([[-0.006, -0.012], [0.006, -0.012], [0.005, 0.016], [-0.005, 0.016]], 0.002), rear - end, { bevel: 0.0008 });
    m.use(F.steelDark);
    m.at([0, 0.016, 0], null, () => m.box(0.012, 0.002, rear - end, 0.0006));
  });
}

function tips(m: Mesher, y: number, muzzle: number, long: boolean): void {
  const end = muzzle - HZ;
  m.mirror(() => m.at([BX, y, end], null, () => {
    m.use(F.barrel);
    m.lathe([[R_SPLIT, SPLIT - muzzle], [0.014, 0.039], [0.014, 0.014]], 26);
    m.use(long ? F.steelDark : BLUE);
    m.lathe([[0.014, 0.019], [0.0157, 0.016], [0.0157, 0.004], [0.014, 0.001],
      [0.012, 0], [0.0096, 0]], 28, { chamfer: 0.0005 });
    if (long) {
      m.use(BRONZE);
      m.lathe([[0.014, 0.033], [0.0146, 0.032], [0.0146, 0.029], [0.014, 0.028]], 26);
    }
    m.use(F.black);
    m.lathe([[0.0096, 0], [0.0092, 0.003], [0.0092, 0.045], [0, 0.046]], 24);
  }));
  rib(m, y, SPLIT - HZ, end);
  m.at([0, y + 0.018, end + 0.021], null, () => {
    m.use(BRONZE);
    m.cyl(0.003, 0.012, 16);
    m.glow('sight', () => m.cyl(0.0018, 0.0124, 12, 0));
  });
  if (long) {
    m.use(F.steelDark);
    m.mirror(() => m.at([BX, y, -0.49 - HZ], null, () => m.pipe(0.0156, 0.014, 0.011, 24)));
  }
}

function barrels(m: Mesher): void {
  m.part('barrels', [0, HY, HZ], () => {
    const y = BORE - HY;
    const z = (v: number) => v - HZ;
    sideMount(m, [-0.045, y, z(-0.41)], false);
    sideMount(m, [0.045, y, z(-0.41)], true);
    breech(m, y, false);
    m.part('quad', [0, 0, 0], () => breech(m, UP - HY, true));
    for (const long of [false, true]) {
      const end = long ? LONG_MUZZLE : MUZZLE;
      m.part(long ? 'longTips' : 'shortTips', [0, 0, 0], () => {
        tips(m, y, end, long);
        m.part(long ? 'quadLong' : 'quadShort', [0, 0, 0], () => tips(m, UP - HY, end, long));
      });
    }
    // The beavertail rises around both barrels and narrows behind the nose.
    m.at([0, 0, -HZ], null, () => {
      m.use(OXBLOOD);
      m.loft([section(-314, 21, 20, 10), section(-309, 31, 26, 4),
        section(-297, 36, 29, -1), section(-277, 37, 29, -3), section(-242, 36, 28, -3),
        section(-170, 36, 29, -3), section(-137, 37, 30, -4), section(-119, 36, 30, -5),
        section(-108, 32, 24, -5)], { capStart: true, capEnd: true });
      m.use(BLUE);
      m.loft([section(-112, 32, 25, -5), section(-107, 34, 25, -7),
        section(-96, 33, 23, -7), section(-78, 25, 17, -6)], { capStart: true, capEnd: true });
      m.mirror(() => {
        m.use(BRONZE);
        m.at([0.036, 0.013, -0.217], null, () => m.side(slot(-0.06, 0, 0.06, 0, 0.001), 0.0013, { bevel: 0.0004 }));
      });
      m.use(F.steelDark);
      m.at([0, -0.003, -0.206], null, () => m.top(slot(0, -0.027, 0, 0.027, 0.006), 0.004, { bevel: 0.001 }));
    });
    reflex(m, y + R + 0.001, z(-0.14), 0.006, BLUE, BRONZE);
    m.part('shellIn', [BX, y, z(BREECH)], () => {
      shell12(m);
      m.part('dartIn', [0, 0, 0], () => loadBand(m, DART));
    });
    m.part('clipIn', [0, y, z(BREECH)], () => speedClip(m, 'clipShells'));
  });
}

/** Two sprung cups joined by a bronze thumb bow, with the primers exposed. */
function speedClip(m: Mesher, shells?: string): void {
  m.use(BRONZE);
  m.at([0, 0, 0.003], null, () => m.front(poly([[-0.014, -0.005], [0.014, -0.005],
    [0.014, 0.006], [0.008, 0.009], [0.004, 0.018], [-0.004, 0.018], [-0.008, 0.009], [-0.014, 0.006]], 0.002),
    0.004, { bevel: 0.0008, holes: [slot(0, 0.004, 0, 0.012, 0.0026)] }));
  m.use(BLUE);
  m.mirror(() => m.at([BX, 0, 0], null, () => m.lathe([[0.007, 0.001], [0.007, 0.004],
    [0.012, 0.004], [0.012, -0.004], [0.0104, -0.004]], 20, { chamfer: 0.0005 })));
  const pair = () => m.mirror(() => m.at([BX, 0, 0.0005], null, () => shell12(m)));
  if (shells) {
    m.part(shells, [0, 0, 0], () => {
      pair();
      m.part('dartPair', [0, 0, 0], () => m.mirror(() => m.at([BX, 0, 0.0005], null, () => loadBand(m, DART))));
    });
  } else pair();
}

function lever(m: Mesher, name: string, y: number): void {
  m.part(name, [0, y, 0.008], () => {
    m.use(F.steelDark);
    m.top(poly([[-0.007, -0.009], [0.007, -0.009], [0.005, 0.013], [0.017, 0.032, 0.008],
      [0.01, 0.043, 0.007], [-0.006, 0.02, 0.008]], 0.004), 0.006, { bevel: 0.001 });
    screwY(m, 0, 0.003, 0, 0.004, BRONZE);
    m.use(F.blued);
    for (let i = 0; i < 5; i++) m.at([0.005 + i * 0.0014, 0.003, 0.022 + i * 0.0032], [0, 0.4, 0],
      () => m.top(slot(-0.004, 0, 0.004, 0, 0.0007, 3), 0.001, { bevel: 0.0003 }));
  });
}

function top(m: Mesher): void {
  m.part('top', [0, 0, 0], () => {
    m.use(BLUE);
    m.side(poly([[0.016, 0.049], [0.02, 0.055], [0.046, 0.053, 0.006], [0.077, 0.034],
      [0.074, 0.028], [0.04, 0.047]], 0.002), 0.017, { bevel: 0.0015 });
    lever(m, 'lever', 0.055);
  });
  m.part('quadTop', [0, 0, 0], () => {
    m.use(BLUE);
    m.loft([section(-12, 33, 86, 38, 0.55), section(-5, 34, 88, 36, 0.51),
      section(14, 34, 88, 35, 0.56), section(29, 33, 85, 34), section(45, 31, 76, 32),
      section(61, 28, 59, 27), section(75, 22, 40, 22), section(89, 14, 26, 14)], { capStart: true, capEnd: true });
    m.mirror(() => {
      m.use(F.steelDark);
      m.at([BX, UP, BREECH + 0.006], null, () => m.lathe([[0.015, 0.015], [0.019, 0.003], [0.017, -0.006]], 26,
        { a0: 0, a1: Math.PI }));
      screwX(m, 0.0335, UP, 0.012, 1, 0.004, BRONZE);
    });
    lever(m, 'leverQ', 0.09);
  });
}

/** Leather cuff fitted to the rising toe, with two brass clips under loops. */
function carrier(m: Mesher): void {
  m.part('carrier', [0, 0, 0], () => {
    m.use({ ...F.leather, color: 0x382320 });
    m.loft([section(154, 20, 12, -51, 0.8), section(161, 22, 17, -54, 0.8), section(186, 24, 24, -61, 0.75),
      section(311, 26, 22, -101, 0.73, 4, 0.12), section(315, 24, 20, -101, 0.75, 4, 0.12)]);
    const clips = (mark: boolean) => {
      for (const [y, z] of [[-0.016, 0.226], [-0.027, 0.302]] as const) {
        m.at([-0.036, y, z], [0, 0, Math.PI / 2], () => {
          if (mark) {
            m.mirror(() => m.at([BX, 0, 0.0005], null, () => loadBand(m, DART)));
          } else {
            speedClip(m);
            m.use(F.webbing);
            // Stitch the loops to a flat backing inset into the curved cuff.
            m.at([0, -0.014, -0.04], null, () => m.top(rect(-0.023, -0.01, 0.023, 0.01, 0.004),
              0.008, { bevel: 0.0012 }));
            m.mirror(() => m.at([BX, 0, -0.04], null, () => m.pipe(0.012, 0.0092, 0.019, 16)));
          }
        });
      }
    };
    clips(false);
    m.part('dartCuff', [0, 0, 0], () => clips(true));
  });
}

function buildDeuce(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0014;
  action(m);
  walnut(m, true);
  barrels(m);
  top(m);
  carrier(m);
  m.part('trigger', [0, -0.024, -0.004], () => {
    m.use(BRONZE);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0065, { bevel: 0.0007 });
  });

  const model = new Model(m, kit.mats, { glows: { sight: [0xffb43a, 5], dot: OPTIC_GLOWS.dot, torch: TORCH, laser: LASER_GLOW } });
  lamSocket(model);
  // Right barrel first, on the front trigger; the left on the rear. Weapons asks for `muzzle1` on the second shot, and on
  // the quad `muzzle2` and `muzzle3`, the upper pair's.
  model.socket('muzzle', [BX, BORE, MUZZLE - 0.002]);
  model.socket('muzzle1', [-BX, BORE, MUZZLE - 0.002]);
  model.socket('muzzle2', [BX, UP, MUZZLE - 0.002]);
  model.socket('muzzle3', [-BX, UP, MUZZLE - 0.002]);
  model.socket('muzzleLong', [BX, BORE, LONG_MUZZLE - 0.002]);
  model.socket('eject', [0, BORE + 0.01, BREECH]);
  model.hand('gripR', [0.019, -0.06, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('foreL', [-0.004, BORE - R - 0.012 - HY, -0.21 - HZ], 'barrels');
  model.hand('shellHold', [-0.017, 0.0, -0.03], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'shellIn');
  model.hand('clipHold', [-BX - 0.028, 0.004, -0.01], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'clipIn');
  return model;
}

const MUZZLE_SOCKETS = ['muzzle', 'muzzle1', 'muzzle2', 'muzzle3'] as const;

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a);
  a.glow('sight', 1);
  a.glow('dot', 1);
  const mz = (a.mods?.has('deuceLong') ? LONG_MUZZLE : MUZZLE) - 0.002;
  const sockets = a.model?.sockets;
  if (sockets) for (const name of MUZZLE_SOCKETS) if (sockets[name]) sockets[name]!.position.z = mz;
  // Barrels together rock the whole gun up and back, past what the spring does with one.
  const t = a.sinceFire;
  if (a.strength > 1.5 && t < 0.32) {
    const k = bump(t, 0, 0.32) * Math.min(a.strength / 1.8, 1.6);
    a.gunR.x += k * 0.07;
    a.gunP.z += k * 0.018;
  }
  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.08;
    a.gunR.x += k * 0.45;
    a.gunR.z += k * 0.3;
  }
  P.shellIn!.visible = P.clipIn!.visible = false;
  const shells = [P.shell0!, P.shell1!, P.shell2!, P.shell3!];
  const p = a.reload;
  if (p < 0) {
    for (const sh of shells) sh.visible = false;
    return;
  }

  // The reload in seconds of the gun's own timing (BREAK in weapons/data.ts), so a faster reload is the same moves sped up.
  // A hand goes in once a shell, or once a pair with the speed loader: two on the plain gun, four or two on the quad.
  const chambers = a.mods?.has('deuceQuad') ? 4 : 2;
  const per = a.mods?.has('deuceLoader') ? 2 : 1;
  const inserts = chambers / per;
  const T = BREAK.open + BREAK.insert * inserts + BREAK.close;
  const s = p * T;
  /** When the close starts: the stock comes up. */
  const c = T - 0.48;
  const home = (i: number) => BREAK.open + BREAK.insert * (i + 1);

  // Lever over, barrels down on the hinge, held open while it loads, then the stock swung up to shut it.
  const lever = hold(s, 0, 0.09, c + 0.09, c + 0.18) * 0.6;
  P.lever!.rotation.y -= lever;
  P.leverQ!.rotation.y -= lever;
  const shut = s >= c + 0.12 ? thud(seg(s, c + 0.12, c + 0.3)) : 0;
  const drop = inOut(seg(s, 0.075, 0.225)) * (1 - inQuad(seg(s, c, c + 0.12)));
  P.barrels!.rotation.x -= drop * OPEN - shut * 0.02;

  // The ejectors throw the empties up and back over the shoulder; each chamber shows a new shell once its hand is home.
  const out = seg(s, 0.24, 0.39);
  for (let i = 0; i < chambers; i++) {
    const sh = shells[i]!;
    if (s < 0.39) {
      sh.visible = true;
      sh.position.z += inQuad(out) * 0.16 + out * 0.03;
      sh.position.y += out * 0.06;
      sh.position.x += (i % 2 === 0 ? 1 : -1) * out * 0.03;
      sh.rotation.x += out * (3.5 + i * 0.4);
    } else sh.visible = s >= home(Math.floor(i / per));
  }

  // From the belt, past the extractor and home: a shell into its chamber, or the clip onto its pair, which pulls away bare.
  let hand = 0;
  let seat = 0;
  for (let k = 0; k < inserts; k++) {
    const at = home(k);
    if (s > at - FETCH && s < at + (per > 1 ? 0.1 : 0.018)) {
      const first = k * per;
      const sh = per > 1 ? P.clipIn! : P.shellIn!;
      sh.visible = true;
      if (per > 1) P.clipShells!.visible = s < at;
      else sh.visible = s < at;
      const u = inOut(seg(s, at - FETCH, at - 0.06));
      const back = inOut(seg(s, at, at + 0.1));
      sh.position.x += per > 1 ? 0 : cx(first) - BX;
      sh.position.y += cy(first) - cy(0);
      // In the barrels' frame, which hangs open: this is down from the breech and a little ahead, not toward the eye.
      sh.position.x += (1 - u) * -0.05 - back * 0.03;
      sh.position.y += (1 - u) * -0.22 + back * 0.03;
      sh.position.z += (1 - u) * -0.12 + (1 - inOut(seg(s, at - 0.06, at))) * 0.064 + back * 0.05;
      sh.rotation.x += (1 - u) * 1.2;
      sh.rotation.y += (1 - u) * -0.5;
    }
    hand = Math.max(hand, hold(s, at - FETCH, at - FETCH + 0.075, at + 0.015, at + 0.075));
    seat = Math.max(seat, s >= at ? thud(seg(s, at, at + 0.12)) : 0);
  }

  // Brought in and rolled a little so the chambers face the eye; a flick up to dump, and a lift to close.
  const present = hold(s, 0.06, 0.24, c - 0.03, c + 0.21);
  const dump = bump(s, 0.225, 0.45);
  const lift = bump(s, c - 0.03, c + 0.18);
  a.gunR.x += dump * 0.18 + present * 0.05 + lift * 0.14 + shut * 0.03 + seat * 0.015;
  a.gunR.z -= present * 0.28;
  a.gunR.y -= present * 0.06;
  a.gunP.x -= present * 0.03;
  a.gunP.y += present * 0.012 + dump * 0.01 + seat * 0.004;
  a.gunP.z -= present * 0.02;

  const h = a.left;
  h.fingerRate = 42;
  h.to('pouchL', inOut(seg(s, 0.3, 0.405)));
  h.to(per > 1 ? 'clipHold' : 'shellHold', hand);
  h.to('foreL', inOut(seg(s, c - 0.09, c + 0.03)));
  h.shape(HANDS.pinch, hand);
}

export function deuceDef(kit: Kit): ViewDef {
  return {
    id: 'deuce',
    model: buildDeuce(kit),
    pos: [0.14, -0.118, -0.39],
    rot: [0.03, 0.08, 0],
    recoil: { back: 0.07, lift: 0.016, pitch: 0.13, yaw: 0.014, roll: 0.035, omega: 26, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'foreL', pose: HANDS.support },
    heatPerShot: 0.05,
    animate: clip,
    mods: {
      deuceFlechette: { part: 'dartIn', also: ['dartPair', 'dartCuff', 'shell0Dart', 'shell1Dart', 'shell2Dart', 'shell3Dart'] },
      deuceDot: { part: 'rmr', also: 'rmrBase' },
      deuceQuad: {
        part: 'quad', also: ['quadTop', 'quadShort', 'quadLong'], hides: 'top',
        alsoMoves: [{ part: 'rmrBase', y: UP - BORE }, { part: 'rmr', y: UP - BORE }],
      },
      deuceLong: {
        part: 'longTips', hides: 'shortTips', muzzle: 'muzzleLong',
        moves: { part: 'light', z: -0.14 },
        alsoMoves: [{ part: 'lam', z: -0.14 }],
      },
      deuceLoader: { part: 'carrier' },
      deuceLight: { part: 'light' },
      deuceLam: { part: 'lam', laser: 'lam' },
    },
  };
}
