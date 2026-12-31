/**
 * The Bodkin: the flechette bullpup on key 1. Its shape is from 2026-12-28 (owner: "sleeker, a little bit cooler looking, better
 * proportions, more balance", ours and futuristic); its finish, its feed and the launcher's size from 2026-12-30 ("a real ... grittier,
 * cooler").
 *
 * One long shell in a dull worn coat whose guard sweeps out of the fore-end to the foot of the grip, black oxide plates on it, a tall
 * black rib with two windows, a long black scope in rings. Every shot moves the darts up by one:
 * four of them in the window by the barrel, which the player always sees, and the whole stack behind a cut-out in the stock and in
 * the smoked magazine under it. The 20 mm launcher
 * (`bodkinOicw`) runs its barrel through the rib, recoils inside its windows, and feeds from a tall clear magazine down the gun's left
 * flank, five full-size rounds stepping up one at a time.
 *
 * Stations, finishes and the shell's shape: bodkinParts.ts. Body: bodkinBody.ts. Rib, scope, launcher: bodkinTop.ts. Magazines:
 * bodkinMag.ts. Origin near the top of the pistol grip; muzzle toward -Z.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { bakeAo } from '../kit/ao';
import { bakeModAo, pruned } from './modAo';
import { damp } from '../../../core/math';
import { bump, hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import { fill, pullTrigger } from './common';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { OPTIC_GLOWS, acog, acogShade } from './optics';
import { TORCH, weaponLight } from './light';
import { LASER_GLOW, RIFLE_LAM_RANGE, lamSocket, weaponLam } from './laser';
import { BORE, MUZZLE, OICW_BORE, OICW_MUZZLE, RISER, RIB_AXIS, RIB_DECK, belly, unworn } from './bodkinParts';
import { actionMods, barrel, chamber, chargingHandle, gripAndGuard, shell, sidePad } from './bodkinBody';
import { MAG20_OUT, NADES, feed20, launcher, opticRail, rib, scope } from './bodkinTop';
import { EXT, STD, feed, magazines } from './bodkinMag';

/** Where the 4x optic clamps on the rib. */
const OPTIC_AT = [0, RIB_DECK + 0.0060, -0.040] as const;

const inside = (tag: 'Std' | 'Ext', blocks: readonly number[]): string[] => [...blocks.map(n => `dart${tag}${n}`), `follower${tag}`, `spring${tag}`];
const MAG_STD = ['magStd', ...inside('Std', STD.blocks)];
const MAG_EXT = ['magExt', ...inside('Ext', EXT.blocks)];
/** What is on the gun as issued, for shading. */
const STANDARD = ['ribPlug', 'ribOptic', 'scopeFront', 'chamber', 'riser0', 'riser1', 'riser2', 'riser3', 'charge', 'selector', 'trigger', 'mag', ...MAG_STD];

function buildBodkin(kit: Kit): { model: Model; mods: ViewDef['mods'] } {
  const m = kit.mesher();
  m.bevel = 0.0014;
  shell(m);
  gripAndGuard(m);
  chamber(m);
  chargingHandle(m);
  barrel(m);
  rib(m);
  scope(m);
  opticRail(m);
  magazines(m);
  actionMods(m);
  launcher(m);
  let optic!: ReturnType<typeof acog>;
  unworn(m, () => { optic = acog(m, OPTIC_AT); });
  sidePad(m, 'padLight', -1);
  sidePad(m, 'padLam', 1);
  unworn(m, () => {
    weaponLight(m, [-0.0395, 0.0170, -0.3300], -Math.PI / 2);
    weaponLam(m, [0.0395, 0.0170, -0.3300], Math.PI / 2);
  });

  // Shade the gun as issued, then each mod on its own on top, so a hidden part never darkens the bare rifle.
  bakeAo(pruned(m.tree, name => STANDARD.includes(name)));
  const without = (...gone: string[]): string[] => STANDARD.filter(n => !gone.includes(n));
  bakeModAo(m.tree, [
    { on: STANDARD, shade: [['tungstenMuzzle'], ['tungstenBreech'], ['tungstenMagStd'], ['magwell'], ['padLight', 'light'], ['padLam', 'lam']] },
    { on: without('selector'), shade: [['burstCam'], ['autoSear']] },
    { on: without('ribOptic', 'scopeFront'), shade: [['ribRail', 'acog', 'acogFront']] },
    { on: without(...MAG_STD), shade: [[...MAG_EXT, 'tungstenMagExt']] },
    { on: without('ribPlug'), shade: [['oicw', 'oicwBarrel', 'oicwBolt', 'oicwMag', 'nadeFollower', ...Array.from({ length: NADES }, (_, i) => `nade${i}`)]] },
  ], 0.0025, 0.8);

  const model = new Model(m, kit.mats, {
    ao: false,
    glows: { reticle: [0xff4a1c, 7], status: [0x35c8ff, 2.2], oicwStatus: [0xff8a28, 3], torch: TORCH, laser: LASER_GLOW, ...OPTIC_GLOWS },
  });
  acogShade(model);
  lamSocket(model);

  model.socket('muzzle', [0, BORE, MUZZLE - 0.004]);
  // The launcher's (Weapons.shootGun picks barrel 1 when it is up).
  model.socket('muzzle1', [0, OICW_BORE, OICW_MUZZLE - 0.004]);
  model.socket('eject', [0, -0.0180, 0.0900]);

  model.hand('gripR', [0.0180, -0.0560, 0.0140], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.0010, belly(-0.2280) - 0.0030, -0.2280]);

  model.grasp('magHold', [-0.0160, -0.0560, -0.0040], [0.92, 0.35, 0.12], [0.22, -0.15, -0.96], 'mag');
  model.grasp('chargeHold', [-0.0180, -0.0080, 0.0040], [0.95, 0.26, -0.15], [0.2, 0.12, -0.97], 'charge');
  // The 20 mm magazine: palm on its outer face down by the foot, fingers forward along it and under.
  model.grasp('oicwMagHold', [MAG20_OUT[0] * 0.0960 - 0.0170, MAG20_OUT[1] * 0.0960 + 0.0036, 0.0240], [0.96, 0.26, 0.10], [0.22, -0.20, -0.95], 'oicwMag');
  model.grasp('oicwBoltHold', [-0.0220, -0.0060, 0.0060], [0.95, 0.26, -0.15], [0.2, 0.12, -0.97], 'oicwBolt');

  const mods: ViewDef['mods'] = {
    bodkinAcog: { ...optic, also: 'ribRail' },
    bodkinMag: { part: 'magExt', hides: 'magStd' },
    bodkinBurst5: { part: 'burstCam', hides: 'selector' },
    bodkinAuto: { part: 'autoSear', hides: 'selector' },
    bodkinTungsten: { part: 'tungstenMuzzle', also: ['tungstenBreech', 'tungstenMagStd', 'tungstenMagExt'] },
    bodkinOicw: { part: 'oicw', hides: 'ribPlug' },
    bodkinLight: { part: 'light', also: 'padLight' },
    bodkinLam: { part: 'lam', also: 'padLam', laser: 'lam', laserRange: RIFLE_LAM_RANGE },
    bodkinMagwell: { part: 'magwell' },
  };
  return { model, mods };
}

/** The scope ahead of its eyepiece goes once the gun is this far up to the eye, as the ACOG's does (rig.ts `INNER_AT`). */
const SCOPE_OPEN = 0.85;

/** How each kind of launcher reload runs, as parts of its whole: the box out, the new one in, home, and (empty) the handle. */
const FULL20 = { out: 0.08, gone: 0.30, back: 0.38, slide: 0.49, home: 0.55, rack: true } as const;
const PART20 = { out: 0.08, gone: 0.32, back: 0.43, slide: 0.56, home: 0.62, rack: false } as const;

/** Rounds in the launcher now. */
const loaded = (a: Anim): number => (a.altMag < 0 ? NADES : Math.min(NADES, a.altMag));

/** One gun's clip, with what it remembers of the weapon that is not up: each keeps its own count on show. */
function makeClip(): (a: Anim) => void {
  let raised = 0;
  let darts = 1;
  let rounds = NADES;
  let climb = 0;

  /**
   * The launcher's reload. The left hand comes off the fore-end, closes on the box, pulls it out along its own lean, takes it away
   * down to the pouch, brings a full one up in line, pushes it home, and after a dry gun draws the handle and lets it fly. The box
   * is never out of the hand while it can be seen. No roll, no yaw.
   */
  function reload20(a: Anim, p: number): void {
    const P = a.parts;
    const t = a.reloadFromEmpty || a.altMag === 0 ? FULL20 : PART20;
    const box = P.oicwMag!;
    const pull = inQuad(seg(p, t.out, t.out + 0.09)) * (1 - inOut(seg(p, t.slide, t.home)));
    const away = inOut(seg(p, t.out + 0.065, t.gone)) * (1 - outCubic(seg(p, t.back, t.slide + 0.015)));
    box.position.x += MAG20_OUT[0] * pull * 0.060 - away * 0.075;
    box.position.y += MAG20_OUT[1] * pull * 0.060 - away * 0.330;
    box.position.z += away * 0.060;
    box.visible = p < t.gone || p > t.back;
    rounds = p > (t.gone + t.back) / 2 ? NADES : loaded(a);

    const seat = p >= t.home ? thud(seg(p, t.home, t.home + 0.11)) : 0;
    const back = t.rack ? inOut(seg(p, 0.735, 0.815)) * (1 - inQuad(seg(p, 0.835, 0.860))) : 0;
    const shut = t.rack && p >= 0.860 ? thud(seg(p, 0.860, 0.960)) : 0;
    P.oicwBolt!.position.z += back * 0.056;

    const present = hold(p, 0, 0.12, t.rack ? 0.90 : 0.76, 1);
    a.gunR.x += present * 0.10 + seat * 0.035 - back * 0.030 + shut * 0.020;
    a.gunP.x -= seat * -0.006 + present * 0.012;
    a.gunP.y += present * 0.022 + seat * 0.006;
    a.gunP.z += back * 0.014 - present * 0.040 - shut * 0.008;

    const h = a.left;
    h.fingerRate = 36;
    h.to('oicwMagHold', inOut(seg(p, 0.0, t.out - 0.01)));
    h.to('pouchL', inOut(seg(p, t.gone - 0.02, (t.gone + t.back) / 2)));
    h.to('oicwMagHold', inOut(seg(p, (t.gone + t.back) / 2, t.back + 0.01)));
    if (t.rack) h.to('oicwBoltHold', inOut(seg(p, 0.625, 0.725)));
    h.to('gripL', inOut(seg(p, t.rack ? 0.875 : 0.73, t.rack ? 1 : 0.95)));
    h.shape(HANDS.ball, hold(p, 0.02, t.out - 0.01, t.home + 0.05, t.home + 0.12));
    if (t.rack) h.shape(HANDS.pinch, hold(p, 0.67, 0.73, 0.835, 0.89));
  }

  return a => {
    const P = a.parts;
    raised = damp(raised, a.alt ? 1 : 0, 12, a.dt);
    P.scopeFront!.visible = a.aim < SCOPE_OPEN;
    a.glow('reticle', 1);

    if (a.alt) {
      // The long barrel runs back through the rib's windows and eases home; the handle goes with it.
      const s = a.sinceFire;
      const kick = s < 0.035 ? outCubic(s / 0.035) : s < 0.24 ? 1 - inOut((s - 0.035) / 0.205) : 0;
      P.oicwBarrel!.position.z += kick * 0.020;
      P.oicwBolt!.position.z += kick * 0.055;
      pullTrigger(a, 0.09, 0.32);
      a.glow('status', 0.35);
      a.glow('oicwStatus', 1.1 + kick * 0.9);
      if (a.reload < 0) rounds = loaded(a);
      // Once the barrel is on its way home the next round goes up, and the stack with it.
      climb = 1 - inOut(seg(s, 0.06, 0.22));
    } else {
      // Twelve hundred a minute: a chamber stroke is over before the next dart.
      const c = Math.min(1, a.sinceFire / 0.046);
      pullTrigger(a, 0.052, 0.28);
      a.glow('status', 0.8 + (1 - c) * 0.6);
      a.glow('oicwStatus', 0.25);
    }

    // Raising the launcher lifts the gun a touch; nothing of it is left once aimed.
    const lift = raised * (1 - a.aim);
    a.gunR.x += lift * 0.045;
    a.gunP.y += lift * 0.009;
    a.gunP.z += lift * 0.012;

    if (a.draw < 1) {
      const k = 1 - outCubic(a.draw);
      a.gunP.y -= k * 0.065;
      a.gunR.x -= k * 0.38;
    }

    const p = a.reload;
    const empty = a.reloadFromEmpty || a.mag <= 0;
    if (!a.alt) darts = p > (empty ? 0.36 : 0.4) ? 1 : fill(a);
    // Between two darts the stack has the length of a chamber stroke to move up in.
    const step = a.alt || p >= 0 ? 0 : 1 - outCubic(Math.min(1, a.sinceFire / 0.046));
    if (p >= 0) {
      if (a.alt) reload20(a, p);
      else reloadDarts(a, p, empty);
    }
    // In the window by the barrel each dart takes the place of the one before it; the last ones leave it empty from below.
    const seated = p < 0 || p > (empty ? 0.56 : 0.63);
    const left = Math.ceil((seated || a.alt ? darts : fill(a)) * STD.rounds - 1e-6);
    P.chamber!.position.y -= step * RISER.step;
    for (let i = 0; i < RISER.darts; i++) P[`riser${i}`]!.visible = i < left;
    feed(P, 'Std', darts, step);
    feed(P, 'Ext', darts, step);
    feed20(P, rounds, a.alt && p < 0 ? climb : 0);
  };
}

/** The rifle's own reload: the magazine behind the grip, and the handle after a dry one. No roll, no yaw. */
function reloadDarts(a: Anim, p: number, empty: boolean): void {
  const P = a.parts;
  const out = empty ? seg(p, 0.05, 0.22) : seg(p, 0.06, 0.26);
  const inn = empty ? seg(p, 0.40, 0.555) : seg(p, 0.44, 0.62);
  const away = inQuad(out) * (1 - outCubic(inn));
  const mag = P.mag!;
  mag.position.y -= away * 0.30;
  mag.position.z += away * 0.015;
  if (empty ? p > 0.24 && p < 0.37 : p > 0.28 && p < 0.41) mag.visible = false;

  const seat = empty ? (p >= 0.55 ? thud(seg(p, 0.55, 0.67)) : 0) : (p >= 0.62 ? thud(seg(p, 0.62, 0.76)) : 0);
  const rack = empty ? bump(p, 0.76, 0.90) : 0;
  P.charge!.position.z += rack * 0.066;

  const present = hold(p, 0.0, 0.14, empty ? 0.88 : 0.78, 1);
  // Up and a little out, so the magazine behind the grip and the hand on it are in view and the butt is not.
  a.gunR.x += present * 0.120 + seat * 0.045 - rack * 0.03;
  a.gunP.x -= present * 0.020;
  a.gunP.y += present * 0.110 + seat * 0.012;
  a.gunP.z -= present * 0.060 - rack * 0.012;

  const h = a.left;
  h.fingerRate = 38;
  if (empty) {
    h.to('magHold', inOut(seg(p, 0.0, 0.07)));
    h.to('pouchL', inOut(seg(p, 0.21, 0.32)));
    h.to('magHold', inOut(seg(p, 0.38, 0.47)));
    h.to('chargeHold', inOut(seg(p, 0.66, 0.75)));
    h.to('gripL', inOut(seg(p, 0.91, 1)));
    h.shape(HANDS.cup, hold(p, 0.02, 0.07, 0.58, 0.64));
    h.shape(HANDS.pinch, hold(p, 0.71, 0.76, 0.89, 0.94));
  } else {
    h.to('magHold', inOut(seg(p, 0.0, 0.08)));
    h.to('pouchL', inOut(seg(p, 0.25, 0.38)));
    h.to('magHold', inOut(seg(p, 0.43, 0.54)));
    h.to('gripL', inOut(seg(p, 0.72, 0.96)));
    h.shape(HANDS.cup, hold(p, 0.02, 0.08, 0.66, 0.74));
  }
}

export function bodkinDef(kit: Kit): ViewDef {
  const { model, mods } = buildBodkin(kit);
  return {
    id: 'bodkin',
    model,
    pos: [0.135, -0.124, -0.41],
    rot: [0.02, 0.075, 0],
    // Aimed through the scope's thin eyepiece, level on the reticle floating in it.
    sight: [0, RIB_AXIS, -0.020],
    relief: 0.23,
    recoil: { back: 0.022, lift: 0.004, pitch: 0.022, yaw: 0.003, roll: 0.004, omega: 52, zeta: 0.65 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.018,
    mods,
    irons: 'ribOptic',
    animate: makeClip(),
  };
}
