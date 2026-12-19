/** Gimlet M203. The barrel, support hand and inserted round share the same sliding breech. */
import { bump, hold, inOut, seg } from '../curves';
import type { Anim, ViewDef } from '../def';
import { knurl, screw, screwX } from '../kit/details';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import type { Model } from '../kit/model';
import { poly, rect, slot, type P2 } from '../kit/shapes';
import { HANDS } from '../poses';
import { GUARD_REAR } from './gimletReceiver';

const BORE = -0.008;
const BACK = GUARD_REAR - 0.026;
const BREECH = -0.065;
const LENGTH = 0.235;
const TRAVEL = 0.104;
const LEAF_X = -0.044;
const HINGE_Y = 0.054;
const ZERO = 0.0215;
const BODY = { ...F.anodized, wear: 0.19 };
const SLEEVE = { ...F.polymer, wear: 0.04 };

export const leafSight: NonNullable<ViewDef['launcherSight']> = {
  requires: 'gimletHeatShield', part: 'glLeaf', rear: null, relief: 0.425,
  sight: [LEAF_X, HINGE_Y + ZERO, BACK],
};

/** One stamped opening. The five pairs of points are cut into the metal itself. */
function ladder(m: Mesher): void {
  const edge: P2[] = [[0.0042, 0.011]];
  const rows = [ZERO, 0.026, 0.031, 0.0365, 0.0425];
  for (const y of rows) edge.push([0.0042, y - 0.0014], [0.00165, y, 0.00008], [0.0042, y + 0.0014]);
  edge.push([0.0042, 0.047]);
  const opening = poly([...edge, ...edge.slice().reverse().map(([x, y, r]): P2 => [-x, y, r])], 0.00024, 2);
  m.use(BODY);
  m.front(poly([[-0.0072, 0], [0.0072, 0], [0.0072, 0.0474], [0.0056, 0.049],
    [-0.0056, 0.049], [-0.0072, 0.0474]], 0.00035), 0.0016, { bevel: 0.00015, holes: [opening] });

  // The enamel is on the rear face. Keep the numerals upright on both sides of the window.
  m.use(F.white);
  for (const x of [-0.0057, 0.0057]) {
    const stroke = (y: number, w: number, h: number, dx = 0) =>
      m.at([x + dx, y, 0.00088], null, () => m.box(w, h, 0.00018, 0));
    m.glow('leaf', () => stroke(ZERO, 0.003, 0.00085));
    const one = rows[1]!, two = rows[3]!;
    for (const y of [one, two]) stroke(y, 0.00295, 0.00042);
    stroke(one + 0.0016, 0.00042, 0.0022);
    stroke(one + 0.0025, 0.00065, 0.0004, -0.00032);
    for (const dy of [0.00065, 0.00165, 0.00265]) stroke(two + dy, 0.00155, 0.0004);
    stroke(two + 0.00215, 0.0004, 0.001, 0.00058);
    stroke(two + 0.00115, 0.0004, 0.001, -0.00058);
  }
  m.use(F.steelDark);
  m.at([0, 0.0062, 0.0018], null, () => m.cyl(0.0042, 0.0024, 20, 0.00048));
  m.use(F.black);
  m.at([0, 0.0062, 0.003], [0, 0, 0.64], () => m.box(0.0076, 0.0009, 0.00016, 0));
}

function leaf(m: Mesher): void {
  // Child of the launcher, dressed by the shield. The offset shoe carries a shallow channel for the folded leaf.
  m.part('glShoe', [LEAF_X, HINGE_Y - BORE, 0], () => {
    m.use(BODY);
    m.front(poly([[0.008, -0.003], [0.014, -0.003], [0.017, -0.015], [0.021, -0.015],
      [0.026, 0.002], [0.008, 0.003]], 0.001), 0.014);
    m.at([0, -0.003, -0.024], null, () => m.top(rect(-0.009, -0.026, 0.009, 0.027, 0.001), 0.0016,
      { bevel: 0.0003, holes: [rect(-0.006, -0.018, 0.006, 0.015, 0.0015)] }));
    m.mirror(() => m.at([0.0085, -0.0007, -0.024], null, () => m.box(0.0015, 0.006, 0.052, 0.0004)));
    m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.003, 0.022, 16, 0.0003));
    m.at([-0.011, 0, 0], [0, Math.PI / 2, 0], () => {
      m.cyl(0.0032, 0.004, 20, 0.0003);
      knurl(m, 0.0035, 0.0034, F.steelDark, 14, 0.00035);
    });
    m.at([0.018, -0.002, 0.007], null, () => screw(m, 0.002));
    m.part('glLeaf', [0, 0, 0], () => ladder(m));
  });
}

function barrel(m: Mesher): void {
  m.part('glTube', [0, 0, BREECH], () => {
    m.use(BODY);
    m.lathe([[0.0203, 0, 0], [0.025, 0], [0.025, -0.013], [0.023, -0.016],
      [0.023, -0.21], [0.024, -0.212], [0.024, -LENGTH + 0.003], [0.022, -LENGTH],
      [0.0202, -LENGTH, 0], [0.0202, 0, 0]], 32);
    m.use(F.black);
    m.at([0, 0, -0.115], null, () => m.pipe(0.0204, 0.0199, 0.224, 32));
    m.at([0, 0, -0.111], null, () => m.cyl(0.02, 0.001, 28, 0));
    m.use(F.steelDark);
    for (const z of [-0.006, -0.214, -0.22]) m.at([0, 0, z], null, () => m.pipe(0.0252, 0.023, 0.0022, 28));
    // A molded ribbed sleeve with rounded lands, exposed barrel and a flared rear stop.
    m.use(SLEEVE);
    m.lathe([[0.0228, -0.019], [0.029, -0.019], [0.031, -0.024], [0.031, -0.031],
      [0.027, -0.037], [0.027, -0.16], [0.029, -0.166], [0.029, -0.173], [0.0228, -0.177]], 28);
    for (let i = 0; i < 13; i++) {
      const z = -0.039 - i * 0.0097;
      m.lathe([[0.0268, z], [0.0293, z - 0.0015], [0.0293, z - 0.0058], [0.0268, z - 0.0072]], 28);
    }
  });
}

function caseShell(m: Mesher): void {
  m.use(F.anodizedGrey);
  m.lathe([[0, 0, 0], [0.0203, 0], [0.0203, -0.003], [0.0184, -0.004], [0.0194, -0.007],
    [0.0194, -0.039], [0.0178, -0.039], [0.0178, -0.004], [0, -0.004, 0]], 24);
  m.use(F.brass);
  m.cyl(0.007, 0.0018);
  m.use(F.steelDark);
  m.cyl(0.003, 0.0022);
}

export function launcher(m: Mesher): void {
  m.part('gl', [0, BORE, BACK], () => {
    m.use(BODY);
    m.side(poly([[0.021, 0.02], [0.012, -0.013], [-0.001, -0.02], [-0.052, -0.02],
      [BREECH + 0.002, -0.014], [BREECH + 0.002, 0.025], [0.015, 0.025]], 0.004), 0.042, { bevel: 0.003 });
    // Bridge and slide guides stay on the rifle when the tube runs forward.
    m.at([0, 0.029, -0.095], null, () => m.box(0.031, 0.014, 0.215, 0.002));
    m.mirror(() => {
      m.use(F.steelDark);
      m.at([0.017, 0.025, -0.099], null, () => m.box(0.006, 0.008, 0.209, 0.001));
      m.use(F.black);
      m.at([0.0201, 0.025, -0.104], null, () => m.side(slot(-0.092, 0, 0.092, 0, 0.0011), 0.0004));
      m.use(F.parkerized);
      m.at([0.021, 0.012, -0.021], null, () => m.side(rect(-0.034, -0.007, 0.034, 0.007, 0.003), 0.003));
      for (const z of [0.006, -0.048]) screwX(m, 0.0225, 0.012, z, 1, 0.003);
      screwX(m, 0.021, -0.008, -0.028, 1, 0.0035);
    });
    m.use(F.steelDark);
    m.at([0, 0, BREECH + 0.002], null, () => m.cyl(0.0228, 0.004, 24));
    m.part('glLatch', [-0.024, 0.013, -0.044], () => {
      m.use(BODY);
      m.side(poly([[0.005, 0.005], [-0.015, 0.005], [-0.036, -0.005], [-0.036, -0.014],
        [-0.024, -0.014], [-0.012, -0.005], [0.005, -0.005]], 0.002), 0.006);
      screwX(m, -0.003, 0, 0, -1, 0.003);
      m.use(F.polymerGrey);
      for (let i = 0; i < 4; i++) m.at([-0.003, -0.009, -0.026 - i * 0.0026], null, () => m.box(0.0016, 0.007, 0.0012, 0.0003));
    });
    m.use(BODY);
    m.side(rect(-0.047, -0.05, 0.016, -0.012, 0.01), 0.012, {
      holes: [rect(-0.043, -0.046, 0.012, -0.016, 0.007)], bevel: 0.001,
    });
    m.part('glTrigger', [0, -0.017, -0.022], () => {
      m.use(F.steelDark);
      m.side(poly([[0, 0], [0.007, 0], [0.009, -0.013], [0.004, -0.023],
        [-0.004, -0.026], [0, -0.021], [0.003, -0.012]], 0.0015), 0.007);
    });
    barrel(m);
    leaf(m);
    m.part('glSpent', [0, 0, BREECH], () => caseShell(m));
    m.part('glRound', [0, 0, BREECH], () => {
      caseShell(m);
      m.use(F.olive);
      m.lathe([[0, -0.037], [0.0192, -0.037], [0.0192, -0.054], [0.0178, -0.062],
        [0.013, -0.071], [0.007, -0.077], [0, -0.079, 0]], 24);
      m.use(F.yellow);
      m.at([0, 0, -0.05], null, () => m.cyl(0.0196, 0.006, 24));
      m.use(F.copper);
      m.at([0, 0, -0.041], null, () => m.cyl(0.0198, 0.003, 24));
    });
  });
}

export function launcherSockets(model: Model): void {
  model.socket('muzzle1', [0, 0, -LENGTH], [0, 0, 0], 'glTube');
  model.hand('glGrip', [0.018, -0.081, -0.102], [0, -1, 0.03], [-0.26, -0.08, -0.96]);
  model.support('glHold', [-0.001, -0.029, -0.072], 'glTube');
  model.grasp('glLoad', [-0.015, -0.021, -0.014], [0.62, 0.78, 0], [0.8, -0.28, -0.48], 'glRound');
}

const launchGrip = HANDS.foregrip.slice();
launchGrip.set([0.12, 0.53, 0.52, -0.32], 4);

export function animateLauncher(a: Anim, raised: number): void {
  const P = a.parts;
  P.glRound!.visible = P.glSpent!.visible = false;
  P.glLeaf!.rotation.x = (raised - 1) * Math.PI / 2;
  if (!a.mods?.has('gimletGl')) return;
  a.left.to('glHold', 1);
  // Shift the firing hand around the magazine to the second trigger, clearing the rifle guard on the way.
  a.right.to('glGrip', raised);
  const reach = 4 * raised * (1 - raised);
  a.right.nudge.x += 0.032 * reach;
  a.right.nudge.y -= 0.028 * reach;
  a.right.shape(launchGrip, raised);
  a.right.shape(HANDS.open, 0.7 * reach);
  const hip = raised * (1 - a.aim);
  a.gunR.x += hip * 0.105;
  a.gunR.z -= hip * 0.34;
  a.gunP.x -= hip * 0.035;
  a.gunP.y += hip * 0.012;
  if (!a.alt) return;

  const kick = bump(a.sinceFire, 0, 0.105);
  const recover = bump(a.sinceFire, 0.105, 0.24);
  a.gunP.z += kick * 0.018;
  a.gunR.x += kick * 0.047 - recover * 0.009;
  a.right.trigger = bump(a.sinceFire, 0, 0.14);
  P.glTrigger!.rotation.x = -0.29 * a.right.trigger;

  const p = a.reload;
  if (p < 0) return;
  const present = hold(p, 0, 0.21, 0.81, 1);
  const open = hold(p, 0.055, 0.17, 0.735, 0.835);
  const stop = bump(p, 0.16, 0.24);
  const seat = bump(p, 0.58, 0.655);
  const lock = bump(p, 0.82, 0.9);
  a.gunR.z -= 0.54 * present;
  a.gunR.y += 0.31 * present;
  a.gunR.x += 0.104 * present - 0.026 * stop + 0.022 * lock;
  a.gunP.x += 0.07 * present;
  a.gunP.y += 0.042 * present;
  a.gunP.z += 0.084 * present - 0.012 * stop - 0.007 * seat + 0.014 * lock;
  P.glLatch!.rotation.x = -0.28 * hold(p, 0.015, 0.055, 0.13, 0.185);
  P.glTube!.position.z -= open * TRAVEL;

  // The extractor retains the empty until the mouth clears it. Let it tumble down and out past the wrist.
  const spent = P.glSpent!;
  const t = Math.max(0, p - 0.115) * 1.6;
  spent.visible = p < 0.32;
  spent.position.x -= 0.64 * t;
  spent.position.y -= 0.25 * t + 4.2 * t * t;
  spent.position.z += 0.22 * t;
  spent.rotation.set(6 * t, -8 * t, 3 * t);

  // Bring the nose up from outside the gun, square it to the tube, then push along the bore.
  const round = P.glRound!;
  const lift = inOut(seg(p, 0.29, 0.482));
  const push = inOut(seg(p, 0.46, 0.59));
  round.visible = p >= 0.29 && p < 0.835;
  round.position.x += 0.13 * (1 - lift) - 0.09 * Math.sin(lift * Math.PI);
  round.position.y -= 0.33 * (1 - lift);
  round.position.z += 0.054 * (1 - lift) - 0.012 - (TRAVEL * open - 0.012) * push;
  round.rotation.set(0.52 * (1 - lift), -0.32 * (1 - lift), 0);

  const h = a.left;
  h.fingerRate = 42;
  h.to('pouchL', inOut(seg(p, 0.17, 0.298)));
  h.to('glLoad', inOut(seg(p, 0.274, 0.318)));
  const returnGrip = inOut(seg(p, 0.598, 0.735));
  h.to('glHold', returnGrip);
  h.nudge.y -= 0.051 * 4 * returnGrip * (1 - returnGrip);
  h.shape(HANDS.open, hold(p, 0.156, 0.207, 0.25, 0.31));
  h.shape(HANDS.cup, hold(p, 0.26, 0.327, 0.58, 0.638));
  h.shape(HANDS.open, hold(p, 0.59, 0.644, 0.68, 0.738));
}
