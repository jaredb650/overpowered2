/**
 * The Ultramag: a long-slide hand cannon after the Czech long-range pistol of the 2010s, built big. A dark slide with polished flats over a
 * blued frame that runs flush to the muzzle, a deep flute rolled into each flank of the dust cover with a counterweight rod riding in it,
 * a guard that grows out of the belly and throws a spur forward, a ring hammer over a swept beavertail, and oxblood grips chequered in
 * lozenges.
 *
 * Every shot throws the slide far back and lets it hang there: the case leaves through the port, the next round climbs out of the
 * magazine, and the slide snaps home with it into the chamber you can see through the port. Origin at the top of the grip.
 *
 * Its mods (weapons/mods.ts), each a part shown while fitted, all stacking: a square suppressor on a barrel stub, its top under the sight
 * line; a reflex sight on the slide ahead of the rear sight, close to the eye for a wide window; a laser module under the dust cover; an
 * extended magazine standing out of the grip; a compensator in the can's place; a lightened slide; a hair trigger; a magwell. The Hyper Mag
 * Rebarrel swaps the whole upper for the Twin Tail (ultramagHyper.ts).
 *
 * Shared stations and finishes: ultramagParts.ts. Frame and grip: ultramagFrame.ts. Slide and barrel: ultramagSlide.ts. Magazine:
 * ultramagMag.ts. Muzzle and rail: ultramagMuzzle.ts.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import type { PartNode } from '../kit/mesher';
import { bump, hold, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { bakeModAo } from './modAo';
import { OPTIC_GLOWS } from './optics';
import { TORCH, weaponLight } from './light';
import { animateRiotShield, attachRiotShieldHand, buildRiotShield } from './shield';
import { unworn } from './bodkinParts';
import { frame } from './ultramagFrame';
import { barrel, slide } from './ultramagSlide';
import { magazine, magwell } from './ultramagMag';
import { compensator, laser, suppressor } from './ultramagMuzzle';
import {
  BORE, CAN_LEN, COMP_LEN, FEED_Y, FW, HYPER_CAN_GAP, HYPER_MUZZLE, HYPER_NOSE, HYPER_POST_Z, HYPER_REAR_Z, HYPER_RMR_Y, HYPER_RMR_Z, HYPER_SIGHT_Y,
  JAW_BOT, JAW_W, MUZZLE, POST_Z, REAR_Z, RMR_Z, S, SIGHT_Y, SW, SY1, TRAVEL, YB, k,
} from './ultramagParts';
import { COMP, ULTRAMAG_SLIDE } from '../../mods';

function buildUltramag(kit: Kit): { model: Model; dotLook: NonNullable<ViewDef['mods']>['ultramagDot']; shieldLook: NonNullable<ViewDef['mods']>['ultramagShield'] } {
  const m = kit.mesher();
  m.bevel = 0.0012;
  frame(m);
  barrel(m);
  const dotLook = slide(m);
  magazine(m);
  magwell(m);
  suppressor(m);
  compensator(m);
  laser(m);
  // The shop's weapon light (weapons/mods.ts LIGHT_GUNS), hidden until fitted: on the dust cover's left, as the laser has the rail.
  unworn(m, () => weaponLight(m, [-0.0333, -0.0089, -0.2396], -Math.PI / 2, 0.95));
  shrink(m.tree, S);
  // Built after `shrink` so the shared ballistic riot shield keeps its true 1:1 scale across all four pistols.
  const shieldLook = buildRiotShield(m);
  // Shaded as issued, then each mod on top of what it is fitted to, so a part that is not on the gun never darkens the bare one.
  const GUN = ['weight', 'slideStop', 'hammer', 'trigger', 'triggerStd', 'slide', 'mag', 'stack', 'feedRound'];
  const STOCK = [...GUN, 'slideStd', 'barrelStd'];
  const TAIL = [...GUN, 'hyperShroud', 'slideHyper', 'flapR', 'flapL'];
  bakeModAo(m.tree, [
    { on: STOCK, shade: [['', ...STOCK], ['light'], ['lam'], ['magExt'], ['magwell'], ['rmr'], ['can'], ['comp', 'compStd']] },
    { on: STOCK.filter(n => n !== 'triggerStd'), shade: [['triggerRace']] },
    { on: GUN, shade: [['slideLight', 'barrelLight']] },
    { on: [], shade: [['shield'], ['compHyper']] },
  ], 0.0026, 0.9);
  // The Twin Tail's bright flats take a deeper shade, or its back plate flares white behind the sights.
  bakeModAo(m.tree, [{ on: TAIL, shade: [['hyperShroud', 'slideHyper', 'flapR', 'flapL'], ['rmrHyper'], ['canHyper']] }], 0.0034, 1.25);
  const model = new Model(m, kit.mats, {
    ao: false,
    glows: {
      sight: [0xff6a1a, 7], rear: [0xffe2c4, 2], accent: [0xff2a1c, 1.6],
      // Dim as built, which is how the shop's studio and a dropped gun show it: the clip flares it with the shot.
      hyper: [0xff5814, 1.2], hyperRear: [0xff6a1a, 4],
      // The Hyper Mag's heat wells: black until it fires.
      vent: [0xff7a18, 0.004], laser: [0xff3020, 7], dot: OPTIC_GLOWS.dot, torch: TORCH,
    },
  });
  model.socket('muzzle', k([0, BORE, MUZZLE - 0.004]));
  // Parented to `can` and `comp` so shifting them forward on Hyper Mag Rebarrel carries their active muzzle sockets with them.
  model.socket('muzzleCan', k([0, 0, -CAN_LEN - 0.002]), [0, 0, 0], 'can');
  model.socket('muzzleComp', k([0, 0, -COMP_LEN - 0.002]), [0, 0, 0], 'comp');
  model.socket('muzzleHyper', k([0, BORE, HYPER_MUZZLE - 0.004]));
  // The laser's lens (laser(): the part's pivot and its 1.25 scale), facing down the bore.
  // On the module's own part, so it goes where the Hyper Mag's jaw moves the module.
  model.socket('laser', k([-0.0075, -0.0135 * 1.25, -0.0367 * 1.25]), [0, 0, 0], 'lam');
  model.socket('eject', k([SW + 0.004, BORE + 0.014, -0.022]));
  model.hand('gripR', k([0.024, -0.07, 0.077]), [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.pistolSupport('gripL', k([-0.034, -0.072, 0.07]));
  model.hand('magHold', k([-0.017, -0.1, 0.022]), [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  // The left hand back round the firing one, a little high, its thumb along the slide stop.
  model.pistolSupport('slideReleaseHold', k([-0.037, -0.060, 0.060]));
  attachRiotShieldHand(model);
  return { model, dotLook, shieldLook };
}

/** Scales a built mesh tree about the origin: every vertex and every part's pivot. Normals keep under a uniform scale. */
function shrink(node: PartNode, s: number): void {
  node.pivot.multiplyScalar(s);
  for (const layer of node.layers.values()) for (let i = 0; i < layer.p.length; i++) layer.p[i] = layer.p[i]! * s;
  for (const child of node.children) shrink(child, s);
}

/** Fire-cycle timing, seconds after the shot: the slide is back, starts home, slams shut. Well inside the 0.36 s interval. */
const BACK_END = 0.036;
const HOME_START = 0.125;
const HOME_END = 0.215;
/** How long the round is still shown in the chamber after that, before the one under it takes its place. */
const CHAMBERED = 0.032;

/**
 * A magazine change, as shares of the reload: the old one lets go and is out of sight, the new one comes into view in the hand, stands under
 * the well, and seats. Tied to the owner's recordings (weapons/data.ts `reloadFoley`).
 */
interface Swap { drop: number; out: number; gone: number; show: number; align: number; seat: number }
const EMPTY: Swap = { drop: 0.05, out: 0.20, gone: 0.215, show: 0.301, align: 0.395, seat: 0.505 };
const TACTICAL: Swap = { drop: 0.06, out: 0.24, gone: 0.255, show: 0.395, align: 0.510, seat: 0.640 };

/** Moves the magazine: the old one falls free down the grip's line, the new one swings in from the belt, lines up, and is driven home. */
function swapMagazine(a: Anim, p: number, t: Swap): void {
  const mag = a.parts.mag!;
  // Down the grip's own line: 0.265 back for every 1 down.
  let along: number;
  if (p < t.gone) {
    const fall = seg(p, t.drop, t.out);
    along = inQuad(fall) * 0.34;
    mag.rotation.x -= inQuad(seg(p, t.drop + 0.06, t.out)) * 0.5;
  } else {
    const swing = 1 - outCubic(seg(p, t.show - 0.02, t.align));
    along = 0.118 * (1 - inQuad(seg(p, t.align - 0.025, t.seat)));
    mag.position.x -= swing * 0.085;
    mag.position.y -= swing * 0.150;
    mag.position.z += swing * 0.020;
    mag.rotation.x += swing * 0.55;
    mag.rotation.z -= swing * 0.35;
    mag.visible = p > t.show;
  }
  mag.position.y -= along;
  mag.position.z += along * 0.265;
}

/** The gun while the magazine is changed: up and canted to open the well, a flick that sheds the old one, a dip to meet the new one, a jolt as it seats. */
function presentWell(a: Anim, p: number, t: Swap, end: number): void {
  // Up at once; half way down again while the left hand finds its grip, the rest once the gun is ready.
  const up = outCubic(seg(p, 0, 0.15)) * (1 - 0.48 * inOut(seg(p, t.seat + 0.04, end))) * (1 - inOut(seg(p, end - 0.02, 0.985)));
  const flick = bump(p, t.drop - 0.03, t.out - 0.02);
  // It never stands still: it sinks and rolls slowly toward the hand that is coming, and rises off the blow.
  const reach = inOut(seg(p, t.out, t.seat)) * (1 - inOut(seg(p, t.seat, t.seat + 0.20)));
  const seat = p >= t.seat ? thud(seg(p, t.seat, t.seat + 0.15)) : 0;
  const brace = bump(p, t.align, t.seat);
  a.gunR.z -= up * 0.30 + flick * 0.12 + reach * 0.10;
  a.gunR.x += up * 0.27 + flick * 0.12 + reach * 0.05 + seat * 0.085 - brace * 0.03;
  a.gunR.y += up * 0.10 + reach * 0.05;
  // High and toward the middle, so the well and everything that goes in and out of it is on the screen.
  a.gunP.x -= up * 0.060 + reach * 0.012;
  a.gunP.y += up * 0.142 + flick * 0.014 - reach * 0.012 - brace * 0.008 + seat * 0.020;
  a.gunP.z -= up * 0.050 + flick * 0.012;
}

function clip(a: Anim): void {
  const parts = a.parts;
  const time = a.sinceFire;
  const reload = a.reload;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
  const lightSlide = a.mods?.has('ultramagSlide') === true;
  const hairTrigger = a.mods?.has('ultramagTrigger') === true;
  const hyper = a.mods?.has('ultramagHyper') === true;

  // The lightened slide runs its cycle in 56% of the stock time; the Hyper Mag's is heavier, longer and slower.
  const cycle = lightSlide ? ULTRAMAG_SLIDE.cycle : hyper ? 1.28 : 1;
  const backEnd = BACK_END * cycle;
  const homeEnd = HOME_END * cycle;
  const travel = hyper ? TRAVEL * 1.18 : TRAVEL;

  const shot = a.shots > 0 && reload < 0;
  const fired = shot && time < (hyper ? 0.6 : 0.45);
  const cycling = shot && time < homeEnd + CHAMBERED * cycle;
  // Slide position, 0 home to 1 at full travel. It is thrown back, hangs, and the spring takes it home faster and faster, into a stop.
  let back = cycling ? outQuad(seg(time, 0.004 * cycle, backEnd)) * (1 - seg(time, HOME_START * cycle, homeEnd) ** 1.8) : 0;
  let lift = inOut(seg(time, backEnd + 0.008 * cycle, 0.108 * cycle));
  let feeding = cycling && a.mag > 0 && time >= backEnd;
  // An empty magazine locks the slide open.
  if (a.mag <= 0 && reload < 0) back = a.shots > 0 && time < backEnd ? outQuad(seg(time, 0.004 * cycle, backEnd)) : 1;
  if (reload >= 0) {
    if (fromEmpty) {
      // Locked open until the thumb trips the slide stop at 0.80; it strips the top round on the way.
      back = 1 - seg(reload, 0.8, 0.875) ** 1.6;
      lift = inOut(seg(reload, 0.72, 0.8));
      feeding = reload >= 0.72 && reload < 0.9;
    } else {
      // A round is still in the chamber: the slide stays shut.
      back = 0;
      feeding = false;
    }
  }
  parts.slide!.position.z += back * travel * S;
  parts.weight!.position.z -= back * (hyper ? 0.032 : 0.026) * S;
  // The hammer drops on the pin, and the slide rides it down past full cock.
  const down = shot && time < backEnd ? 1 - seg(back, 0.08, 0.5) : 0;
  parts.hammer!.rotation.x += back * 0.42 - down * 0.62;

  const cartridge = parts.feedRound!;
  // At rest the slide covers the top round, so it can always show while there is one. In a reload they come up in the new magazine.
  const loaded = reload >= 0.2 || (reload < 0 ? a.mag > 0 : !fromEmpty && a.mag > 0);
  cartridge.visible = loaded;
  parts.stack!.visible = reload >= 0.2 || a.mag > 1;
  if (feeding) {
    // The spring throws it up a touch over the bore line, nose high, while the slide hangs, where the eye sees it through the
    // open top with the gun held level; then the breech face strips it forward, down onto the line and home.
    const home = 1 - back;
    const ramp = inOut(seg(home, 0, 0.4));
    cartridge.position.y += (lift * (BORE + 0.002 - FEED_Y) - ramp * 0.002) * S;
    cartridge.position.z -= home * TRAVEL * S;
    cartridge.rotation.x += 0.16 * lift * (1 - inOut(seg(home, 0.15, 0.55)));
  }
  pullTrigger(a, hairTrigger ? 0.032 : 0.06, hairTrigger ? 0.24 : 0.36);
  // The irons' three dots go dark under a fitted optic, so only its dot shows in the window.
  const irons = a.mods?.has('ultramagDot') ? 0 : 1;
  a.glow('sight', irons);
  a.glow('rear', irons);
  a.glow('hyperRear', irons);
  // The line at the root of the flute: next to nothing at rest, lit by the shot and gone as the slide shuts.
  a.glow('accent', 0.35 + (fired ? Math.exp(-time / 0.11) * 3.2 : 0) + a.heat * 0.8);
  // The Hyper Mag's thin lines are a dim ember at rest, as the shop's studio shows them, and flare with the shot.
  a.glow('hyper', 0.9 + (fired ? Math.exp(-time / 0.2) * 14 : 0) + a.heat * 5);
  if (hyper) {
    // Its wells glow orange with the shot and cool through red; held fire keeps them lit. The shutters are kicked open and fall shut.
    a.glow('vent', 1 + (fired ? Math.exp(-time / 0.14) * 1150 : 0) + a.heat * a.heat * 500);
    const open = fired ? outQuad(seg(time, 0.004, 0.030)) * (1 - inOut(seg(time, 0.110, 0.330))) : 0;
    const settle = fired && time >= 0.330 ? bump(time, 0.330, 0.400) * 0.05 : 0;
    parts.flapR!.rotation.z += open * 0.72 + settle;
    parts.flapL!.rotation.z -= open * 0.72 + settle;
  }
  if (fired) {
    // A compensator's ports hold recoil down (`COMP.flip`); the slide still runs its whole cycle.
    const comp = a.mods?.has('ultramagComp') ? COMP.flip : 1;
    // Up in a frame and a half, over a round top, and down with the arms: not a spike that falls straight off again.
    const rise = hyper ? 0.026 : 0.020, fall = hyper ? 0.082 : lightSlide ? 0.032 : 0.042;
    const x = (time - rise) / fall;
    const kick = (x < 0 ? outQuad(time / rise) : (1 + x) * Math.exp(-x)) * comp;
    // The slide slamming shut tips the muzzle down a hair and carries the gun forward.
    const slam = time >= homeEnd && a.mag > 0 ? thud(seg(time, homeEnd, homeEnd + 0.16)) * (1 - 0.6 * a.aim) * (hyper ? 1.7 : lightSlide ? 0.6 : 1) : 0;
    if (hyper) {
      // A violent flip and a hard shove back, straight up and back with no roll, and a slower settle.
      const env = kick * (1 - a.aim * 0.42);
      a.gunR.x += env * 0.34 - slam * 0.020;
      a.gunP.z += env * 0.052 - slam * 0.005;
      a.gunP.y += env * 0.018;
    } else {
      const env = kick * (1 - a.aim * 0.5) * (lightSlide ? 0.88 : 1);
      a.gunR.x += env * 0.12 - slam * 0.020;
      a.gunP.z += env * 0.024 - slam * 0.005;
      a.gunP.y += env * 0.006;
    }
  }
  const hand = a.left;
  if (a.draw < 1) {
    // Up from the hip in the right hand; the left closes round it on the way.
    const lower = 1 - outCubic(a.draw);
    a.gunP.y -= lower * 0.1;
    a.gunP.z += lower * 0.07;
    a.gunR.x += lower * 0.6;
    const late = 1 - outCubic(seg(a.draw, 0.35, 1));
    hand.nudge.x -= late * 0.07;
    hand.nudge.y -= late * 0.10;
  } else if (reload < 0) {
    // The grip takes its weight: a small dip and back.
    const take = bump(a.sinceDraw, 0, 0.17) * (1 - a.aim);
    a.gunR.x -= take * 0.030;
    a.gunP.y -= take * 0.004;
  }
  if (reload >= 0) {
    const t = fromEmpty ? EMPTY : TACTICAL;
    hand.fingerRate = 44;
    swapMagazine(a, reload, t);
    // The right thumb drops the old one, so the left goes straight to the belt and comes back with the new one in it.
    hand.to('pouchL', inOut(seg(reload, 0.015, t.out - 0.03)));
    hand.to('magHold', inOut(seg(reload, t.out, t.show)));
    hand.shape(HANDS.cup, hold(reload, t.out - 0.02, t.show, t.seat + 0.01, t.seat + 0.09));
    if (fromEmpty) {
      presentWell(a, reload, t, 0.80);
      const drop = reload >= 0.8 ? thud(seg(reload, 0.875, 0.985)) * seg(reload, 0.8, 0.875) : 0;
      a.gunR.x -= drop * 0.055;
      a.gunP.z -= drop * 0.012;
      // Off the magazine's foot, up round the firing hand to the grip it is used to, and the thumb rides down the slide stop.
      const press = hold(reload, 0.74, 0.795, 0.83, 0.89);
      parts.slideStop!.position.y -= press * 0.0030 * S;
      hand.to('slideReleaseHold', inOut(seg(reload, t.seat + 0.035, 0.71)));
      hand.shape(HANDS.pistolSupport, inOut(seg(reload, 0.60, 0.71)));
      hand.nudge.y -= press * 0.004;
      hand.to('gripL', inOut(seg(reload, 0.84, 0.95)));
    } else {
      presentWell(a, reload, t, 0.72);
      hand.to('gripL', inOut(seg(reload, t.seat + 0.045, 0.88)));
    }
  }
  animateRiotShield(a, 'ultramagShield');
}

export function ultramagDef(kit: Kit): ViewDef {
  const { model, dotLook, shieldLook } = buildUltramag(kit);
  return {
    id: 'ultramag', model,
    pos: [0.13, -0.138, -0.41], rot: [0.02, 0.06, 0],
    sight: k([0, SIGHT_Y, POST_Z + 0.0042]), rear: k([0, SIGHT_Y, REAR_Z]), relief: 0.66,
    mods: {
      ultramagShield: shieldLook,
      // Muzzle mods precede ultramagHyper so muzzleCan / muzzleComp win when paired with Hyper Mag (riding forward via alsoMoves).
      ultramagCan: { part: 'can', muzzle: 'muzzleCan' },
      // Level, low-profile open reflex dot on the eye line with clear unobstructed glass and lower-1/3 iron witness.
      // Precedes ultramagHyper so the RMR sight picture wins over Hyper Mag's extended irons when both are fitted.
      ultramagDot: dotLook,
      ultramagLam: { part: 'lam', laser: 'laser' },
      ultramagMag: { part: 'magExt' },
      ultramagMagwell: { part: 'magwell' },
      ultramagComp: { part: 'comp', muzzle: 'muzzleComp', flip: COMP.flip },
      ultramagLight: { part: 'light' },
      ultramagSlide: { part: 'slideLight', also: 'barrelLight', hides: ['slideStd', 'barrelStd'] },
      ultramagTrigger: { part: 'triggerRace', hides: 'triggerStd' },
      // With the compensator fitted too, the Hyper Mag's own body (`compHyper`) shows on the stub in the stock one's place; with
      // the suppressor, the barrel stub that reaches it (`canHyper`); with the reflex sight, its cradle (`rmrHyper`).
      ultramagHyper: {
        part: 'hyperShroud',
        also: ['slideHyper', 'compHyper', 'canHyper', 'rmrHyper'],
        hides: ['slideStd', 'barrelStd', 'compStd'],
        muzzle: 'muzzleHyper',
        sight: k([0, HYPER_SIGHT_Y, HYPER_POST_Z]),
        rear: k([0, HYPER_SIGHT_Y, HYPER_REAR_Z]),
        relief: 0.66,
        alsoMoves: [
          // The compensator bolts to the middle slab's face; the suppressor butts against the jaw's nose, further out.
          { part: 'comp', z: (HYPER_MUZZLE - MUZZLE) * S },
          { part: 'can', z: (HYPER_NOSE + HYPER_CAN_GAP - MUZZLE) * S },
          // The weapon light clamps to the jaw's left flank, under its window; the laser hangs under the jaw.
          { part: 'light', x: -(JAW_W - FW) * S, y: -0.016 * S },
          { part: 'lam', y: (JAW_BOT - YB) * S },
          // The reflex sight goes forward and up on to its cradle, and its dot with it (rig.ts moves a sight with its part).
          { part: 'rmr', y: (HYPER_RMR_Y - SY1) * S, z: (HYPER_RMR_Z - RMR_Z) * S },
        ],
      },
    },
    // Damped near critical, so the kick settles without the muzzle dipping below level on the rebound. Straight up and back:
    // no yaw, no roll.
    recoil: { back: 0.05, lift: 0.022, pitch: 0.19, yaw: 0, roll: 0, omega: 24, zeta: 0.8 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.pistolSupport },
    heatPerShot: 0.06, animate: clip,
  };
}
