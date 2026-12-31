/** The Sabot's mods (weapons/sabot.ts, sabotFire.ts, mods.ts), 2026-12-31: what each changes, and what each does down range. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModId } from '../core/gameplay';
import { MOD_WARES, lockWave } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { ignites } from '../enemies/damage';
import { sabotGlass } from '../ui/hud/sabotScope';
import { AMMO, WEAPONS } from './data';
import { MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { SABOT_COIL, SABOT_FINS, SABOT_READER, SABOT_RELEASE, SABOT_ZOOMS, finScore } from './sabot';
import { Analyser, SeekPreview, WallReader, dartsFor } from './sabotFire';
import { HOP, SeekerFlight, makeRoute, routePoint, type SeekerHost } from './seeker';
import { makeRange, type Range } from './testkit';

const row = WEAPONS.sabot;
const fit = (...m: ModId[]) => moddedDef('sabot', new Set(m));

let r: Range;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
});

function draw(...mods: ModId[]): void {
  r.weapons.give('sabot');
  for (const m of mods) {
    r.weapons.grantMod(m);
    expect(r.weapons.fitMod(m, true)).toBe(true);
  }
  r.weapons.switchTo('sabot');
  r.run(0.6);
  expect(r.weapons.current).toBe('sabot');
}
function pull(hold = 1 / 60, after = 0.05): void {
  r.input.simulate('fire', true);
  r.run(hold);
  r.input.simulate('fire', false);
  r.run(after);
}

describe('the rows', () => {
  it('one sight, one load, one muzzle, one clip; the rest stack', () => {
    expect(modsClash('sabotHolo', 'sabotLong')).toBe(true);
    expect(modsClash('sabotLong', 'sabotReader')).toBe(true);
    expect(modsClash('raufoss', 'sabotPyro')).toBe(true);
    expect(modsClash('sabotPyro', 'sabotFins')).toBe(true);
    expect(modsClash('sabotBrake', 'sabotCan')).toBe(true);
    const build: ModId[] = ['sabotReader', 'sabotFins', 'sabotBrake', 'sabotCoil', 'sabotMag', 'sabotBinary', 'sabotBipod', 'sabotLam'];
    for (const a of build) for (const b of build) expect(modsClash(a, b), `${a} ${b}`).toBe(false);
  });

  it('never gives the dart a cone', () => {
    for (const m of MOD_ORDER) if (MODS[m].weapon === 'sabot') expect(fit(m).spread, m).toBe(0);
  });

  it('the coils hit harder, go deeper and fire slower, whatever else is on', () => {
    const d = fit('sabotCoil');
    expect(d.damage).toBe(SABOT_COIL.damage);
    expect(d.penetration).toBe(SABOT_COIL.penetration);
    expect(d.interval).toBeCloseTo(row.interval * SABOT_COIL.interval, 6);
    expect(d.tracer).toBe('dartFast');
    expect(d.sounds.map(s => s.id)).toEqual(['sabot_shot', 'sabot_coil']);
    expect(fit('sabotCoil', 'sabotBrake').interval).toBeLessThan(d.interval);
    expect(fit('sabotCoil', 'sabotCan').sounds.map(s => s.id)).toEqual(['sabot_quiet', 'sabot_coil']);
    expect(fit('sabotCoil', 'sabotPyro').tracer).toBe('dartPyro');
    expect(fit('sabotCoil', 'sabotPyro').bossDamage).toBe(1350);
  });

  it('the bipod goes by the fitted gun\'s own rate', () => {
    for (const set of [[], ['sabotBrake'], ['sabotCoil'], ['sabotCoil', 'sabotBrake']] as ModId[][]) {
      const d = fit('sabotBipod', ...set);
      expect(d.brace!.interval).toBeLessThan(d.interval);
      expect(d.brace!.interval).toBeCloseTo(d.interval * 0.6, 6);
    }
  });

  it('is all on sale in Endless Humans before the Commander\'s round, and none before the gun', () => {
    for (const m of MOD_ORDER) if (MODS[m].weapon === 'sabot') {
      expect(lockWave('outpost', MOD_WARES[m].wave), m).toBeLessThan(FINAL_WAVE);
      expect(MOD_WARES[m].price, m).toBeGreaterThan(0);
    }
  });
});

describe('the needle', () => {
  it('kills any Elite but the Brute twice over with one dart to the head, and shoves nobody', () => {
    expect(row.damage * row.headshotMult).toBeGreaterThanOrEqual(1400);
    expect(row.force).toBeLessThan(100);
    expect(fit('sabotCoil').force).toBe(row.force);
  });
});

describe('seeker fins', () => {
  it('bend a little, for a head close by, near the line of the shot', () => {
    const s = (gap: number, bend: number, off: number, out: number) => finScore(SABOT_FINS, gap, bend, off, out);
    expect(s(1, 1, 0.3, 20)).toBeGreaterThan(s(2, 1, 0.3, 20));
    expect(s(1, 1, 0.3, 20)).toBeGreaterThan(s(1, 0.7, 0.3, 20));
    // Ten feet apart is too far (owner, 2026-12-31).
    expect(s(3.05, 1, 0.3, 20)).toBe(-1);
    expect(s(1, 0.1, 0.3, 20)).toBe(-1);
    expect(s(1, 1, 1.4, 10)).toBe(-1);
    expect(s(1, 1, 1.4, 40)).toBeGreaterThan(0);
  });

  it('take the heads of men standing together one after another, each struck once and a third weaker', () => {
    const first = r.enemies.add(0, -20);
    const near = [r.enemies.add(0.6, -21.4), r.enemies.add(-0.1, -23), r.enemies.add(0.5, -24.6)];
    const apart = r.enemies.add(3.05, -20);
    draw('sabotFins');
    pull(1 / 60, HOP * 0.4);
    expect(first.hits.length).toBe(1);
    r.run(HOP * 6);
    near.forEach((e, i) => {
      expect(e.hits.length, `${i}`).toBe(1);
      expect(e.hits[0]!.region).toBe('head');
      expect(e.hits[0]!.source).toBe('sabot');
    });
    expect(near[1]!.hits[0]!.amount / near[0]!.hits[0]!.amount).toBeCloseTo(SABOT_FINS.keep, 3);
    expect(apart.hits.length).toBe(0);
  });

  it('never more than three more, and not through a wall', () => {
    r.enemies.add(0, -20);
    const line = [0.6, -0.1, 0.6, -0.1, 0.6].map((x, i) => r.enemies.add(x, -21.5 - i * 1.5));
    draw('sabotFins');
    pull(1 / 60, HOP * 8);
    // The plain dart goes on straight past the last head, so count heads off the line.
    expect(line.filter(e => e.hits.some(h => h.region === 'head')).length).toBeGreaterThanOrEqual(SABOT_FINS.turns);
    r.reset();
    r.enemies.add(0, -20);
    const hidden = r.enemies.add(0.9, -21.8);
    r.wall(-21, 0.3);
    draw('sabotFins');
    pull(1 / 60, HOP * 4);
    expect(hidden.hits.filter(h => h.region === 'head').length).toBe(0);
  });

  it('show their path before the shot, and it is the path the dart takes', () => {
    const men = [r.enemies.add(0, -20), r.enemies.add(0.6, -21.4), r.enemies.add(-0.1, -23)];
    draw('sabotFins');
    const head = (r.weapons as unknown as { combat: SeekerHost }).combat;
    const look = new SeekPreview(r.ctx, (e, out) => head.headOf(e, out));
    look.update(true, fit('sabotFins'), 1);
    expect(look.route.count).toBe(3);
    const planned = look.route.men.slice(0, 3);
    expect(planned.map(e => e!.uid)).toEqual(men.map(e => e.uid));
    look.update(true, row, 1);
    expect(look.route.count).toBe(0);
  });

  it('thread as many heads as can be had, not the easiest one first', () => {
    // Straight on from the second man to the fourth is easier, and would leave the third standing.
    const men = [r.enemies.add(0, -22), r.enemies.add(0.7, -23.1), r.enemies.add(-0.2, -24.2), r.enemies.add(0.6, -25.4)];
    draw('sabotFins');
    const look = new SeekPreview(r.ctx, (e, out) => (r.weapons as unknown as { combat: SeekerHost }).combat.headOf(e, out));
    look.update(true, fit('sabotFins'), 1);
    expect(look.route.men.slice(0, look.route.count).map(e => e!.uid)).toEqual(men.map(e => e.uid));
  });

  it('fly one smooth bend through every head', () => {
    const p = makeRoute();
    p.count = 3;
    p.dir.set(0, 0, -1);
    p.at[0]!.set(0, 1, -10);
    p.at[1]!.set(0.8, 1, -11.5);
    p.at[2]!.set(0.2, 1, -13);
    const at = new THREE.Vector3(), way = new THREE.Vector3(), after = new THREE.Vector3();
    expect(routePoint(p, 0, 0, at, way).distanceTo(p.at[0]!)).toBeLessThan(1e-6);
    expect(way.dot(p.dir)).toBeCloseTo(1, 5);
    expect(routePoint(p, 0, 1, at, way).distanceTo(p.at[1]!)).toBeLessThan(1e-6);
    routePoint(p, 1, 0, at, after);
    expect(way.dot(after)).toBeCloseTo(1, 5);
  });

  it('when the camera rides, wait for it: a head goes when the dart is there and not before', () => {
    const struck: number[] = [];
    let ended = 0;
    const host: SeekerHost = { headOf: (_e, out) => out, seekerHit: (_r, i) => { struck.push(i); }, seekerEnd: () => { ended++; }, seekerTrace: () => {} };
    const flight = new SeekerFlight(host);
    const p = makeRoute();
    p.count = 3;
    p.dir.set(0, 0, -1);
    for (let i = 0; i < 3; i++) p.at[i]!.set(0, 1, -10 - i);
    flight.launch(p, 0.7, -1, true);
    flight.update(10);
    flight.fly(0.9);
    expect(struck).toEqual([]);
    flight.fly(1);
    expect(struck).toEqual([0]);
    flight.fly(0.5);
    flight.fly(1);
    expect(struck).toEqual([0, 1]);
    // Dismissed: the rest at once, none twice.
    flight.finish();
    expect(struck).toEqual([0, 1, 2]);
    expect(ended).toBe(1);
  });

  it('without them the dart keeps its line', () => {
    r.enemies.add(0, -10);
    const aside = r.enemies.add(0.9, -11.5);
    draw();
    pull(1 / 60, 0.3);
    expect(aside.hits.length).toBe(0);
  });
});

describe('the accelerator', () => {
  it('goes through more and touches nobody beside it', () => {
    const near = r.enemies.add(1.2, -10);
    const line = [-8, -10, -12, -14].map(z => r.enemies.add(0, z));
    draw('sabotCoil');
    pull();
    for (const e of line) expect(e.hits[0]!.amount).toBeGreaterThan(SABOT_COIL.damage * 0.99);
    expect(near.hits.length).toBe(0);
    expect(SABOT_COIL.penetration).toBeGreaterThan(row.penetration);
  });
});

describe('the two-way trigger', () => {
  const shots = (): { at: number[]; off: () => void } => {
    const at: number[] = [];
    return { at, off: r.ctx.events.on('weapon:fired', () => { at.push(r.ctx.time.elapsed); }) };
  };

  it('fires on the pull and again on letting go, no sooner than its gap', () => {
    draw('sabotBinary');
    const s = shots();
    pull(1 / 60, 0.3);
    expect(s.at.length).toBe(2);
    expect(s.at[1]! - s.at[0]!).toBeGreaterThanOrEqual(SABOT_RELEASE - 1e-3);
    expect(s.at[1]! - s.at[0]!).toBeLessThan(SABOT_RELEASE + 0.04);
    r.run(0.6);
    expect(s.at.length).toBe(2);
    s.off();
  });

  it('holds the second dart as long as the trigger is held, and owes none after a reload', () => {
    draw('sabotBinary');
    const s = shots();
    r.input.simulate('fire', true);
    r.run(1.2);
    expect(s.at.length).toBe(1);
    r.input.simulate('fire', false);
    r.run(0.1);
    expect(s.at.length).toBe(2);
    r.run(0.6);
    r.input.simulate('fire', true);
    r.run(0.3);
    expect(s.at.length).toBe(3);
    r.tap('reload');
    r.run(0.2);
    r.input.simulate('fire', false);
    r.run(2.4);
    expect(s.at.length).toBe(3);
    s.off();
  });
});

describe('pyrophoric darts', () => {
  it('light every man they go through', () => {
    for (const roll of [0, 0.5, 0.999]) expect(ignites('pyro', roll)).toBe(true);
    expect(ignites(undefined, 0)).toBe(false);
    expect(AMMO.pyro.burn).toBeGreaterThan(AMMO.api.burn);
    const a = r.enemies.add(0, -10), b = r.enemies.add(0, -14);
    draw('sabotPyro');
    pull();
    for (const e of [a, b]) expect(e.hits[0]!.load).toBe('pyro');
    expect(fit('sabotPyro').bossDamage).toBe(900);
  });
});

describe('the wall reader', () => {
  it('lights the men a dart gets to through the wall, and marks off the ones it does not', () => {
    const lit: { color: string; n: number }[] = [];
    const highlight = (m: readonly unknown[], color: string): void => { lit.push({ color, n: m.length }); };
    const ctx = Object.create(r.ctx, { render: { value: { highlight } } }) as typeof r.ctx;
    r.enemies.add(0, -20);
    const reader = new WallReader(ctx);
    const d = fit('sabotReader');
    reader.update(true, d, 1);
    // In plain sight he is lit all the same (owner, 2026-12-31: dark, "it's annoying").
    expect(reader.view.state).toBe('open');
    expect(reader.view.lit).toBe(1);
    expect(lit).toHaveLength(1);
    lit.length = 0;
    r.wall(-10, 1);
    reader.update(true, d, 1);
    expect(reader.view.state).toBe('through');
    expect(reader.view.cover).toBeCloseTo(1, 1);
    expect(reader.view.lit).toBe(1);
    expect(lit).toHaveLength(1);
    // Four metres of concrete is more than one wall a dart passes.
    r.wall(-13, 4);
    reader.update(true, d, 1);
    expect(reader.view.state).toBe('stops');
    expect(reader.view.lit).toBe(0);
    expect(lit[lit.length - 1]!.color).not.toBe(lit[0]!.color);
    reader.update(false, d, 1);
    expect(reader.view.state).toBe('none');
    expect(SABOT_READER.range).toBeGreaterThan(100);
  });
});

describe('the glass', () => {
  it('goes by the fitted sight, and prices a man in darts', () => {
    const of = (...m: string[]) => sabotGlass(new Set(m) as never);
    expect([of(), of('sabotLong'), of('sabotReader')]).toEqual(['std', 'long', 'reader']);
    expect(dartsFor(70, row, false, false)).toBe(1);
    expect(dartsFor(1300, row, false, false)).toBe(3);
    expect(dartsFor(1300, row, true, false)).toBe(1);
    expect(dartsFor(1700, fit('sabotPyro'), false, true)).toBe(2);
    expect(fit('sabotHolo').scope).toBe(false);
    expect(fit('sabotHolo').ads).toBeDefined();
  });
});

describe('the analyser', () => {
  it('reads the first man, and every man behind him the same dart takes', () => {
    const men = [-20, -24, -28].map(z => r.enemies.add(0, z));
    const a = new Analyser(r.ctx);
    a.update(true, fit('sabotLong'), 1, 1);
    expect(a.view.man?.uid).toBe(men[0]!.uid);
    expect(a.view.range).toBeGreaterThan(18);
    expect(a.view.line).toBe(3);
    expect(a.view.body).toBe(dartsFor(men[0]!.health, row, false, false));
    a.update(false, fit('sabotLong'), 1, 1);
    expect(a.view.man).toBeNull();
    expect(a.view.line).toBe(0);
  });

  it('has three powers, the first the one it comes up at, every one past the plain glass', () => {
    const d = fit('sabotLong');
    expect(d.zooms).toEqual(SABOT_ZOOMS);
    expect(SABOT_ZOOMS[2]).toBeGreaterThanOrEqual(40);
    expect(d.scopeFov).toBeLessThan(row.scopeFov!);
  });
});
