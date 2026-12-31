/**
 * The Sabot: key 4's first gun, a skinny semi-automatic anti-armour rifle that fires tungsten darts out of discarding petals. Rebuilt from
 * nothing on 2026-12-30 (owner's words and the shape's sources are at the top of sabotParts.ts).
 *
 * What moves on a shot: the whole barrel is driven eighteen centimetres back into its cut-open shroud with the steel saddle over it, squeezing the spring round it, hangs,
 * and is thrown home hard enough to run past its stop and rebound (owner, 2026-12-31: "the barrel recoiling dramatically, back and
 * forth"); the bolt slams the length of its window with its handle and shoves the clip's top dart sideways into the gun as it shuts; the
 * stack climbs one. The gun itself barely moves: the barrel takes the kick. After the last dart the bolt stays back.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { bakeAo } from '../kit/ao';
import { bakeModAo, pruned } from './modAo';
import { hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import { pullTrigger } from './common';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { OPTIC_GLOWS, holoSight } from './optics';
import { LASER_GLOW, SNIPER_LAM_RANGE, lamSocket, weaponLam } from './laser';
import { unworn } from './bodkinParts';
import { BARREL_RUN, BIG_BRAKE_LEN, COIL_RUN, BOLT_RUN, BORE, BRAKE_LEN, CAN_LEN, HALF, RAIL_TOP, SCOPE_Y, SHROUD_HALF, TIP } from './sabotParts';
import { bolt, butt, lower, upper } from './sabotBody';
import { STAGES, barrel, bipod, shroud } from './sabotFront';
import { BIG_ROUNDS, CLIP_OUT, LEAN, STD_ROUNDS, clips, feed, loadNames, roundName, stack } from './sabotClip';
import { scopeLong, scopeReader, scopeStd } from './sabotScopes';

const names = (big: boolean): string[] => Array.from({ length: big ? BIG_ROUNDS : STD_ROUNDS }, (_, i) => roundName(big, i));
const CLIP_STD = ['clipStd', 'followStd', ...names(false)];
const CLIP_BIG = ['clipBig', 'followBig', ...names(true)];
/** What is on the gun as issued. */
const STANDARD = ['trigger', 'bolt', 'barrel', 'brakeStd', 'spring', 'clip', ...CLIP_STD, 'gate', 'scopeStd'];

/** The accelerator's ring light, and the reader's amber. */
const COIL_LIGHT = [0x58c8ff, 5] as const;

function buildSabot(kit: Kit): { model: Model; mods: ViewDef['mods'] } {
  const m = kit.mesher();
  m.bevel = 0.0012;
  upper(m);
  lower(m);
  butt(m);
  bolt(m);
  shroud(m);
  barrel(m);
  clips(m);
  feed(m);
  bipod(m);
  scopeStd(m);
  scopeLong(m);
  scopeReader(m);
  let holo!: ReturnType<typeof holoSight>;
  unworn(m, () => { holo = holoSight(m, [0, RAIL_TOP - 0.0010, -0.0100]); });
  unworn(m, () => weaponLam(m, [SHROUD_HALF + 0.0150, BORE, -0.4700], Math.PI / 2));

  bakeAo(pruned(m.tree, name => STANDARD.includes(name)));
  const without = (...gone: string[]): string[] => STANDARD.filter(n => !gone.includes(n));
  bakeModAo(m.tree, [
    { on: STANDARD, shade: [['coils'], ['bipod', 'legL', 'legR'], ['timer'], ['lam'], ...(['Raufoss', 'Pyro', 'Fins'] as const).map(l => loadNames(l).filter(n => n.startsWith('std')))] },
    { on: without('brakeStd'), shade: [['brakeBig'], ['can']] },
    { on: without('trigger'), shade: [['triggerTwo']] },
    { on: without('scopeStd'), shade: [['scopeLong'], ['scopeReader'], ['holo']] },
    { on: without(...CLIP_STD), shade: [CLIP_BIG, ...(['Raufoss', 'Pyro', 'Fins'] as const).map(l => loadNames(l).filter(n => n.startsWith('big')))] },
  ], 0.0034, 0.9);

  const model = new Model(m, kit.mats, {
    ao: false,
    glows: {
      ...OPTIC_GLOWS, laser: LASER_GLOW, reader: [0xffa030, 1.3], readerScreen: [0x2a1806, 1],
      ...Object.fromEntries(STAGES.map((_, i) => [`coil${i}`, COIL_LIGHT])),
    },
  });
  lamSocket(model);

  model.socket('muzzle', [0, BORE, TIP + 0.0060 - BRAKE_LEN]);
  model.socket('muzzleBrake', [0, BORE, TIP + 0.0060 - BIG_BRAKE_LEN]);
  model.socket('muzzleCan', [0, BORE, TIP - CAN_LEN]);
  model.socket('eject', [HALF, 0.0550, -0.0700]);
  model.hand('gripR', [0.018, -0.056, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.support('gripL', [-0.002, 0.0245, -0.3800]);
  // Every one of the left hand's holds comes from behind and outside, fingers forward, so the arm never lies across the gun.
  model.grasp('gateHold', [-0.0520, -0.0250, 0.0560], [0.86, 0.50, 0.05], [0.34, 0.24, -0.91], 'gate');
  const out = [Math.cos(LEAN), Math.sin(LEAN)] as const;
  model.grasp('clipHold', [CLIP_OUT[0] * 0.0980 - out[0] * 0.0190, CLIP_OUT[1] * 0.0980 - out[1] * 0.0190, 0.0300], [0.95, 0.24, 0.10], [0.20, -0.16, -0.96], 'clip');
  model.grasp('boltHold', [-0.0480, -0.0060, 0.0430], [0.95, 0.26, -0.15], [0.20, 0.12, -0.97], 'bolt');

  const mods: ViewDef['mods'] = {
    sabotBrake: { part: 'brakeBig', hides: 'brakeStd', muzzle: 'muzzleBrake' },
    sabotCan: { part: 'can', hides: 'brakeStd', muzzle: 'muzzleCan' },
    sabotCoil: { part: 'coils' },
    sabotBipod: { part: 'bipod' },
    sabotBinary: { part: 'triggerTwo', hides: 'trigger', also: 'timer' },
    sabotMag: { part: 'clipBig', hides: 'clipStd' },
    sabotHolo: { ...holo, hides: 'scopeStd' },
    sabotLong: { part: 'scopeLong', hides: 'scopeStd' },
    sabotReader: { part: 'scopeReader', hides: 'scopeStd' },
    sabotLam: { part: 'lam', laser: 'lam', laserRange: SNIPER_LAM_RANGE },
    raufoss: { part: loadNames('Raufoss')[0]!, also: loadNames('Raufoss').slice(1) },
    sabotPyro: { part: loadNames('Pyro')[0]!, also: loadNames('Pyro').slice(1) },
    sabotFins: { part: loadNames('Fins')[0]!, also: loadNames('Fins').slice(1) },
  };
  return { model, mods };
}

/** When each contact of the two reloads lands, as shares of the whole: the clip here, the sounds in weapons/data.ts `SABOT_RELOAD`. */
export const SABOT_EMPTY = { open: 0.10, out: 0.17, away: 0.31, back: 0.33, home: 0.56, shut: 0.68, pull: 0.79, slam: 0.86 } as const;
export const SABOT_PARTIAL = { open: 0.12, out: 0.21, away: 0.40, back: 0.45, home: 0.72, shut: 0.86 } as const;

/** The barrel's times after a shot, seconds: hard back, a hang, home on the spring, past its stop and back to it. */
const BARREL = { back: 0.026, hang: 0.052, home: 0.170, settled: 0.330 } as const;
/** Metres the barrel is back `t` seconds after a shot; a little under nothing as it runs past its stop. */
export function barrelBack(t: number): number {
  const b = BARREL;
  if (t < b.back) return outCubic(Math.max(0, t) / b.back) * BARREL_RUN;
  if (t < b.hang) return BARREL_RUN;
  if (t < b.home) return (1 - inQuad((t - b.hang) / (b.home - b.hang))) * BARREL_RUN;
  if (t >= b.settled) return 0;
  const k = (t - b.home) / (b.settled - b.home);
  return -Math.sin(k * Math.PI * 2) * (1 - k) * 0.075 * BARREL_RUN;
}
/** The bolt's: a little behind the barrel, all the way back, then slammed home. */
export const boltBack = (t: number): number => (t < 0.012 ? 0 : t < 0.055 ? outCubic((t - 0.012) / 0.043) : t < 0.080 ? 1 : t < 0.132 ? 1 - inQuad((t - 0.080) / 0.052) : 0) * BOLT_RUN;

function sabotAnim(a: Anim): void {
  const P = a.parts;
  pullTrigger(a, 0.08);
  P.triggerTwo!.rotation.x = P.trigger!.rotation.x;
  const t = a.sinceFire;
  const p = a.reload;
  const back = barrelBack(t) * (a.mods?.has('sabotCoil') ? COIL_RUN / BARREL_RUN : 1);
  P.barrel!.position.z += back;
  P.spring!.scale.z = 1 - back / 0.31;
  const empty = p >= 0 ? a.reloadFromEmpty || a.mag <= 0 : a.mag <= 0;
  // After the last dart it stays open until the reload lets it go.
  const caught = empty && (p < 0 ? t > 0.055 : p < SABOT_EMPTY.slam);
  let run = caught ? BOLT_RUN : boltBack(t);

  // The accelerator's stages light in turn as the dart goes by, and cool.
  for (let i = 0; i < STAGES.length; i++) {
    const since = t - i * 0.016;
    a.glow(`coil${i}`, 0.35 + (since >= 0 ? Math.exp(-since * 9) * 3.4 : 0));
  }
  a.glow('reader', 1);
  a.glow('readerScreen', 1);

  // The legs: folded forward along the barrel, or swung down as the brace comes on.
  const brace = inOut(a.charge);
  P.bipod!.rotation.x += (1 - brace) * (Math.PI / 2 - 0.03);
  const spread = inOut(seg(a.charge, 0.25, 1)) * 0.42;
  P.legL!.rotation.z -= spread;
  P.legR!.rotation.z += spread;

  const s = empty ? SABOT_EMPTY : SABOT_PARTIAL;
  const swapped = p >= (s.away + s.back) / 2;
  // The shutting bolt takes the top dart in, then the rest climb.
  const taken = p < 0 ? inOut(seg(t, 0.080, 0.132)) : 1;
  const climb = p < 0 ? 1 - outCubic(seg(t, 0.132, 0.240)) : 0;
  const left = (size: number): number => (swapped ? size : Math.min(size, Math.max(0, a.mag)));
  const lag = (size: number): number => (left(size) < size && t < 1 ? climb : 0);
  stack(P, false, left(STD_ROUNDS), lag(STD_ROUNDS), taken);
  stack(P, true, left(BIG_ROUNDS), lag(BIG_ROUNDS), taken);

  if (a.draw < 1) {
    const k = 1 - outCubic(a.draw);
    a.gunP.y -= k * 0.06;
    a.gunR.x -= k * 0.24;
  }
  if (p >= 0) {
    const h = a.left;
    h.fingerRate = 36;
    // The gate thrown up, the clip drawn out along its lean and away, a full one up and home, the gate slapped down.
    const gateShut = p >= s.shut ? thud(seg(p, s.shut, s.shut + 0.10)) : 0;
    P.gate!.rotation.z -= outCubic(seg(p, s.open - 0.03, s.open + 0.05)) * (1 - inQuad(seg(p, s.shut - 0.06, s.shut))) * 1.25 + gateShut * 0.05;
    const drawn = inQuad(seg(p, s.out, s.out + 0.09)) * (1 - outCubic(seg(p, s.home - 0.07, s.home)));
    const away = inOut(seg(p, s.out + 0.06, s.away)) * (1 - outCubic(seg(p, s.back, s.home - 0.05)));
    const clip = P.clip!;
    clip.position.x += CLIP_OUT[0] * drawn * 0.075 - away * 0.07;
    clip.position.y += CLIP_OUT[1] * drawn * 0.075 - away * 0.27;
    clip.position.z += away * 0.05;
    clip.visible = p < s.away || p > s.back;
    const seat = p >= s.home ? thud(seg(p, s.home, s.home + 0.11)) : 0;

    let slam = 0;
    if (empty) {
      // It was held open: a short tug off the catch, and it flies.
      const tug = inOut(seg(p, SABOT_EMPTY.pull - 0.05, SABOT_EMPTY.pull)) * (1 - seg(p, SABOT_EMPTY.slam - 0.03, SABOT_EMPTY.slam));
      run = p < SABOT_EMPTY.slam - 0.03 ? BOLT_RUN + tug * 0.006 : BOLT_RUN * (1 - inQuad(seg(p, SABOT_EMPTY.slam - 0.03, SABOT_EMPTY.slam)));
      slam = p >= SABOT_EMPTY.slam ? thud(seg(p, SABOT_EMPTY.slam, 1)) : 0;
      a.gunP.z += tug * 0.016;
    }

    // Brought up and across, level, so the open flank faces the player. No roll beyond what shows it.
    const present = hold(p, 0, 0.12, empty ? 0.90 : 0.82, 1);
    a.gunR.x += present * 0.11 + seat * 0.030 + gateShut * 0.018 - slam * 0.026;
    a.gunR.y -= present * 0.05;
    a.gunR.z -= present * 0.10;
    a.gunP.x -= present * 0.070;
    a.gunP.y += present * 0.078 + seat * 0.008 - gateShut * 0.006;
    a.gunP.z += present * 0.050 - slam * 0.014;

    h.to('gateHold', inOut(seg(p, 0, s.open - 0.02)));
    h.to('clipHold', inOut(seg(p, s.open + 0.02, s.out)));
    h.to('pouchL', inOut(seg(p, s.away - 0.03, (s.away + s.back) / 2)));
    h.to('clipHold', inOut(seg(p, (s.away + s.back) / 2, s.back + 0.02)));
    h.to('gateHold', inOut(seg(p, s.home + 0.02, s.shut - 0.05)));
    if (empty) h.to('boltHold', inOut(seg(p, s.shut + 0.01, SABOT_EMPTY.pull - 0.04)));
    h.to('gripL', inOut(seg(p, empty ? 0.88 : 0.88, 1)));
    h.shape(HANDS.pinch, hold(p, 0.01, 0.06, s.open + 0.02, s.out) + hold(p, s.home + 0.05, s.shut - 0.05, s.shut, s.shut + 0.03));
    h.shape(HANDS.cup, hold(p, s.out - 0.02, s.out + 0.01, s.home, s.home + 0.05));
    if (empty) h.shape(HANDS.pinch, hold(p, s.shut + 0.02, SABOT_EMPTY.pull - 0.04, SABOT_EMPTY.slam - 0.02, SABOT_EMPTY.slam + 0.03));
  }
  P.bolt!.position.z += run;
}

/** Key 4's first member. */
export function sabotDef(kit: Kit): ViewDef {
  const { model, mods } = buildSabot(kit);
  return {
    id: 'sabot',
    model,
    pos: [0.18, -0.215, -0.45],
    rot: [0.014, 0.055, 0],
    scopeEye: [0, SCOPE_Y, 0.1200],
    // The barrel does the moving: the gun gives a short tap into the shoulder and the sight is back on the man at once.
    recoil: { back: 0.095, lift: 0.006, pitch: 0.030, yaw: 0.004, roll: 0.004, omega: 40, zeta: 0.62 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.support },
    heatPerShot: 0.06,
    animate: sabotAnim,
    mods,
  };
}
