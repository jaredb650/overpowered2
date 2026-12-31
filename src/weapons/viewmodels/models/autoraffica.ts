/**
 * The Autoraffica: a burst pistol in a huge black barrel housing, the film cop's sidearm as the Bureau would issue it (owner,
 * 2026-12-30: "robocop vibes as much as possible"). What makes it: the tall ported slab with its windowed sight rib and red blade, the
 * four-finned grille under it with the bars run on past the face, the bare barrel lying in an open-topped slide, the long wedge of the
 * rear sight, the ring hammer, and a rubber grip in a deep skirt. Shape in models/autorafficaParts.ts, autorafficaFront.ts and
 * autorafficaBody.ts; this file puts it together, dresses its mods and moves it.
 *
 * On every round the slide's nose jumps back off the housing and the joint opens on the bare barrel; dry, it stays open.
 *
 * Smart aim (weapons.smartAim, eased into `a.smart`, `a.lock`, `a.lockYaw`, `a.lockPitch` by the rig): the slots in the rear sight and
 * the visor in the grille (glow `eye`) light red, and while a head is painted the muzzle turns onto it in yaw and pitch, never roll.
 */
import { packPose } from '../arms';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { bakeAo } from '../kit/ao';
import { bump, hold, inOut, inQuad, outBack, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { TORCH, weaponLight } from './light';
import { bakeModAo, pruned } from './modAo';
import { animateRiotShield, attachRiotShieldHand, buildRiotShield } from './shield';
import { unworn } from './bodkinParts';
import { BORE, FIN, FRONT_Z, MUZZLE, REAR_Z, SIGHT_Y, Y, Z } from './autorafficaParts';
import { barrel, housing } from './autorafficaFront';
import { controls, frame, grip, magazine, slide } from './autorafficaBody';

const SLIDE_TRAVEL = 0.036;
/** Out of the grip along its own lean: this far back for every metre down. */
const MAG_LEAN = 0.27;

/**
 * The twirl: the smart aim put away, he spins the pistol on his finger before he takes his grip again, as the film's cop did. Pitch
 * only, twice round, muzzle up and over; a shot, a reload, the sights or a draw ends it there and then, so it never costs a round.
 */
export const TWIRL = { seconds: 0.66, open: 0.09, caught: 0.55, turns: 2 } as const;
/** What it turns round: the middle of the guard, where the finger is. */
const FINGER = [0, -0.0225, -0.0200] as const;
/** The hand while it spins: the first finger out straight through the guard, the rest thrown open. */
const SPIN_HAND = packPose({
  thumb: [0.05, -0.35, 0.05, 0.1], index: [0.42, 0.30, 0.18, 0.02], middle: [0.10, 0.30, 0.20, 0.02], ring: [0.16, 0.36, 0.24, -0.04], pinky: [0.22, 0.42, 0.28, -0.10],
});

/** What is on the gun as issued, for shading. */
const STANDARD = ['spin', 'slideStop', 'trigger', 'hammer', 'slide', 'mag', 'magRound', 'magStd'];

function buildAutoraffica(kit: Kit): { model: Model; shieldLook: NonNullable<ViewDef['mods']>['autorafficaShield'] } {
  const m = kit.mesher();
  m.bevel = 0.0010;
  // Everything he holds is one part on the finger; the grips are sockets of the root, so the hands stay while it turns.
  m.part('spin', FINGER, () => m.at([-FINGER[0], -FINGER[1], -FINGER[2]], null, () => {
    frame(m);
    grip(m);
    controls(m);
    barrel(m);
    housing(m);
    slide(m);
    magazine(m);
    // On the left cheek of the grille, forward, where its beam clears the fins.
    unworn(m, () => weaponLight(m, [-FIN - 0.0112, Y(104), Z(92)], -Math.PI / 2, 0.85));
  }));
  const shieldLook = buildRiotShield(m);

  // Shade the pistol as issued, then each mod on its own on top, so a hidden part never darkens the bare gun.
  bakeAo(pruned(m.tree, name => STANDARD.includes(name)));
  bakeModAo(m.tree, [
    { on: STANDARD, shade: [['light'], ['shield'], ['ammoAp'], ['ammoHp'], ['ammoPlusP']] },
    { on: STANDARD.filter(n => n !== 'magStd'), shade: [['magExt']] },
  ], 0.0025, 0.8);

  const model = new Model(m, kit.mats, {
    ao: false,
    glows: { sight: [0xff3a22, 3.4], eye: [0xff2018, 5.5], torch: TORCH },
  });
  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  model.socket('eject', [0.012, BORE + 0.012, Z(470)]);
  model.hand('gripR', [0.0208, -0.0620, 0.0640], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.pistolSupport('gripL', [-0.0310, -0.0660, 0.0590]);
  model.hand('magHold', [-0.016, -0.110, 0.012], [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  model.hand('slideReleaseHold', [-0.034, -0.024, 0.044], [-0.25, -0.42, -0.87], [0.95, 0, -0.3]);
  attachRiotShieldHand(model);
  return { model, shieldLook };
}

/** One gun's twirl: how far into it he is, and the smart aim's light the frame before. Akimbo has one of these a hand. */
function makeTwirl(): (a: Anim) => void {
  let t = -1;
  let lit = 0;
  return a => {
    const free = a.draw >= 1 && a.reload < 0 && a.aim <= 0.01 && a.sinceFire > 0.3;
    // The light starts to go down only when it is switched off: aiming dims it too, and is ruled out by `free`.
    if (t < 0 && free && lit > 0.6 && a.smart < lit - 0.01) t = 0;
    lit = a.smart;
    if (t < 0) return;
    t += a.dt;
    if (!free || t >= TWIRL.seconds) { t = -1; return; }
    const { seconds, open, caught, turns } = TWIRL;
    const spin = a.parts.spin!;
    // Off the hand by its own width, spun, and slapped home a hair past level.
    const loose = hold(t, 0, open, caught - 0.03, caught + 0.06);
    // Whipped up to speed over the first fifth, then steady until it is caught.
    const u = seg(t, open * 0.5, caught);
    spin.rotation.x += Math.PI * 2 * turns * (u < 0.2 ? (u * u) / 0.36 : (2 * u - 0.2) / 1.8);
    spin.position.x -= loose * 0.030;
    const slap = t > caught ? thud(seg(t, caught, seconds)) : 0;
    a.gunP.z -= loose * 0.075;
    a.gunP.y -= loose * 0.020 + slap * 0.008;
    a.gunR.x += slap * 0.05;
    const w = 1 - outBack(seg(t, caught - 0.02, seconds), 0.8);
    a.right.fingerRate = 60;
    a.right.shape(SPIN_HAND, loose);
    // The other hand gives it room.
    if (a.left.base === 'gripL') a.left.to('pouchL', 0.42 * inOut(seg(t, 0, open)) * Math.max(0, w));
  };
}

function clip(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.04, 0.36);
  a.glow('sight', 1);
  const t = a.sinceFire;
  const p = a.reload;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;

  // Crisp linear slide cycle (zero roll/twist): back in 12 ms, home by 40 ms; locks open on empty mag until slide release drops it.
  const cycle = t < 0.012 ? outQuad(t / 0.012) : t < 0.04 ? 1 - inOut(seg(t, 0.012, 0.04)) : 0;
  let back = p < 0 ? (a.mag <= 0 ? 1 : cycle) : 0;
  if (p >= 0 && fromEmpty) back = p >= 0.8 ? 1 - outCubic(seg(p, 0.8, 0.85)) : 1;
  P.slide!.position.z += back * SLIDE_TRAVEL;
  P.hammer!.rotation.x += back * 0.38;

  // The slots and the visor: dark in BURST, lit while SMART is on, a bright pulse while a head is painted.
  a.glow('eye', 0.008 + a.smart * 0.65 + a.lock * (1.7 + Math.sin(a.time * 28) * 0.35));

  // Crisp vertical muzzle flip per round — straight up in pitch, zero roll.
  if (t < 0.09) a.gunR.x += bump(t, 0, 0.09) * 0.024;

  // Smart aim tracking: turns straight onto the painted head in yaw & pitch with zero roll/cant twist.
  a.gunR.y += a.lock * a.lockYaw;
  a.gunR.x += a.lock * a.lockPitch;
  a.gunP.x -= a.lock * 0.012;
  a.gunP.y += a.lock * 0.006;

  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.1;
    a.gunP.z += k * 0.07;
    a.gunR.x += k * 0.55;
  }
  if (p >= 0) {
    const mag = P.mag!;
    const h = a.left;
    h.fingerRate = 44;
    if (fromEmpty) {
      // Empty reload: swap mag while slide is locked open, then thumb the left slide release to send the slide home.
      // Foley: out at 0.05, in at 0.50, slide release at 0.80.
      const out = seg(p, 0.05, 0.2);
      const inn = seg(p, 0.36, 0.5);
      const away = inQuad(out) * (1 - outCubic(inn));
      mag.position.y -= away * 0.34;
      mag.position.z += away * 0.34 * MAG_LEAN;
      if (p > 0.22 && p < 0.34) mag.visible = false;
      const seat = p >= 0.5 ? thud(seg(p, 0.5, 0.62)) : 0;
      const click = bump(p, 0.74, 0.84);
      P.slideStop!.position.y -= click * 0.0026;

      const present = hold(p, 0.0, 0.12, 0.82, 0.96);
      const snap = bump(p, 0.8, 0.94);
      // Up in front of the eye for the swap, so the magazine is seen to go and come; then down to the slide stop.
      const show = hold(p, 0.0, 0.14, 0.54, 0.68);
      a.gunR.x += present * 0.2 + show * 0.16 + seat * 0.06 - snap * 0.05;
      a.gunR.y += present * 0.14 + show * 0.16;
      a.gunP.x -= present * 0.035 + show * 0.03;
      a.gunP.y += present * 0.05 + show * 0.115 + seat * 0.01;
      a.gunP.z += present * 0.045 + snap * 0.014;

      h.to('pouchL', inOut(seg(p, 0.04, 0.2)));
      h.to('magHold', inOut(seg(p, 0.3, 0.42)));
      h.to('slideReleaseHold', inOut(seg(p, 0.6, 0.74)));
      h.to('gripL', inOut(seg(p, 0.84, 0.98)));
      h.shape(HANDS.cup, hold(p, 0.24, 0.36, 0.55, 0.62));
      h.shape(HANDS.radio, hold(p, 0.66, 0.74, 0.82, 0.88));
    } else {
      // Tactical reload (round already chambered): quick magazine swap only, slide stays closed.
      // Foley: out at 0.06, in at 0.64.
      const out = seg(p, 0.06, 0.24);
      const inn = seg(p, 0.44, 0.64);
      const away = inQuad(out) * (1 - outCubic(inn));
      mag.position.y -= away * 0.34;
      mag.position.z += away * 0.34 * MAG_LEAN;
      if (p > 0.26 && p < 0.41) mag.visible = false;
      const seat = p >= 0.64 ? thud(seg(p, 0.64, 0.78)) : 0;

      const present = hold(p, 0.0, 0.14, 0.78, 0.96);
      a.gunR.x += present * 0.34 + seat * 0.06;
      a.gunR.y += present * 0.28;
      a.gunP.x -= present * 0.062;
      a.gunP.y += present * 0.155 + seat * 0.01;
      a.gunP.z += present * 0.04;

      h.to('pouchL', inOut(seg(p, 0.04, 0.22)));
      h.to('magHold', inOut(seg(p, 0.36, 0.5)));
      h.to('gripL', inOut(seg(p, 0.72, 0.96)));
      h.shape(HANDS.cup, hold(p, 0.3, 0.44, 0.68, 0.76));
    }
  }
  animateRiotShield(a, 'autorafficaShield');
}

export function autorafficaDef(kit: Kit): ViewDef {
  const { model, shieldLook } = buildAutoraffica(kit);
  const twirl = makeTwirl();
  return {
    id: 'autoraffica',
    model,
    pos: [0.13, -0.13, -0.38],
    rot: [0.02, 0.06, 0],
    // ADS: front post flush with the tall squared rear notch on `SIGHT_Y`, three red dots in a row.
    sight: [0, SIGHT_Y, FRONT_Z], rear: [0, SIGHT_Y, REAR_Z], relief: 0.62,
    recoil: { back: 0.022, lift: 0.008, pitch: 0.068, yaw: 0.01, roll: 0, omega: 38, zeta: 0.65 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.pistolSupport },
    heatPerShot: 0.015,
    animate(a) { clip(a); twirl(a); },
    mods: {
      autorafficaShield: shieldLook,
      autorafficaMag: { part: 'magExt', hides: 'magStd' },
      autorafficaLight: { part: 'light' },
      autorafficaAp: { part: 'ammoAp' },
      autorafficaHp: { part: 'ammoHp' },
      autorafficaPlusP: { part: 'ammoPlusP' },
    },
  };
}
