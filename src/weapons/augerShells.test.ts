/** The AUGER's shells and the parts that change what it does (owner, 2026-12-31: "an in-between sniper and autocannon"), as Combat and Weapons run them. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModId, ShotSpec } from '../core/gameplay';
import { AUGER_BRACE, AUGER_GUARD, AUGER_HE, AUGER_PARTS } from './auger';
import { TUNING, WEAPONS } from './data';
import { moddedDef, modsClash } from './mods';
import { fillShot } from './shot';
import { makeRange, type Dummy, type Range } from './testkit';

const fit = (...mods: ModId[]) => moddedDef('auger', new Set(mods));
const DOWN = new THREE.Vector3(0, 0, -1);
const row = WEAPONS.auger;

let r: Range;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
});
const shotOf = (...mods: ModId[]): ShotSpec =>
  fillShot({ damage: 0, source: '', team: 'player' }, fit(...mods), fit(...mods).damage, r.weapons.modifiers, new THREE.Vector3(0, 1, 0));
const fire = (...mods: ModId[]) => r.combat.fireRay(r.player.eye, DOWN, shotOf(...mods));
const blasted = (d: Dummy): number => d.hits.filter(h => h.type === 'explosive').reduce((n, h) => n + h.amount, 0);
const equip = (...mods: ModId[]) => {
  r.weapons.give('auger');
  for (const m of mods) { r.weapons.grantMod(m); r.weapons.fitMod(m, true); }
  r.weapons.switchTo('auger');
  r.run(1);
};

describe('its place on key 4', () => {
  it('does more than a Sabot dart to a man\'s body and its head shot beats one, and is slower', () => {
    expect(row.damage).toBeGreaterThan(WEAPONS.sabot.damage);
    expect(row.damage * row.headshotMult).toBeGreaterThan(WEAPONS.sabot.damage * WEAPONS.sabot.headshotMult);
    expect(row.interval).toBeGreaterThan(WEAPONS.sabot.interval);
    expect(WEAPONS.sabot.he).toBeUndefined();
  });

  it('has a smaller blast than the autocannon with every load, and none of them is certain death', () => {
    for (const he of Object.values(AUGER_HE)) {
      expect(he.radius).toBeLessThan(TUNING.autocannon.radius);
      expect(he.damage).toBeLessThan(1000);
    }
  });
});

describe('the issue shell', () => {
  it('goes off at the first man it goes into: his mates beside him take the blast, men further off do not', () => {
    const hit = r.enemies.add(0, -12), mate = r.enemies.add(1.8, -12), far = r.enemies.add(6, -12);
    fire();
    expect(hit.hits.some(h => h.type === 'bullet')).toBe(true);
    expect(blasted(mate)).toBeGreaterThan(80);
    expect(blasted(far)).toBe(0);
    expect(r.record.blasts.length).toBe(1);
    expect(Math.abs(r.record.blasts[0]!.z + 12)).toBeLessThan(0.8);
  });

  it('is one blast a shell however many men and walls it goes through', () => {
    for (const z of [-8, -12, -16]) r.enemies.add(0, z);
    fire();
    expect(r.record.blasts.length).toBe(1);
  });

  it('goes off behind a wall it gets through, on the men there, and not on the man in front of it', () => {
    r.wall(-10, 0.6);
    const behind = r.enemies.add(1.4, -11.8), front = r.enemies.add(1.4, -9);
    fire();
    expect(blasted(behind)).toBeGreaterThan(50);
    expect(blasted(front)).toBe(0);
    expect(r.record.blasts[0]!.z).toBeLessThan(-10.6);
  });

  it('goes off on the face of a wall too thick for it', () => {
    r.wall(-10, 3);
    const front = r.enemies.add(1.2, -9);
    fire();
    expect(blasted(front)).toBeGreaterThan(50);
    expect(r.record.blasts[0]!.z).toBeGreaterThan(-10);
  });

  it('never hurts the hand that fires it', () => {
    r.wall(-1.5, 3);
    fire();
    expect(r.player.damage.reduce((n, d) => n + d.amount, 0)).toBe(0);
  });
});

describe('the other loads', () => {
  it('are one at a time', () => {
    const loads: ModId[] = ['augerTungsten', 'augerScab', 'augerHeavy', 'augerNear', 'augerFire', 'augerLate'];
    for (const a of loads) for (const b of loads) if (a !== b) expect(modsClash(a, b)).toBe(true);
  });

  it('Tungsten: no blast at all', () => {
    r.enemies.add(0, -12);
    const mate = r.enemies.add(1.8, -12);
    fire('augerTungsten');
    expect(r.record.blasts.length).toBe(0);
    expect(blasted(mate)).toBe(0);
  });

  it('Heavy charge: stops in the first man, and reaches further and harder', () => {
    r.enemies.add(0, -12);
    const second = r.enemies.add(0, -18), mate = r.enemies.add(3.6, -12);
    fire('augerHeavy');
    expect(second.hits.some(h => h.type === 'bullet')).toBe(false);
    expect(blasted(mate)).toBeGreaterThan(100);
  });

  it('Proximity: goes off beside a man it misses by 1.6 m, not one it misses by 3', () => {
    const near = r.enemies.add(1.6, -20);
    fire('augerNear');
    expect(blasted(near)).toBeGreaterThan(80);
    expect(r.record.blasts[0]!.z).toBeCloseTo(-20, 0);
    r.reset();
    const wide = r.enemies.add(3, -20);
    fire('augerNear');
    expect(blasted(wide)).toBe(0);
  });

  it('Proximity: a wall between the shell and the man keeps the fuze asleep, and it is not live at arm\'s length', () => {
    r.wall(-15, 10, 'concrete', 1.2, 0.3);
    const hidden = r.enemies.add(1.9, -20);
    fire('augerNear');
    expect(blasted(hidden)).toBe(0);
    r.reset();
    r.enemies.add(1.5, -2);
    fire('augerNear');
    expect(r.record.blasts.length).toBe(0);
  });

  it('Thermite: sets alight who is in the blast, and nobody else', () => {
    const hit = r.enemies.add(0, -12), mate = r.enemies.add(1.8, -12), far = r.enemies.add(9, -12);
    fire('augerFire');
    expect(hit.burning).toBe(AUGER_HE.fire.fire.burn);
    expect(mate.burning).toBe(AUGER_HE.fire.fire.burn);
    expect(far.burning).toBe(0);
  });

  it('Overdue: nothing for a second, then goes off where the man has got to', () => {
    const hit = r.enemies.add(0, -12), friend = r.enemies.add(9, -12);
    fire('augerLate');
    expect(r.record.blasts.length).toBe(0);
    r.run(0.5);
    expect(r.record.blasts.length).toBe(0);
    hit.char.bones[2]!.position.set(8, 1.2, -12);
    r.run(0.8);
    expect(r.record.blasts.length).toBe(1);
    expect(blasted(friend)).toBeGreaterThan(150);
    expect(r.combat.shells.stats.waiting).toBe(0);
  });

  it('Overdue: more shells than it can keep track of go off early rather than vanish', () => {
    r.wall(-10, 3);
    for (let i = 0; i < 15; i++) fire('augerLate');
    expect(r.record.blasts.length).toBeGreaterThan(0);
    r.run(3);
    expect(r.combat.shells.stats.blasts).toBe(15);
  });
});

describe('the parts', () => {
  it('Tank brake: puts men in front and to the side on the floor, not the ones behind or far off', () => {
    const down: unknown[] = [];
    (r.enemies as unknown as { knockdown: unknown }).knockdown = (e: unknown) => { down.push(e); return true; };
    equip('augerBrake');
    const front = r.enemies.add(1.5, -3), back = r.enemies.add(0.5, 3), far = r.enemies.add(2, -12);
    r.input.simulate('fire', true); r.run(1 / 60); r.input.simulate('fire', false); r.run(0.05);
    expect(down).toContain(front);
    expect(down).not.toContain(back);
    expect(down).not.toContain(far);
    expect(fit('augerBrake').interval).toBeCloseTo(row.interval * 0.8, 9);
  });

  it('Cut-down barrel: kicks its shooter 2.6 times as hard, and comes up in half the time', () => {
    const kick = (...mods: ModId[]): number => {
      r.reset();
      equip(...mods);
      r.player.grounded = false;
      r.player.velocity.set(0, 0, 0);
      r.input.simulate('fire', true); r.run(1 / 60); r.input.simulate('fire', false);
      return r.player.velocity.length();
    };
    const plain = kick();
    expect(plain).toBeGreaterThan(3);
    expect(kick('augerShort') / plain).toBeCloseTo(AUGER_PARTS.short.shove, 1);
    expect(fit('augerShort').drawTime).toBeCloseTo(row.drawTime / 2, 9);
    expect(fit('augerShort').ads!.time).toBeLessThan(row.ads!.time * 0.6);
  });

  it('Long barrel: harder and deeper, slower; it never gives a shell that stops the wall back', () => {
    const d = fit('augerLong');
    expect(d.damage).toBeCloseTo(row.damage * 1.35, 6);
    expect(d.bossDamage).toBeCloseTo(row.bossDamage! * 1.35, 6);
    expect(d.penetration).toBeCloseTo(2, 6);
    expect(d.interval).toBeGreaterThan(row.interval);
    expect(fit('augerLong', 'augerHeavy').penetration).toBe(0);
    expect(modsClash('augerLong', 'augerShort')).toBe(true);
  });

  it('Motor drive: fires for as long as the trigger is held, faster again on its legs', () => {
    equip('augerMotor');
    let shots = 0;
    r.ctx.events.on('weapon:fired', () => { shots++; });
    r.input.simulate('fire', true);
    r.run(2);
    r.input.simulate('fire', false);
    expect(shots).toBeGreaterThanOrEqual(4);
    expect(shots).toBeLessThanOrEqual(6);
    expect(fit('augerMotor', 'augerBipod').brace!.interval).toBeCloseTo(AUGER_BRACE.interval * AUGER_PARTS.motor.interval, 9);
    expect(AUGER_BRACE.interval).toBe(0.5);
  });

  it('Two-deck tray: twenty shells, a longer reload', () => {
    expect(fit('augerTray').magSize).toBe(20);
    expect(fit('augerTray').reloadTime).toBeCloseTo(row.reloadTime * 1.3, 9);
  });

  it('Gun shield: 60% off shots and blasts from the front, nothing off the back or off fire', () => {
    equip('augerShield');
    const from = (x: number, z: number, type = 'bullet') => r.weapons.guardShare({ from: new THREE.Vector3(x, 1, z), type });
    expect(from(0, -10)).toBe(AUGER_GUARD.share);
    expect(from(3, -10, 'explosive')).toBe(AUGER_GUARD.share);
    expect(from(0, 10)).toBe(1);
    expect(from(10, 0)).toBe(1);
    expect(from(0, -10, 'fire')).toBe(1);
    r.weapons.fitMod('augerShield', false);
    expect(from(0, -10)).toBe(1);
  });

  it('Fuze director: counts who the next blast would take', () => {
    equip('augerDirector');
    r.enemies.add(0, -20); r.enemies.add(1.5, -20); r.enemies.add(8, -20);
    r.input.simulate('aim', true); r.run(1 / 60); r.input.simulate('aim', false);
    r.run(0.6);
    expect(r.weapons.scoped).toBe(true);
    expect(r.weapons.director).toMatchObject({ on: true, men: 2 });
  });
});
