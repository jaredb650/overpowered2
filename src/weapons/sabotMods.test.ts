/** The Sabot's mods (weapons/sabot.ts, sabotFire.ts, mods.ts), 2026-12-31: what each changes, and what each does down range. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../core/gameplay';
import { MOD_WARES, lockWave } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { ignites } from '../enemies/damage';
import { dartsFor, sabotGlass } from '../ui/hud/sabotScope';
import { AMMO, WEAPONS } from './data';
import { MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { SABOT_COIL, SABOT_FINS, SABOT_READER, SABOT_RELEASE, SABOT_WAKE, besidePath, finScore } from './sabot';
import { WallReader, dartWake } from './sabotFire';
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
    expect(fit('sabotCoil', 'sabotPyro').bossDamage).toBe(1200);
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

describe('steering fins', () => {
  it('turns for the best man ahead and never comes back', () => {
    expect(finScore(SABOT_FINS, 10, 1)).toBeGreaterThan(finScore(SABOT_FINS, 10, 0.2));
    expect(finScore(SABOT_FINS, 5, 0.9)).toBeGreaterThan(finScore(SABOT_FINS, 25, 0.9));
    expect(finScore(SABOT_FINS, 5, -0.6)).toBe(-1);
    expect(finScore(SABOT_FINS, SABOT_FINS.range + 1, 1)).toBe(-1);
  });

  it('one dart goes through the first man and into the heads of men well off its line, each struck once', () => {
    const first = r.enemies.add(0, -10);
    const aside = [r.enemies.add(3, -15), r.enemies.add(-3, -20), r.enemies.add(1, -29)];
    const behind = r.enemies.add(0, 6);
    draw('sabotFins');
    pull();
    expect(first.hits.length).toBe(1);
    for (const e of aside) {
      expect(e.hits.length).toBe(1);
      expect(e.hits[0]!.source).toBe('sabot');
      expect(e.hits[0]!.region).toBe('head');
    }
    expect(behind.hits.length).toBe(0);
    expect(r.record.tracers.filter(t => t.kind === 'dart').length).toBe(4);
  });

  it('turns four times at the most, and not through a wall', () => {
    r.enemies.add(0, -8);
    const line = [2, -2, 2, -2, 2, -2].map((x, i) => r.enemies.add(x, -12 - i * 3));
    draw('sabotFins');
    pull();
    expect(line.filter(e => e.hits.length > 0).length).toBe(SABOT_FINS.turns);
    r.reset();
    r.enemies.add(0, -8);
    const hidden = r.enemies.add(3, -14);
    r.wall(-11, 0.5);
    draw('sabotFins');
    pull();
    expect(hidden.hits.length).toBe(0);
  });

  it('without them the dart keeps its line', () => {
    r.enemies.add(0, -10);
    const aside = r.enemies.add(3, -15);
    draw();
    pull();
    expect(aside.hits.length).toBe(0);
  });
});

describe('the accelerator\'s wake', () => {
  it('knows what is beside a path', () => {
    const o = { t: 0, d: 0 };
    expect(besidePath(0, 0, 0, 0, 0, -10, 1.5, 0, -5, o)).toEqual({ t: 0.5, d: 1.5 });
    expect(besidePath(0, 0, 0, 0, 0, -10, 0, 0, 5, o).t).toBeLessThan(0);
  });

  it('puts down the men beside it, not the one it struck, nor one out of its reach, nor a boss', () => {
    const down: number[] = [];
    r.ctx.enemies.knockdown = e => { down.push(e.uid); return true; };
    const near = r.enemies.add(1.2, -10);
    const far = r.enemies.add(SABOT_WAKE.radius + 0.8, -10);
    const boss = r.enemies.add(-1.2, -14);
    (boss as { isBoss: boolean }).isBoss = true;
    const struck = r.enemies.add(0, -12);
    draw('sabotCoil');
    pull();
    expect(struck.hits.length).toBe(1);
    expect(struck.hits[0]!.amount).toBeCloseTo(SABOT_COIL.damage, 5);
    expect(down).toContain(near.uid);
    expect(down).not.toContain(far.uid);
    expect(down).not.toContain(boss.uid);
    expect(down).not.toContain(struck.uid);
    expect(near.hits.length).toBe(0);
  });

  it('is nothing on the plain gun, and dazes a man who cannot be put down', () => {
    const knock = vi.fn(() => false);
    r.ctx.enemies.knockdown = knock;
    const daze = vi.spyOn(r.ctx.enemies, 'afflict').mockImplementation(() => {});
    const near = r.enemies.add(1.2, -10);
    draw();
    pull();
    expect(knock).not.toHaveBeenCalled();
    expect(dartWake(r.ctx, r.player.eye, new THREE.Vector3(0, r.player.eye.y, -30), SABOT_WAKE, [])).toBe(1);
    expect(daze).toHaveBeenCalledWith(near, 'daze', SABOT_WAKE.daze);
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
    expect(reader.view.state).toBe('open');
    expect(lit.length).toBe(0);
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
    expect(dartsFor(1300, row, true, false)).toBe(2);
    expect(dartsFor(1700, fit('sabotPyro'), false, true)).toBe(2);
    expect(fit('sabotHolo').scope).toBe(false);
    expect(fit('sabotHolo').ads).toBeDefined();
  });
});
