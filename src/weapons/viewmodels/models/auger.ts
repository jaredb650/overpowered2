/**
 * The AUGER: the 20 mm anti-tank rifle on key 4, a field gun cut down to one man. Rebuilt on 2026-12-31 (owner's words and what was kept of
 * the real rifle are at the top of augerParts.ts).
 *
 * What moves on a shot: the barrel, its yoke and the two bright piston rods run 8.5 cm back into the open cradle and squeeze the spring;
 * the bolt flies the length of its window and its rack spins the toothed wheel under the crank; the tray of rounds steps one place in.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { bakeAo } from '../kit/ao';
import { bump, hold, inCubic, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ModLook, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { bakeModAo, pruned } from './modAo';
import { ARM, ARM_GEARED, BACK, BARREL_KICK, BIPOD_Z, BOLT_RUN, BORE, BRAKE_LEN, GEAR_R, HALF, LOADS, MUZZLE, TIP, YOKE, type Load } from './augerParts';
import { bolt, butt, crank, frame, grip, monopod, motor, receiver } from './augerBody';
import { BIG_BRAKE_LEN, LONG_SHIFT, SHORT_SHIFT, SPRING_LEN, barrel, bipod, cradle, shield } from './augerFront';
import { LOW, LOW_ROUNDS, ROUNDS, loadNames, lowName, magazine, roundName, stack } from './augerMag';
import { REFLECTOR_AIM, SCOPE_EYE, SIGHT_GLOWS, director, reflector, telescope } from './augerSights';

const BUTT = 0.4500;
const SPLAY = 0.5;
/** How far up and back a stroke swings the crank, radians. */
const STROKE = 1.4;

export const AUGER_SIZE = {
  muzzle: MUZZLE, butt: BUTT, length: BUTT - MUZZLE, bare: YOKE - TIP, brake: BRAKE_LEN, bipod: BIPOD_Z, barrelKick: BARREL_KICK, boltRun: BOLT_RUN, receiver: BACK,
} as const;

const ALL_ROUNDS = Array.from({ length: ROUNDS }, (_, i) => roundName(i));
/** What is on the gun as issued. */
const STANDARD = ['trigger', 'barrel', 'tubeStd', 'mouth', 'brakeStd', 'spring', 'mag', 'floorStd', 'follow', ...ALL_ROUNDS, 'gear', 'crank', 'crankStd', 'bolt', 'bipod', 'legL', 'legR', 'monopod', 'reflector'];

function build(kit: Kit): Model {
  const m = kit.mesher();
  m.bevel = 0.0014;
  receiver(m);
  frame(m);
  grip(m);
  butt(m);
  monopod(m);
  crank(m);
  bolt(m);
  cradle(m);
  barrel(m);
  bipod(m);
  magazine(m);
  reflector(m);
  telescope(m);
  director(m);
  motor(m);
  shield(m);

  bakeAo(pruned(m.tree, name => STANDARD.includes(name)));
  const without = (...gone: string[]): string[] => STANDARD.filter(n => !gone.includes(n));
  bakeModAo(m.tree, [
    { on: without('reflector'), shade: [['scope'], ['director']] },
    { on: without('tubeStd'), shade: [['tubeLong'], ['tubeShort']] },
    { on: without('brakeStd'), shade: [['brakeBig']] },
    { on: without('floorStd', ...ALL_ROUNDS), shade: [['floorDeep', LOW_ROUNDS], ...LOADS.map(l => [lowName(l)])] },
    { on: without('crankStd'), shade: [['crankGeared']] },
    { on: STANDARD, shade: [['spades'], ['spadesR'], ['motor', 'motorGear'], ['shield'], ...LOADS.map(loadNames)] },
  ], 0.0040, 0.9);

  const model = new Model(m, kit.mats, { ao: false, glows: { ...SIGHT_GLOWS } });
  model.socket('muzzle', [0, 0, -BRAKE_LEN], [0, 0, 0], 'mouth');
  model.socket('muzzleBrake', [0, 0, -BIG_BRAKE_LEN], [0, 0, 0], 'mouth');
  model.socket('eject', [HALF + 0.004, BORE + 0.002, -0.014]);
  // Right hand on the grip, as on the other key 4 guns; left under the cradle on the hide, palm up.
  model.hand('gripR', [0.0172, -0.043, 0.066], [0, -0.966, 0.259], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.001, -0.004, -0.300]);
  // Under the magazine's outer half from the left: palm up, fingers in toward the gun.
  model.hand('magHold', [-0.100, -0.030, 0.012], [-0.1, 0.1, -0.98], [0.9, 0.1, -0.2], 'mag');
  model.hand('magHoldDeep', [-0.100, -0.084, 0.012], [-0.1, 0.1, -0.98], [0.9, 0.1, -0.2], 'mag');
  // Over the crank's knob from above and outboard, as a hand takes a door knob.
  model.hand('crankHold', [0.002, 0.014, 0.004], [0.8, -0.6, 0], [-0.1, -0.1, -0.99], 'crankGrip');
  return model;
}

// --- Motion ---------------------------------------------------------------------------------------

/**
 * Where the barrel is in its short recoil, 0 home to 1 right back (8.5 cm), `t` seconds after the shot: back inside 0.02 s,
 * held to 0.08, run home by 0.26 and a small overshoot forward that is gone by 0.32.
 */
export function augerBarrel(t: number): number {
  if (t < 0) return 0;
  if (t < 0.02) return outQuad(t / 0.02);
  if (t < 0.08) return 1;
  if (t < 0.26) return 1 - inCubic(seg(t, 0.08, 0.26));
  if (t < 0.32) {
    const u = seg(t, 0.26, 0.32);
    return -0.07 * Math.sin(u * Math.PI) * (1 - u);
  }
  return 0;
}

/** The bolt's run on a shot, 0 home to 1 back: it leaves at 0.04 s, is back by 0.11, and is home by 0.26. */
export function augerBolt(t: number): number {
  if (t < 0.04 || t >= 0.26) return 0;
  if (t < 0.11) return outCubic(seg(t, 0.04, 0.11));
  if (t < 0.15) return 1;
  return 1 - inQuad(seg(t, 0.15, 0.26));
}

/** The shot's blow through the whole gun on top of the rig's spring: full inside 0.012 s, gone by 0.45 s. */
export function augerHit(t: number): number {
  if (t < 0 || t >= 0.45) return 0;
  return (t < 0.012 ? outQuad(t / 0.012) : Math.exp(-(t - 0.012) * 14)) * (1 - seg(t, 0.36, 0.45));
}

/** When the reload's pieces happen, as fractions of it: three ways the gun is reloaded. */
export interface AugerReload {
  /** The magazine starts out of the well and is clear; the new one is seated. */
  out: number; clear: number; seated: number;
  /** The left hand is back under the gun by here. */
  leftHome: number;
  /** Each stroke of the crank, start and end. None: the bolt was never open. */
  strokes: readonly (readonly [number, number])[];
  /** The bolt is let go and is home. */
  release: readonly [number, number];
  /** The gun starts back down to the hip. */
  settle: number;
}
export const AUGER_RELOAD = {
  /** From empty, 2.6 s: magazine out at 0.14 and in at 0.52, three strokes on the clicks at 0.66, 0.74 and 0.82, the bolt at 0.9. */
  empty: { out: 0.12, clear: 0.3, seated: 0.54, leftHome: 0.62, strokes: [[0.64, 0.7], [0.72, 0.78], [0.8, 0.86]], release: [0.88, 0.93], settle: 0.92 },
  /** With a round still chambered, 1.87 s: magazine only, out at 0.19 and in at 0.72. */
  mag: { out: 0.17, clear: 0.42, seated: 0.74, leftHome: 0.94, strokes: [], release: [2, 2], settle: 0.8 },
  /** The geared crank from empty, 2.0 s: magazine out at 0.18 and in at 0.66, one stroke on the click at 0.8, the bolt at 0.9. */
  geared: { out: 0.16, clear: 0.38, seated: 0.68, leftHome: 0.76, strokes: [[0.74, 0.84]], release: [0.88, 0.93], settle: 0.92 },
} as const satisfies Record<string, AugerReload>;

/** The crank's swing through one stroke, 0 down to 1 at the top: up over the first 0.58 of it, back down over the rest. */
function strokeAt(p: number, a: number, b: number): number {
  const mid = a + (b - a) * 0.58;
  return inOut(seg(p, a, mid)) * (1 - inOut(seg(p, mid, b)));
}

function animate(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.08);
  const t = a.sinceFire;
  const k = a.strength;
  const geared = a.mods?.has('augerCrank') === true;

  // The shot: the barrel back into its collar and home, the bolt back and forward in the window, a shove into the shoulder.
  let barrelZ = augerBarrel(t) * BARREL_KICK;
  let boltZ = augerBolt(t) * BOLT_RUN;
  const hit = augerHit(t) * k;
  a.gunP.z += hit * 0.012;
  a.gunP.y += hit * 0.003;
  a.gunR.x += hit * 0.012;
  // The barrel's two stops: back on the buffer, and forward into battery.
  a.gunP.z += (bump(t, 0.02, 0.08) * 0.004 - bump(t, 0.26, 0.32) * 0.005) * k;
  a.gunR.x -= bump(t, 0.26, 0.32) * 0.005 * k;

  // The bipod: folded forward under the collars, swung down and its legs spread as the brace comes on.
  const brace = inOut(a.charge);
  P.bipod!.rotation.x += (1 - brace) * (Math.PI / 2);
  const spread = inOut(seg(a.charge, 0.25, 1)) * SPLAY;
  P.legL!.rotation.z -= spread;
  P.legR!.rotation.z += spread;

  // The geared crank's knob is further out along its longer arm.
  if (geared) { P.crankGrip!.position.z -= ARM_GEARED - ARM; P.crankGrip!.position.x += 0.017; }

  if (a.draw < 1) {
    // Up from low right, the muzzle last.
    const d = 1 - outCubic(a.draw);
    a.gunP.y -= d * 0.07;
    a.gunP.x += d * 0.05;
    a.gunR.x -= d * 0.13;
  }

  const p = a.reload;
  // How many rounds the magazine in view has: the gun's count, or the fresh magazine's once that is the one in view (a full
  // one, or what the reserve can fill).
  let rounds = a.mag;
  let fed = p < 0 && a.mag < a.magSize ? 1 - outCubic(seg(t, 0.13, 0.24)) : 0;
  if (p >= 0) {
    const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
    const R: AugerReload = !fromEmpty ? AUGER_RELOAD.mag : geared ? AUGER_RELOAD.geared : AUGER_RELOAD.empty;
    const span = R.seated - R.clear;
    // The magazine: straight out to the left, then down out of view; a full one up the same way and in.
    const slideOut = inOut(seg(p, R.out, R.out + (R.clear - R.out) * 0.6));
    const drop = inQuad(seg(p, R.out + (R.clear - R.out) * 0.45, R.clear));
    const rise = 1 - outCubic(seg(p, R.clear, R.clear + span * 0.55));
    const slideIn = 1 - inOut(seg(p, R.clear + span * 0.45, R.seated));
    const fresh = p >= R.clear;
    const seat = p >= R.seated ? thud(seg(p, R.seated, R.seated + 0.07)) : 0;
    P.mag!.position.x -= (fresh ? slideIn : slideOut) * 0.2 - seat * 0.004;
    P.mag!.position.y -= (fresh ? rise : drop) * 0.34;
    if (fresh) rounds = Math.min(a.magSize, a.mag + a.reserve);

    // The crank: each stroke swings the knob up and back over the hub and down again, and draws the bolt a share of its run.
    let turn = 0;
    let drawn = 0;
    for (let i = 0; i < R.strokes.length; i++) {
      const s0 = R.strokes[i]![0];
      const s1 = R.strokes[i]![1];
      turn += strokeAt(p, s0, s1);
      drawn += inOut(seg(p, s0, s0 + (s1 - s0) * 0.58));
    }
    const n = Math.max(1, R.strokes.length);
    const let_ = inQuad(seg(p, R.release[0], R.release[0] + (R.release[1] - R.release[0]) * 0.6));
    const home = bump(p, R.release[0] + (R.release[1] - R.release[0]) * 0.5, R.release[1] + 0.02);
    P.crank!.rotation.x += turn * STROKE;
    P.crankGrip!.rotation.x -= turn * STROKE;
    boltZ += (drawn / n) * (1 - let_) * BOLT_RUN;
    barrelZ -= home * 0.006;

    // The gun: the muzzle tips up and the gun is lifted clear of the foot of the screen for the magazine; for the crank it is drawn back across
    // the body and up, so the knob and the hand on it come into view over the receiver. Shoves and tips only.
    const present = hold(p, 0, R.out, R.settle, 1);
    const cranking = R.strokes.length > 0 ? hold(p, R.seated + 0.01, R.strokes[0]![0], R.release[1], 1) : 0;
    a.gunR.x += present * 0.15 - seat * 0.012 - home * 0.01;
    a.gunP.x -= present * 0.045 + cranking * 0.080;
    a.gunP.y += present * 0.078 - cranking * 0.014 - seat * 0.006;
    a.gunP.z += present * 0.02 - cranking * 0.16 + home * 0.006;
    a.gunP.y -= turn * 0.006;

    // Hands: the left takes the magazine out and brings the new one in, then goes back under the gun; the right leaves
    // the grip for the knob, works it, and comes back.
    const l = a.left;
    l.fingerRate = 34;
    l.to(a.mods?.has('augerTray') ? 'magHoldDeep' : 'magHold', inOut(seg(p, 0.02, R.out - 0.01)));
    l.to('gripL', inOut(seg(p, R.seated + 0.015, R.leftHome)));
    l.shape(HANDS.cup, hold(p, 0.03, R.out - 0.01, R.seated, R.seated + 0.04));
    if (R.strokes.length > 0) {
      const r = a.right;
      r.fingerRate = 34;
      const first = R.strokes[0]![0];
      r.to('crankHold', inOut(seg(p, R.seated + 0.02, first - 0.01)));
      r.to('gripR', inOut(seg(p, R.release[0] + 0.03, 1)));
      r.shape(HANDS.crank, hold(p, R.seated + 0.03, first - 0.015, R.release[0] + 0.02, R.release[0] + 0.06));
    }
  }
  P.barrel!.position.z += barrelZ;
  P.spring!.scale.z = 1 - barrelZ / SPRING_LEN;
  P.bolt!.position.z += boltZ;
  // The rack on the bolt turns the wheel; the crank rides a ratchet, so a shot spins the wheel and leaves the handle where it is.
  P.gear!.rotation.x += boltZ / GEAR_R;
  a.glow('mark', 1);
  a.glow('lamp', 1);
  P.motorGear!.rotation.x -= boltZ / 0.0105;
  const deep = a.mods?.has('augerTray') === true;
  const n = Math.min(deep ? ROUNDS * 2 : ROUNDS, Math.max(0, rounds));
  // The lower deck comes up as the last round of the upper one is fired.
  const lift = deep && n === ROUNDS && p < 0 && t < 1 ? 1 - outCubic(seg(t, 0.12, 0.4)) : 0;
  if (n === ROUNDS || n >= a.magSize) fed = 0;
  stack(P, n, fed, deep, lift);
}

/** A load's look: a nose on each of the ten rounds, and on the ten in the lower deck. */
const load = (l: Load): ModLook => ({ part: loadNames(l)[0]!, also: [...loadNames(l).slice(1), lowName(l)] });

export function augerDef(kit: Kit): ViewDef {
  return {
    id: 'auger',
    model: build(kit),
    pos: [0.200, -0.250, -0.400],
    rot: [0.012, 0.050, 0],
    ...REFLECTOR_AIM,
    scopeEye: SCOPE_EYE,
    // Straight back into the shoulder and a climb; no roll, no twist.
    recoil: { back: 0.11, lift: 0.02, pitch: 0.08, yaw: 0, roll: 0, omega: 24, zeta: 0.5 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.022,
    animate,
    mods: {
      augerScope: { part: 'scope', hides: 'reflector' },
      augerDirector: { part: 'director', hides: 'reflector' },
      augerBipod: { part: 'spades', also: 'spadesR' },
      ...Object.fromEntries(LOADS.map(l => [`auger${l}`, load(l)])),
      augerCrank: { part: 'crankGeared', hides: 'crankStd' },
      augerBrake: { part: 'brakeBig', hides: 'brakeStd', muzzle: 'muzzleBrake' },
      augerLong: { part: 'tubeLong', hides: 'tubeStd', moves: { part: 'mouth', z: LONG_SHIFT } },
      augerShort: { part: 'tubeShort', hides: 'tubeStd', moves: { part: 'mouth', z: SHORT_SHIFT } },
      augerTray: { part: 'floorDeep', also: LOW, hides: 'floorStd' },
      augerMotor: { part: 'motor' },
      augerShield: { part: 'shield' },
    },
  };
}
