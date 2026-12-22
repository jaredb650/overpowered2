/**
 * The Rocket's siege rocket (`rocketSiege`): one oversize round for three plain ones. What it fires with each warhead, how its
 * ammo is counted when it goes on and comes off, that it is made for walls and hurts the hand that fires it, and its wire form.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { lockWave, modWares } from '../contracts/shop/data';
import type { ModId, ProjectileSpec } from '../core/gameplay';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { creditRule } from '../net/world/credit';
import { classifyDamageSource } from '../world/destructionMaterials';
import { SHOCK_WALLS } from '../fx/recipes/explosions';
import { EXPLOSIONS, TUNING, WEAPONS } from './data';
import { MODS, moddedDef } from './mods';
import { makeRange, type Dummy, type Range } from './testkit';
import { REMOTE_MODS } from './watch';
import { WP } from './wp';

const S = TUNING.rocketSiege;

describe('the siege rocket', () => {
  let r: Range;
  let spawned: ProjectileSpec[];

  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    spawned = [];
    const spawn = r.combat.spawnProjectile.bind(r.combat);
    r.combat.spawnProjectile = (spec: ProjectileSpec) => {
      spawned.push({ ...spec, origin: spec.origin.clone(), velocity: spec.velocity.clone(), explosion: spec.explosion && { ...spec.explosion } });
      spawn(spec);
    };
    r.weapons.give('rocket');
    r.weapons.switchTo('rocket');
    r.run(0.6);
  });

  const fit = (id: ModId, on = true): void => {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, on);
  };
  const fire = (): ProjectileSpec => {
    r.weapons.refillMagazines();
    r.tap('fire');
    return spawned.at(-1)!;
  };

  it('is sold before round 10 of Endless Humans, and excludes only the twin rack', () => {
    expect(lockWave('outpost', modWares('crucible').rocketSiege.wave)).toBeLessThan(FINAL_WAVE);
    expect(REMOTE_MODS.rocketSiege.look).not.toBe('none');
    fit('rocketTwin');
    fit('rocketSiege');
    expect(r.weapons.fitted.has('rocketTwin')).toBe(false);
    for (const id of ['rocketTube', 'rocketAirburst', 'rocketBooster', 'rocketTandem'] as const) fit(id);
    expect(r.weapons.fitted.has('rocketSiege')).toBe(true);
    fit('rocketTwin');
    expect(r.weapons.fitted.has('rocketSiege')).toBe(false);
  });

  it('counts ammo in siege rockets while fitted, and gives back every plain rocket when it comes off', () => {
    const a = r.weapons.ammo('rocket');
    for (const [mag, reserve] of [[1, 10], [1, 20], [0, 7], [1, 1], [0, 0], [1, 2]] as const) {
      a.mag = mag;
      a.reserve = reserve;
      fit('rocketSiege');
      expect(a.maxReserve).toBe(S.maxReserve);
      expect(a.mag + a.reserve).toBe(Math.floor((mag + reserve) / S.ammo));
      expect(a.mag).toBe(mag && mag + reserve >= S.ammo ? 1 : 0);
      fit('rocketSiege', false);
      expect(a.maxReserve).toBe(WEAPONS.rocket.maxReserve);
      // An empty tube stays empty, and no toggling makes or loses a rocket.
      expect(a.mag + a.reserve).toBe(mag + reserve);
    }
  });

  it('spends three plain rockets a shot', () => {
    const a = r.weapons.ammo('rocket');
    a.mag = 1;
    a.reserve = 11;
    fit('rocketSiege');
    r.tap('fire');
    expect(spawned.length).toBe(1);
    r.run(S.reloadTime + 1.5);
    expect(a.mag).toBe(1);
    fit('rocketSiege', false);
    expect(a.mag + a.reserve).toBe(12 - S.ammo);
  });

  it('takes a dropped launcher\'s ammo in its own count', () => {
    fit('rocketSiege');
    const a = r.weapons.ammo('rocket');
    a.reserve = 0;
    r.weapons.receive({ weapon: 'rocket', mods: [], fitted: [], mag: 1, reserve: 5 });
    expect(a.reserve).toBe(2);
  });

  it('is slow, steerable, huge, and stacks with the longer tube', () => {
    const plain = fire();
    fit('rocketSiege');
    r.run(1);
    const p = fire();
    expect(p.siege).toBe(true);
    expect(p.wired).toBe(true);
    expect(p.size).toBe(S.size);
    expect(p.velocity.length()).toBeCloseTo(TUNING.rocket.speed * S.speed);
    expect(p.explosion!.radius).toBe(S.radius);
    expect(p.explosion!.kind).toBe('siege');
    // Worth more than the three rockets it costs.
    expect(p.explosion!.damage + p.damage).toBeGreaterThan(1.5 * S.ammo * (plain.explosion!.damage + plain.damage));
    fit('rocketTube');
    r.run(1);
    const long = fire();
    expect(long.velocity.length()).toBeGreaterThan(p.velocity.length() * 1.3);
    expect(long.damage).toBeGreaterThan(p.damage * 1.2);
  });

  it('carries every warhead at its own siege size, and the next plain rocket is plain again', () => {
    fit('rocketSiege');
    const want: readonly [ModId, keyof ProjectileSpec, number, number][] = [
      ['rocketThermo', 'thermo', S.thermoRadius, TUNING.rocketThermo.radius],
      ['rocketTandem', 'tandem', S.tandemRadius, TUNING.rocketTandem.radius],
      ['rocketBunker', 'bunker', S.bunkerRadius, TUNING.rocketBunker.radius],
      ['rocketTripwire', 'tripwire', S.tripwireRadius, TUNING.rocketTripwire.radius],
      ['rocketWp', 'wp', S.radius, TUNING.rocket.radius],
    ];
    for (const [id, flag, radius, plain] of want) {
      fit(id);
      r.run(1);
      const p = fire();
      expect(p[flag], id).toBe(true);
      expect(p.siege, id).toBe(true);
      expect(p.explosion!.radius, id).toBe(radius);
      expect(radius, id).toBeGreaterThan(plain * 1.5);
      expect(r.weapons.ammoMode, id).toMatch(/^SIEGE · /);
    }
    fit('rocketWp', false);
    fit('rocketSiege', false);
    r.run(1);
    const p = fire();
    expect(p.siege).toBeFalsy();
    expect(p.size).toBeUndefined();
    expect(p.explosion!.kind).toBe('rocket');
  });

  it('kills across a crowd a plain rocket only dents', () => {
    const dead = (siege: boolean): number => {
      fit('rocketSiege', siege);
      const men: Dummy[] = [];
      for (let i = -5; i <= 5; i++) men.push(r.enemies.add(i * 2.2, -20, 100) as Dummy);
      fire();
      r.run(1.6);
      return men.filter(m => m.health <= 0).length;
    };
    const plain = dead(false);
    r.run(4);
    expect(dead(true)).toBeGreaterThan(plain * 1.5);
  });

  it('is siege ordnance to a wall, a player\'s own to the score, and hurts at the feet', () => {
    expect(classifyDamageSource('rocket_siege')).toBe('siege_ordnance');
    expect(classifyDamageSource('rocket')).toBe('heavy_explosive');
    expect(creditRule('rocket_siege')).toBe('player');
    expect(EXPLOSIONS.siege.selfCap).toBeGreaterThan(EXPLOSIONS.rocket.selfCap);
    expect(EXPLOSIONS.siege.selfCap).toBeLessThan(100);
    expect(SHOCK_WALLS.siege).toBeDefined();
  });

  it('the booster takes its kick away', () => {
    fit('rocketSiege');
    r.player.velocity.set(0, 0, 0);
    fire();
    expect(r.player.velocity.length()).toBeGreaterThan(TUNING.rocket.push);
    r.run(1);
    fit('rocketBooster');
    r.player.velocity.set(0, 0, 0);
    fire();
    expect(r.player.velocity.length()).toBeCloseTo(0);
  });

  it('breaches a wall a plain bunker buster stops at', () => {
    fit('rocketBunker');
    r.physics.addStaticBox(new THREE.Vector3(0, 2, -14), new THREE.Vector3(6, 2, 2), null, 'concrete');
    r.physics.flushQueries();
    r.player.forward.set(0, 0, -1);
    fire();
    r.run(0.8);
    expect(r.record.blasts.at(-1)!.z).toBeGreaterThan(-12.1);
    fit('rocketSiege');
    r.run(1);
    fire();
    r.run(1.2);
    expect(r.record.blasts.at(-1)!.z).toBeLessThan(-16);
  });

  it('leaves the plain rocket row as it was', () => {
    expect(moddedDef('rocket', new Set())).toMatchObject({ reserve: 10, maxReserve: 20, magSize: 1 });
    expect(MODS.rocketSiege.slot).toBe('mag');
    expect(WP.radius).toBe(3);
  });
});
