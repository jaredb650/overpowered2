/**
 * The Shear: the delayed-blowback hyperburst rifle on key 1, rebuilt 2026-12-27 from photographs of the real gun it is based on.
 *
 * What makes it itself: a humped receiver under a steel cover, a star-wheel peep sight in a winged saddle, a finned handguard with a
 * deep ribbed belly, a bare steel guide tube under the barrel, a figure-of-eight muzzle brake seen from the side, a deep curved
 * red-brown magazine leaning to the right, and one solid stock on a folding hinge. When it fires the barrel, front sight and brake
 * (`carriage`) slide back together over the guide tube, which stays put.
 *
 * Shared stations and finishes: shearParts.ts. The body: shearBody.ts. Barrels and muzzles: shearFront.ts. Magazines: shearMags.ts.
 * Origin near the top of the pistol grip; muzzle toward -Z.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { bakeAo } from '../kit/ao';
import { bakeModAo, pruned } from './modAo';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { poly } from '../kit/shapes';
import { hexX, knurl } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import { pullTrigger } from './common';
import type { Anim, ViewDef } from '../def';
import { OPTIC_GLOWS, acog, acogShade, redDot } from './optics';
import { HANDS } from '../poses';
import { TORCH, weaponLight } from './light';
import { LASER_GLOW, RIFLE_LAM_RANGE, lamSocket, weaponLam } from './laser';
import {
  BLACK, BRAKE_LEN, CAN_LEN, COMP_LEN, COVER, FRONT_SIGHT, LONG_SHIFT, REAR_Z, SHORT_SHIFT, SIGHT_Y, STEEL_BLACK, STEEL_RAW,
} from './shearParts';
import { gripAndGuard, handguard, opticMount, rearSight, receiver, selector, sidePad, stock } from './shearBody';
import { carriage, guides } from './shearFront';
import { magazines, magwell } from './shearMags';

/** Where an optic clamps, on its bracket's rail over the cover. */
const OPTIC_AT = [0, 0.0915, -0.040] as const;

/**
 * The parts of the action mods, on the left where the player sees them:
 * - `burst3` (`shearBurst3`): the third round's pulley clockwork, two brass wheels and a cable in a steel frame.
 * - `fastSear` (`shearFast`): a sear housing each side of the trigger with a red bar, in the selector's place.
 */
function actionMods(m: Mesher): void {
  m.part('burst3', [-0.0212, 0.0445, -0.1210], () => {
    m.use(STEEL_BLACK);
    m.side(poly([[0.0300, -0.0070, 0.004], [0.0300, 0.0060, 0.004], [-0.0290, 0.0060, 0.004], [-0.0290, -0.0070, 0.004]], 0.003, 5), 0.0050, { bevel: 0.0012 });
    m.use(BLACK);
    m.at([-0.0024, -0.0004, 0], null, () => m.box(0.0010, 0.0078, 0.0500, 0.0004));
    for (const [z, r] of [[0.0195, 0.0052], [-0.0195, 0.0044]] as const) {
      m.at([-0.0038, -0.0004, z], [0, Math.PI / 2, 0], () => knurl(m, r, 0.0034, F.brass, 18, 0.0005));
      m.use(STEEL_RAW);
      m.at([-0.0060, -0.0004, z], [0, Math.PI / 2, 0], () => m.cyl(0.0016, 0.0010, 12, 0.0003));
    }
    m.use(STEEL_RAW);
    m.at([-0.0040, 0.0040, 0], [0.02, 0, 0], () => m.box(0.0010, 0.0010, 0.0390, 0.0002));
    m.at([-0.0040, -0.0048, 0], [-0.02, 0, 0], () => m.box(0.0010, 0.0010, 0.0390, 0.0002));
    m.use(F.brass);
    for (let i = 0; i < 3; i++) m.at([-0.0032, -0.0004, -0.0040 + i * 0.0040], null, () => m.box(0.0012, 0.0052, 0.0020, 0.0004));
  });
  m.part('fastSear', [0, 0.0340, 0.0180], () => m.mirror(() => {
    m.use(STEEL_BLACK);
    m.at([0.0222, 0, 0], null, () => m.side(poly([
      [0.0290, -0.0100, 0.003], [0.0290, 0.0010, 0.003], [0.0220, 0.0070, 0.003], [-0.0190, 0.0070, 0.003], [-0.0190, -0.0100, 0.003],
    ], 0.002), 0.0058, { bevel: 0.0014 }));
    m.use(F.bureauRed);
    m.at([0.0252, -0.0058, 0.0050], null, () => m.box(0.0012, 0.0026, 0.0360, 0.0004));
    hexX(m, 0.0250, 0.0016, 0.0190, 1, 0.0022);
    hexX(m, 0.0250, 0.0016, -0.0120, 1, 0.0022);
  }));
}

/** The bolt and its handle in the right-hand slot, the charging knob in the left one, the trigger. */
function movingParts(m: Mesher): void {
  m.part('bolt', [0.0170, 0.0690, -0.0620], () => {
    m.use(STEEL_RAW);
    m.at([0.0002, 0, 0], null, () => m.box(0.0030, 0.0086, 0.0640, 0.0010));
    m.use(BLACK);
    m.at([0.0018, 0.0010, 0.0120], null, () => m.box(0.0004, 0.0022, 0.0240, 0.0001));
    // The arm out to the handle, a hooked steel tab.
    m.use(STEEL_BLACK);
    m.at([0.0004, -0.0004, -0.0560], null, () => m.box(0.0030, 0.0040, 0.0500, 0.0008));
    m.at([0.0090, 0.0002, -0.0790], null, () => m.top(poly([[-0.0080, 0.0060], [0.0070, 0.0040, 0.002], [0.0100, -0.0030, 0.003], [0.0060, -0.0070, 0.003], [-0.0080, -0.0040]], 0.001), 0.0062, { bevel: 0.0014 }));
  });
  m.part('charge', [-0.0180, 0.0705, -0.1390], () => {
    m.use(STEEL_BLACK);
    m.at([-0.0010, 0, 0], null, () => m.box(0.0060, 0.0044, 0.0120, 0.0010));
    m.at([-0.0085, 0, 0], [0, Math.PI / 2, 0], () => m.lathe([[0, 0.0050, 0], [0.0030, 0.0050], [0.0030, -0.0010], [0.0050, -0.0030], [0.0050, -0.0090], [0.0036, -0.0106], [0, -0.0106, 0]], 20));
    m.at([-0.0024 - 0.0120 + 0.0002, 0, 0], [0, Math.PI / 2, 0], () => knurl(m, 0.0053, 0.0048, COVER, 18, 0.0005));
  });
  m.part('trigger', [0, 0.0136, 0.0060], () => {
    m.use(STEEL_RAW);
    m.side(poly([
      [-0.0040, 0.0040], [0.0040, 0.0040], [0.0026, -0.0090, 0.006], [0.0012, -0.0180, 0.008], [-0.0050, -0.0275, 0.0015],
      [-0.0076, -0.0262, 0.0015], [-0.0024, -0.0170, 0.008], [-0.0020, -0.0080, 0.006],
    ], 0.001, 5), 0.0070, { bevel: 0.0011, smooth: 45 });
  });
}

/** What is on the gun as issued, for shading. */
const STANDARD = [
  'selector', 'irons', 'carriage', 'barrelStd', 'guideStd', 'muzzleMount', 'muzzleStd', 'mag', 'magStd', 'magRound', 'bolt', 'charge', 'trigger',
];

interface Built {
  model: Model;
  mods: ViewDef['mods'];
}

function buildShear(kit: Kit): Built {
  const m = kit.mesher();
  m.bevel = 0.0014;
  receiver(m);
  selector(m);
  rearSight(m);
  handguard(m);
  gripAndGuard(m);
  stock(m);
  guides(m);
  carriage(m);
  magazines(m);
  magwell(m);
  movingParts(m);
  actionMods(m);
  opticMount(m, 'mountDot');
  opticMount(m, 'mountAcog');
  const dot = redDot(m, OPTIC_AT);
  const scope = acog(m, OPTIC_AT);
  // Light and laser on opposite sides of the handguard's front, each with the rail pad it clamps to.
  sidePad(m, 'padLight', -1);
  sidePad(m, 'padLam', 1);
  weaponLight(m, [-0.0400, 0.036, -0.318], -Math.PI / 2);
  weaponLam(m, [0.0400, 0.036, -0.318], Math.PI / 2);

  // Shade the gun as issued, then each mod on its own on top, so a hidden part never darkens the bare rifle.
  bakeAo(pruned(m.tree, name => STANDARD.includes(name)));
  const body = STANDARD.filter(n => n !== 'barrelStd' && n !== 'guideStd' && n !== 'muzzleStd');
  bakeModAo(m.tree, [
    { on: STANDARD, shade: [['burst3'], ['mountDot', 'reddot'], ['mountAcog', 'acog', 'acogFront'], ['padLight', 'light'], ['padLam', 'lam'], ['magwell']] },
    { on: STANDARD.filter(n => n !== 'selector'), shade: [['fastSear']] },
    { on: body, shade: [['barrelLong', 'guideLong'], ['barrelShort', 'guideShort']] },
    { on: [...body, 'barrelStd', 'guideStd'], shade: [['brakeComp'], ['can']] },
    { on: STANDARD.filter(n => n !== 'magStd'), shade: [['magExt']] },
  ], 0.0025, 0.8);

  const model = new Model(m, kit.mats, {
    ao: false,
    glows: { sight: [0x7dff5a, 6], status: [0x39e0ff, 4], torch: TORCH, laser: LASER_GLOW, ...OPTIC_GLOWS },
  });
  acogShade(model);
  lamSocket(model);

  // On the muzzle mount or its devices, so they follow the sliding barrel and the barrel's length.
  model.socket('muzzle', [0, 0, -BRAKE_LEN - 0.004], [0, 0, 0], 'muzzleMount');
  model.socket('muzzleBrake', [0, 0, -COMP_LEN - 0.004], [0, 0, 0], 'brakeComp');
  model.socket('muzzleCan', [0, 0, -CAN_LEN - 0.004], [0, 0, 0], 'can');
  model.socket('eject', [0.021, 0.069, -0.052]);

  // The right hand on the pistol grip, the left under the handguard where the belly has drawn up.
  model.hand('gripR', [0.018, -0.033, 0.072], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.001, 0.0105, -0.268]);
  model.hand('magHold', [-0.016, -0.072, -0.006], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  model.grasp('chargeHold', [-0.018, -0.006, 0.004], [0.95, 0.26, -0.15], [0.2, 0.12, -0.97], 'charge');

  const mods: ViewDef['mods'] = {
    shearDot: { ...dot, also: 'mountDot' },
    shearAcog: { ...scope, also: 'mountAcog' },
    shearBurst3: { part: 'burst3' },
    shearFast: { part: 'fastSear', hides: 'selector' },
    shearMag: { part: 'magExt', hides: 'magStd' },
    shearMagwell: { part: 'magwell' },
    shearLight: { part: 'light', also: 'padLight' },
    shearLam: { part: 'lam', also: 'padLam', laser: 'lam', laserRange: RIFLE_LAM_RANGE },
    // Muzzle devices before barrels so `muzzleCan` / `muzzleBrake` win when combined with long or short barrel.
    shearBrake: { part: 'brakeComp', hides: 'muzzleStd', muzzle: 'muzzleBrake' },
    shearCan: { part: 'can', hides: 'muzzleStd', muzzle: 'muzzleCan' },
    shearLong: { part: 'barrelLong', also: 'guideLong', hides: ['barrelStd', 'guideStd'], moves: { part: 'muzzleMount', z: LONG_SHIFT } },
    shearShort: { part: 'barrelShort', also: 'guideShort', hides: ['barrelStd', 'guideStd'], moves: { part: 'muzzleMount', z: SHORT_SHIFT } },
  };
  return { model, mods };
}

/** Travel of the reciprocating barrel/pulley carriage and bolt carrier. */
const CARRIAGE_TRAVEL = 0.034;
const BOLT_TRAVEL = 0.056;

function clip(a: Anim): void {
  const P = a.parts;

  // The delayed-blowback pulse: barrel, front sight and brake slide back together over the fixed guide tube.
  const cycle = 0.072;
  const c = a.sinceFire < cycle ? a.sinceFire / cycle : 1;
  const kick = Math.sin(c * Math.PI);
  P.carriage!.position.z += kick * CARRIAGE_TRAVEL;
  P.bolt!.position.z += kick * BOLT_TRAVEL;
  pullTrigger(a, 0.055, 0.28);

  P.magRound!.visible = a.mag > 0 || a.reload > 0.3;
  a.glow('sight', a.mods?.has('shearAcog') || a.mods?.has('shearDot') ? 0 : 1);
  a.glow('status', 0.8 + (1 - c) * 0.7);

  // Clean draw lift with ZERO roll or yaw twist.
  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.062;
    a.gunR.x -= k * 0.42;
  }

  const p = a.reload;
  if (p < 0) return;

  // Clean reload with strictly ZERO roll (gunR.z === 0) and ZERO yaw twist (gunR.y === 0).
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
  const mag = P.mag!;
  const h = a.left;
  h.fingerRate = 38;

  if (fromEmpty) {
    const out = seg(p, 0.05, 0.22);
    const inn = seg(p, 0.36, 0.52);
    const away = inQuad(out) * (1 - outCubic(inn));
    mag.rotation.x -= Math.min(1, away * 3) * 0.28;
    mag.position.y -= away * 0.34;
    mag.position.x += away * 0.08;
    mag.position.z -= away * 0.04;
    if (p > 0.24 && p < 0.35) mag.visible = false;
    const seat = p >= 0.515 ? thud(seg(p, 0.515, 0.64)) : 0;
    const rack = bump(p, 0.73, 0.90);
    P.charge!.position.z += rack * BOLT_TRAVEL;
    P.bolt!.position.z += rack * BOLT_TRAVEL;
    P.carriage!.position.z += rack * 0.014;

    const present = hold(p, 0.0, 0.14, 0.88, 1);
    a.gunR.x += present * 0.14 + seat * 0.05 - rack * 0.04;
    a.gunP.x -= present * 0.025;
    a.gunP.y += present * 0.032 + seat * 0.012;
    a.gunP.z += present * 0.045 + rack * 0.014;

    h.to('magHold', inOut(seg(p, 0.0, 0.07)));
    h.to('pouchL', inOut(seg(p, 0.20, 0.30)));
    h.to('magHold', inOut(seg(p, 0.35, 0.46)));
    h.to('chargeHold', inOut(seg(p, 0.63, 0.73)));
    h.to('gripL', inOut(seg(p, 0.90, 1)));
    h.shape(HANDS.cup, hold(p, 0.01, 0.07, 0.56, 0.62));
    h.shape(HANDS.pinch, hold(p, 0.67, 0.73, 0.88, 0.94));
  } else {
    const out = seg(p, 0.06, 0.26);
    const inn = seg(p, 0.44, 0.63);
    const away = inQuad(out) * (1 - outCubic(inn));
    mag.rotation.x -= Math.min(1, away * 3) * 0.28;
    mag.position.y -= away * 0.34;
    mag.position.x += away * 0.08;
    mag.position.z -= away * 0.04;
    if (p > 0.28 && p < 0.42) mag.visible = false;
    const seat = p >= 0.625 ? thud(seg(p, 0.625, 0.76)) : 0;

    const present = hold(p, 0.0, 0.14, 0.80, 1);
    a.gunR.x += present * 0.12 + seat * 0.05;
    a.gunP.x -= present * 0.022;
    a.gunP.y += present * 0.028 + seat * 0.012;
    a.gunP.z += present * 0.038;

    h.to('magHold', inOut(seg(p, 0.0, 0.08)));
    h.to('pouchL', inOut(seg(p, 0.24, 0.36)));
    h.to('magHold', inOut(seg(p, 0.42, 0.54)));
    h.to('gripL', inOut(seg(p, 0.72, 0.96)));
    h.shape(HANDS.cup, hold(p, 0.02, 0.08, 0.68, 0.76));
  }
}

export function shearDef(kit: Kit): ViewDef {
  const { model, mods } = buildShear(kit);
  return {
    id: 'shear',
    model,
    pos: [0.138, -0.132, -0.42],
    rot: [0.02, 0.075, 0],
    // Aimed: the lit front post in its hood, inside the upright peep of the star wheel.
    sight: [0, SIGHT_Y, FRONT_SIGHT],
    rear: [0, SIGHT_Y, REAR_Z],
    relief: 0.62,
    // Crisp straight-back shifted-pulse recoil feel (tight pitch, minimal yaw/roll).
    recoil: { back: 0.028, lift: 0.002, pitch: 0.012, yaw: 0.004, roll: 0.004, omega: 54, zeta: 0.68 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.015,
    mods,
    irons: 'irons',
    animate: clip,
  };
}
