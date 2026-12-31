/**
 * Satchel Charge: canvas-olive demolition pack in the right hand, M57-style squeeze clacker detonator in the left.
 * Visible explosive bricks strapped tight under webbing bands, blasting-cap receiver with a blinking red armed LED,
 * and a clacker whose status lamp pulses urgently whenever charges are planted (`a.charge > 0`).
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { poly } from '../kit/shapes';
import { rivet } from '../kit/details';
import type * as THREE from 'three';
import { clamp } from '../../../core/math';
import { bump, hold, inOut, inQuad, outBack, outCubic, seg } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { CHARGES, CHARGE_KINDS } from '../../chargeData';
import type { ChargeKind } from '../../../core/gameplay';
import type { V3 } from '../kit/mesher';
import { buildPhone, buildSatchelPack, CHARGE_BUILD, PHONE } from './charges';

const PART: Readonly<Record<ChargeKind, string>> = { demo: 'packDemo', mine: 'packMine', claymore: 'packClaymore', shaped: 'packShaped', tankmine: 'packTankMine', ied: 'packIed' };
/** Where each sits in the hand that holds the satchel by its right side, and how it is turned to show what it is. */
const HELD: Readonly<Record<ChargeKind, V3>> = { demo: [-0.004, 0, 0], mine: [0.004, -0.004, 0.012], claymore: [-0.022, 0.03, 0.012], shaped: [0.012, 0, 0.014], tankmine: [-0.048, -0.008, 0.02], ied: [-0.006, -0.004, 0.01] };
const TURN: Readonly<Record<ChargeKind, V3 | null>> = { demo: null, mine: [0.3, 0, 0], claymore: [0.06, 0.1, 0], shaped: [0.42, 0, 0], tankmine: [0.24, 0, 0], ied: [0.16, 0.12, 0] };


/** Canvas-olive demolition satchel pack held in the right hand. Origin at pack center. */
function buildPack(m: Mesher): void {
  m.part('pack', [0, 0, 0], () => {
    m.part('packPlain', [0, 0, 0], () => {
      buildSatchelPack(m);
    });
    // What the pack is with each charge mod fitted (charges.ts): the same things that then lie in the world.
    for (const kind of CHARGE_KINDS) m.part(PART[kind], HELD[kind], () => m.at([0, 0, 0], TURN[kind], () => CHARGE_BUILD[kind](m)));
  });
}

/** Left-hand M57-style squeeze clacker detonator. */
function buildClacker(m: Mesher): void {
  m.part('clacker', [-0.305, -0.025, 0.035], () => {
    // The IED has no clacker: a flip phone is in the same hand.
    m.part('phone', [0.004, 0.012, 0.012], () => buildPhone(m));
    m.part('clackerBody', [0, 0, 0], () => {
    // Olive-drab rugged clacker body.
    m.use(F.oliveDark);
    m.box(0.042, 0.092, 0.058, 0.004, 0.005);
    // Textured rubber grip panels.
    m.use(F.polymerStipple);
    m.at([0, -0.006, 0.006], null, () => m.box(0.045, 0.068, 0.042, 0.002));
    // Top cap & firing terminal block.
    m.use(F.steelDark);
    m.at([0, 0.052, 0], null, () => m.box(0.044, 0.014, 0.06, 0.002));
    m.at([-0.014, 0.064, 0.012], [Math.PI / 2, 0, 0], () => m.cyl(0.006, 0.012, 10, 0.0008));
    // RF clacker whip antenna.
    m.use(F.black);
    m.at([-0.014, 0.108, 0.012], [Math.PI / 2, 0, 0], () => m.cyl(0.002, 0.082, 8, 0.0004));
    // Red armed status lamp facing the player.
    m.use(F.red);
    m.at([0.008, 0.044, 0.031], null, () => m.box(0.018, 0.014, 0.004, 0.001));
    m.glow('clackerLed', () => m.at([0.008, 0.044, 0.034], null, () => m.box(0.013, 0.009, 0.003, 0)));
    // Rivets on the side plate.
    m.at([0.022, 0.028, -0.016], [0, Math.PI / 2, 0], () => rivet(m, 0.002));
    m.at([0.022, -0.028, -0.016], [0, Math.PI / 2, 0], () => rivet(m, 0.002));

    // Hinged squeeze firing bail / clacker lever (pivots inward when RMB detonates!).
    m.part('clackerLever', [0.021, 0.042, -0.01], () => {
      m.use(F.steel);
      m.side(
        poly([[0.006, 0.004], [0.018, -0.004], [0.024, -0.062], [0.014, -0.078], [0.004, -0.072], [0.012, -0.056], [0.006, -0.008]], 0.002),
        0.022,
        { bevel: 0.0012 },
      );
      m.use(F.red);
      m.at([0.009, -0.036, 0.01], null, () => m.box(0.024, 0.028, 0.006, 0.001));
    });
    });
  });
}

function buildSatchel(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0014;
  buildPack(m);
  buildClacker(m);

  const model = new Model(m, kit.mats, {
    glows: {
      packLed: [0xff1e12, 7.5],
      clackerLed: [0xff2a14, 7.0],
      iedScreen: [0x9fe07a, 1.6],
      phoneScreen: [0x9fd8ff, 1.8],
      phoneCall: [0x4dff66, 2.2],
    },
  });

  model.socket('muzzle', [0, 0.02, -0.14]);
  // Right hand grips the satchel pack's side & base; left hand holds the M57 clacker detonator.
  model.hand('gripR', [0.072, -0.026, 0.032], [-0.12, -0.96, 0.24], [-0.36, -0.18, -0.91], 'pack');
  // Finger and thumb on the tip of the phone's antenna: it is pulled out by the hand that planted the thing.
  model.hand('pullR', [0.07, 0.008, 0.018], [0.42, -0.9, 0.1], [-0.86, -0.36, -0.36], 'phoneAntenna');
  // The phone lies in the fingers of the left hand, keys clear, the thumb over them.
  model.hand('gripPhone', [-0.002, -0.024, -0.009], [-0.62, 0.76, 0.1], [0.77, 0.62, 0.05], 'phone');
  model.hand('gripL', [-0.012, -0.016, 0.014], [0.16, -0.94, 0.28], [0.42, 0.04, -0.9], 'clacker');
  return model;
}

function clip(a: Anim): void {
  const P = a.parts;
  const pack = P.pack!;
  const clacker = P.clacker!;
  const lever = P.clackerLever!;

  // Blinking red armed LED on the satchel pack; urgent pulse on the clacker when charges are planted (`a.charge > 0`).
  const packPulse = 0.35 + 0.85 * (0.5 + 0.5 * Math.sin(a.time * 6.5));
  a.glow('packLed', packPulse);
  const armed = a.charge > 0.5;
  const clackerPulse = armed ? 0.65 + 0.85 * (0.5 + 0.5 * Math.sin(a.time * 12)) : 0.18;
  a.glow('clackerLed', clackerPulse);

  // Subtle breathing / carry tilt on the left-hand clacker.
  clacker.rotation.x += 0.14;
  clacker.rotation.y += 0.24;
  if (armed) {
    // Raise the clacker slightly into focus while charges are planted and ready to blow.
    clacker.position.y += 0.022;
    clacker.position.x += 0.018;
  }

  if (a.mods?.has('satchelIed')) {
    ied(a, pack, clacker);
    if (a.draw < 1) {
      const k = 1 - outCubic(a.draw);
      a.gunP.y -= k * 0.14;
      a.gunR.x -= k * 0.36;
    }
    return;
  }

  // Hide the right-hand satchel pack when empty (player still holds the clacker for planted charges).
  const emptyPack = a.mag <= 0 && a.reload < 0;
  if (emptyPack) {
    pack.visible = false;
    clacker.position.x += 0.03;
    clacker.position.y += 0.02;
  }

  const t = a.sinceFire;
  if (t < 0.72 && a.strength >= 0.5) {
    // LMB Toss: wind back, heave forward-upward, release, then lift a fresh satchel charge from the hip pouch.
    const wind = inOut(seg(t, 0, 0.1));
    const heave = outCubic(seg(t, 0.08, 0.24));
    const fresh = outCubic(seg(t, 0.44, 0.72));
    if (t < 0.24) {
      pack.position.z += wind * 0.05 - heave * 0.22;
      pack.position.y += -wind * 0.03 + heave * 0.12;
      pack.rotation.x += -wind * 0.28 + heave * 0.62;
      pack.rotation.z -= heave * 0.24;
    } else if (t < 0.44 || a.mag <= 0) {
      pack.visible = false;
    } else {
      const k = 1 - fresh;
      pack.position.y -= k * 0.24;
      pack.position.z += k * 0.08;
      pack.rotation.x -= k * 0.45;
    }
  } else if (t < 0.28 && a.strength < 0.5) {
    // RMB Clacker Detonate: sharp squeeze on the left-hand firing lever + bright LED flash.
    const squeeze = bump(t, 0, 0.26);
    lever.rotation.z += squeeze * 0.42;
    clacker.position.y += squeeze * 0.018;
    clacker.rotation.x += squeeze * 0.18;
    a.glow('clackerLed', 2.2);
  }

  // Draw: lift pack and clacker smoothly from the belt.
  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.14;
    a.gunR.x -= k * 0.36;
  }

  // Reload: right hand drops to the demolition pouch to pull fresh charges while the clacker stays up.
  const p = a.reload;
  if (p >= 0) {
    const dip = hold(p, 0.04, 0.22, 0.68, 0.92);
    pack.position.y -= dip * 0.26;
    pack.position.z += dip * 0.06;
    pack.rotation.x -= dip * 0.55;
    if (p > 0.24 && p < 0.56) pack.visible = false;
    clacker.position.y += inOut(seg(p, 0.08, 0.24)) * (1 - inQuad(seg(p, 0.72, 0.92))) * 0.015;
  }
}

/** The IED: pressed down with both arms, then the phone up in the left hand, its aerial drawn by the right, and the call. */
function ied(a: Anim, pack: THREE.Group, hand: THREE.Group): void {
  const P = a.parts;
  const open = outBack(clamp(a.phone)), pull = clamp(a.phone - 1), call = clamp(a.phone - 2);
  // Going down: out, over and onto the ground, then leant on, with a shove as the tape takes.
  const k = inOut(clamp(a.plant * 2.4)), lean = seg(a.plant, 0.4, 1);
  pack.position.z -= k * 0.15;
  pack.position.y -= k * 0.028 + bump(a.plant, 0.4, 0.62) * 0.016 + bump(a.plant, 0.7, 0.92) * 0.02;
  pack.position.x -= k * 0.09;
  pack.rotation.x -= k * 0.34;
  pack.rotation.z += Math.sin(lean * 9) * 0.03 * k * (1 - lean);
  a.gunP.y -= k * 0.022;
  a.gunR.x -= k * 0.1;

  // It has been left behind: the next one comes up out of the bag, if there is one.
  const t = a.sinceFire, fresh = outCubic(seg(t, 0.55, 0.95));
  const p = a.reload, dip = p >= 0 ? hold(p, 0.04, 0.22, 0.68, 0.92) : 0;
  // The hand is wanted for the aerial: what it holds goes down out of sight meanwhile.
  const away = hold(pull, 0.0001, 0.12, 0.86, 1);
  if ((a.mag <= 0 && p < 0) || (t < 0.55 && a.strength >= 0.5) || (p > 0.24 && p < 0.56) || away > 0.6) pack.visible = false;
  pack.position.y -= (1 - fresh) * (t < 1 ? 0.24 : 0) + dip * 0.26 + away * 0.2;

  P.phoneLid!.rotation.x = -open * 2.72;
  P.phoneAntenna!.position.y += inOut(seg(pull, 0.3, 0.74)) * PHONE.pull;
  a.right.to('pullR', hold(pull, 0.0001, 0.24, 0.8, 1)).shape(HANDS.pinch, hold(pull, 0.05, 0.24, 0.78, 0.95));
  a.left.to('gripPhone', 1).shape(HANDS.cup, 1);
  // Up where it can be read, and closer still for the call.
  const up = clamp(open) * (1 - k * 0.6);
  hand.position.x += up * 0.115;
  hand.position.y += up * 0.088 + call * 0.01;
  hand.position.z += up * 0.05;
  hand.rotation.x += up * 0.1;
  hand.rotation.y -= up * 0.1;
  // Each key gives, and the thing shakes in the hand while the other one rings.
  for (const at of CHARGES.ied.keys) hand.position.z -= bump(call * CHARGES.ied.call, at, at + 0.12) * 0.006;
  if (call * CHARGES.ied.call > CHARGES.ied.rings) hand.position.x += Math.sin(a.time * 95) * 0.0007;
  a.glow('phoneScreen', open > 0.4 ? (call > 0 ? 1.15 + 0.35 * Math.sin(a.time * 22) : 0.85) : 0.02);
  a.glow('phoneCall', pull >= 1 && call <= 0 ? 0.65 + 0.6 * Math.sin(a.time * 9) ** 2 : open > 0.4 ? 0.3 : 0.02);
  a.glow('iedScreen', 0.8);
}

export function satchelDef(kit: Kit): ViewDef {
  return {
    id: 'satchel',
    model: buildSatchel(kit),
    pos: [0.16, -0.17, -0.4],
    rot: [0.06, -0.14, 0.04],
    recoil: { back: 0.032, lift: 0.014, pitch: 0.07, yaw: 0.012, roll: 0.02, omega: 22, zeta: 0.62 },
    right: { socket: 'gripR', pose: HANDS.cup },
    left: { socket: 'gripL', pose: HANDS.radio },
    mods: {
      satchelDemo: { part: PART.demo, hides: 'packPlain' },
      satchelMine: { part: PART.mine, hides: 'packPlain' },
      satchelClaymore: { part: PART.claymore, hides: 'packPlain' },
      satchelShaped: { part: PART.shaped, hides: 'packPlain' },
      satchelTankMine: { part: PART.tankmine, hides: 'packPlain' },
      satchelIed: { part: PART.ied, also: 'phone', hides: ['packPlain', 'clackerBody'] },
    },
    animate: clip,
  };
}
