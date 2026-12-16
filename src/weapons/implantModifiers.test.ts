/** Streak implant modifiers on the real Weapons and Combat: next-shot, melee and blast multipliers, and the 6x cap. */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { WeaponId } from '../core/gameplay';
import { CAPS, extraDamage } from '../progression/implants';
import { WEAPONS } from './data';
import { makeRange, type Range } from './testkit';

let r: Range;
beforeAll(async () => {
  r = await makeRange();
});

function hold(id: WeaponId): void {
  r.reset();
  r.player.position.set(0, 0, 0);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.player.velocity.set(0, 0, 0);
  r.weapons.give(id);
  r.weapons.switchTo(id);
  if (id === 'sword') r.weapons.katanaSheath.state = 'drawn';
  r.run(0.5);
}

function click(): void {
  r.input.simulate('fire', true);
  r.run(1 / 60);
  r.input.simulate('fire', false);
}

describe('extraDamage', () => {
  it('multiplies, and stops at the 6x cap without cutting what the modifier already is', () => {
    expect(extraDamage(1, 1.6)).toBeCloseTo(1.6);
    expect(extraDamage(2, 3)).toBe(6);
    expect(extraDamage(5, 3)).toBe(CAPS.damage);
    expect(extraDamage(6, 3)).toBe(6);
    expect(extraDamage(1, 1)).toBe(1);
  });
});

describe('next-shot multiplier (Deadeye, Phase)', () => {
  beforeEach(() => hold('smg'));

  it('Deadeye penetrates armour on exactly one round', () => {
    const d = r.enemies.add(0, -8);
    d.armor = 100;
    r.weapons.modifiers.deadeyePierce = true;
    click();
    r.run(0.3);
    click();
    expect(d.hits.map(hit => Boolean(hit.pierces))).toEqual([true, false]);
  });

  it('multiplies exactly the next shot, then is gone', () => {
    const d = r.enemies.add(0, -8);
    const base = WEAPONS.smg.damage;
    r.weapons.modifiers.nextShotMult = 3;
    click();
    r.run(0.3);
    click();
    expect(d.hits.length).toBeGreaterThanOrEqual(2);
    expect(d.hits[0]!.amount).toBeCloseTo(base * 3, 3);
    expect(d.hits[1]!.amount).toBeCloseTo(base, 3);
    expect(r.weapons.modifiers.nextShotMult).toBeUndefined();
  });

  it('never takes the product past 6x the base', () => {
    const d = r.enemies.add(0, -8);
    r.weapons.modifiers.damage = 5;
    r.weapons.modifiers.nextShotMult = 3;
    click();
    expect(d.hits[0]!.amount).toBeCloseTo(WEAPONS.smg.damage * CAPS.damage, 3);
  });
});

describe('melee modifiers (Frenzy, Abattoir)', () => {
  it('Abattoir scales limb damage and leaves Butcher at full strength', () => {
    function swing(scale: number, butcher = false) {
      hold('sword');
      r.weapons.modifiers.severScale = scale;
      r.weapons.modifiers.alwaysSever = butcher;
      const d = r.enemies.add(0, -2.1);
      click();
      r.run(0.1);
      return d.hits[0]!.severMult!;
    }
    const base = swing(1);
    expect(base).toBeGreaterThan(0);
    expect(swing(1.3)).toBeCloseTo(1.3 * base);
    expect(swing(1.3, true)).toBe(1000);
  });

  it('meleeDamage scales a katana blow and holds the cap', () => {
    hold('sword');
    const a = r.enemies.add(0, -2.1);
    click();
    r.run(0.1); // the katana's blow lands when the blade arrives, not on the click
    const plain = a.hits[0]!.amount;
    hold('sword');
    r.weapons.modifiers.meleeDamage = 1.4;
    const b = r.enemies.add(0, -2.1);
    click();
    r.run(0.1); // the katana's blow lands when the blade arrives, not on the click
    expect(b.hits[0]!.amount).toBeCloseTo(plain * 1.4, 3);
    hold('sword');
    r.weapons.modifiers.damage = 5;
    r.weapons.modifiers.meleeDamage = 1.4;
    const c = r.enemies.add(0, -2.1);
    click();
    r.run(0.1); // the katana's blow lands when the blade arrives, not on the click
    expect(c.hits[0]!.amount).toBeCloseTo(plain * 6, 3);
  });

  it('meleeSpeed shortens the swing', () => {
    // Two explicit taps: the second buffers behind the first, so how soon the second blow lands reflects swing speed.
    const gap = (speed: number): number => {
      hold('sword');
      r.weapons.modifiers.meleeSpeed = speed;
      const d = r.enemies.add(0, -2.1);
      click();
      r.run(1 / 60);
      click();
      let t = 0;
      while (d.hits.length < 2 && t < 3) {
        r.run(1 / 60);
        t += 1 / 60;
      }
      return t;
    };
    const slow = gap(1);
    const fast = gap(1.5);
    expect(fast).toBeLessThan(slow);
  });
});

describe('blast damage (Demolitions)', () => {
  const boom = (): number => {
    const d = r.enemies.add(0, -10);
    r.ctx.combat.explode(new THREE.Vector3(0, 1.2, -10), { radius: 5, damage: 100, kind: 'barrel', source: 'rocket', team: 'player', selfDamage: 0 });
    const amount = d.hits[0]?.amount ?? 0;
    return amount;
  };

  beforeEach(() => { r.reset(); });

  it('lifts a player blast, not a map barrel, and holds the cap', () => {
    const plain = boom();
    expect(plain).toBeGreaterThan(0);
    r.reset();
    r.weapons.modifiers.blastDamage = 1.2;
    expect(boom()).toBeCloseTo(plain * 1.2, 3);
    r.reset();
    r.weapons.modifiers.blastDamage = 1.2;
    r.weapons.modifiers.damage = 6;
    expect(boom()).toBeCloseTo(plain, 3);
    r.reset();
    r.weapons.modifiers.blastDamage = 1.2;
    const d = r.enemies.add(0, -10);
    r.ctx.combat.explode(new THREE.Vector3(0, 1.2, -10), { radius: 5, damage: 100, kind: 'barrel', source: 'barrel', team: 'player', selfDamage: 0, worldObject: true });
    expect(d.hits[0]!.amount).toBeCloseTo(plain, 3);
  });
});

describe('Instant magazine loads', () => {
  it('moves only available reserves, cancels reload, and clamps free rounds to magazine capacity', () => {
    hold('smg');
    const a = r.weapons.ammo();
    a.mag = 1;
    a.reserve = 3;
    r.input.simulate('reload', true);
    r.run(1 / 60);
    r.input.simulate('reload', false);
    expect(r.weapons.reloading).toBe(true);
    expect(r.weapons.loadMagazine(0.4, true)).toBe(3);
    expect(r.weapons.reloading).toBe(false);
    expect([a.mag, a.reserve]).toEqual([4, 0]);
    expect(r.weapons.loadMagazine(0.4, true)).toBe(0);
    expect(r.weapons.loadMagazine(0.5, false)).toBe(Math.ceil(a.magSize / 2));
    expect(r.weapons.loadMagazine(1, false)).toBeGreaterThan(0);
    expect([a.mag, a.reserve]).toEqual([a.magSize, 0]);
    expect(r.weapons.loadMagazine(1, false)).toBe(0);
  });

  it('skips melee, and a backpack can receive free rounds without moving reserve into itself', () => {
    hold('sword');
    expect(r.weapons.loadMagazine(0.5, false)).toBe(0);
    hold('buzzsaw');
    r.weapons.grantMod('trommelPack');
    expect(r.weapons.fitMod('trommelPack')).toBe(true);
    const a = r.weapons.ammo();
    a.reserve = a.maxReserve - 2;
    expect(r.weapons.loadMagazine(0.4, true)).toBe(0);
    expect(r.weapons.loadMagazine(0.4, false)).toBe(2);
    expect(a.reserve).toBe(a.maxReserve);
  });
});
