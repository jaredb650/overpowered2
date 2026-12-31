/**
 * The AUGER's five mods (docs/proposals/auger.md section 3): each one's numbers, the ammo slot, every shop lock inside Endless
 * Humans (the Office variant included), the catalogue lines, the co-op rows, and the bipod, the crank, the Tungsten core and the
 * Scab rounds as the range rig fires them.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModId, ShotSpec } from '../core/gameplay';
import { CONTRACTS } from '../contracts/data';
import { MOD_WARES, WEAPON_WARES, lockWave } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { AUGER, AUGER_BRACE, AUGER_SCAB_SPALL, AUGER_TUNGSTEN_SPALL } from './auger';
import { WEAPONS } from './data';
import { MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { fillShot } from './shot';
import { makeRange, type Range } from './testkit';
import { REMOTE_MODS } from './watch';

const AUGER_MODS: ModId[] = [
  'augerScope', 'augerBipod', 'augerTungsten', 'augerScab', 'augerCrank',
  'augerDirector', 'augerHeavy', 'augerNear', 'augerFire', 'augerLate', 'augerBrake', 'augerLong', 'augerShort', 'augerTray', 'augerMotor', 'augerShield',
];
const fit = (...mods: ModId[]) => moddedDef('auger', new Set(mods));
const row = WEAPONS.auger;

describe('the AUGER mods', () => {
  it('are sixteen, in the order, each fitting the AUGER', () => {
    expect(MOD_ORDER.filter(id => MODS[id].weapon === 'auger')).toEqual(AUGER_MODS);
  });

  it('Telescopic sight: a 6x scope with a full picture in place of the reflector', () => {
    const d = fit('augerScope');
    expect(MODS.augerScope.slot).toBe('sight');
    expect(d.ads).toBeUndefined();
    expect(d.scope).toBe(true);
    expect(1 / Math.tan(d.scopeFov! * Math.PI / 360)).toBeCloseTo(6, 6);
    expect(row.ads).toEqual({ zoom: 0.36, time: 0.36 });
    expect(d.spread).toBe(0);
  });

  it('Bipod spades: braced, 0.5 s between shots, half the kick and shake, 0.6 of the punch, after 0.25 s standing under 1 m/s', () => {
    expect(MODS.augerBipod.slot).toBe('forend');
    expect(fit('augerBipod').brace).toEqual({ interval: 0.5, kick: 0.5, shake: 0.5, fovPunch: 0.6, settle: 0.25, speed: 1 });
    expect(fit('augerBipod').brace).toBe(AUGER_BRACE);
    expect(fit('augerBipod').interval).toBe(0.7);
    expect(row.brace).toBeUndefined();
  });

  it('Tungsten core: 2.4 m of wall, 0.4 a body, 1600 on bosses, 1000 damage, no charge, force 200, half the fragments, the Sabot\'s tracer', () => {
    const d = fit('augerTungsten');
    expect(MODS.augerTungsten.slot).toBe('ammo');
    expect(d.penetration).toBe(2.4);
    expect(d.bodyCost).toBe(0.4);
    expect(d.bossDamage).toBe(1600);
    expect(d.damage).toBe(1000);
    expect(d.he).toBeUndefined();
    expect(d.force).toBe(200);
    expect(d.tracer).toBe('sabot');
    expect(d.spall).toBe(AUGER_TUNGSTEN_SPALL);
    expect(d.spall!.body.count).toBe(4);
    expect(d.spall!.wall.count).toBe(5);
  });

  it('Scab rounds: through nothing, a 0.6 m far-face probe with 20 fragments of 36 in 0.6 rad to 8 m, no body cone, force 380, a gib in four', () => {
    const d = fit('augerScab');
    expect(MODS.augerScab.slot).toBe('ammo');
    expect(d.penetration).toBe(0);
    expect(d.force).toBe(380);
    expect(d.gib).toBe(0.25);
    expect(d.spall).toBe(AUGER_SCAB_SPALL);
    expect(d.spall!.scab).toBe(0.6);
    expect(d.spall!.wall).toEqual({ count: 20, cone: 0.6, range: 8, damage: 36 });
    expect(d.spall!.body.count).toBe(0);
    expect(AUGER.spall.scab).toBe(0);
  });

  it('Geared crank: 2.0 s from empty with one stroke, the magazine-only reload kept at 1.87 s', () => {
    const d = fit('augerCrank');
    expect(MODS.augerCrank.slot).toBe('loader');
    expect(d.reloadTime).toBe(2.0);
    expect(d.reloadFoley.filter(([, id]) => id === 'fire_select').length).toBe(1);
    expect(d.tacticalReload!.scale * d.reloadTime).toBeCloseTo(row.tacticalReload!.scale * row.reloadTime, 2);
    expect(row.tacticalReload!.scale * row.reloadTime).toBeCloseTo(1.87, 2);
  });

  it('two kinds of round exclude each other; the rest stack', () => {
    expect(modsClash('augerTungsten', 'augerScab')).toBe(true);
    expect(modsClash('augerScope', 'augerBipod')).toBe(false);
    expect(modsClash('augerBipod', 'augerCrank')).toBe(false);
    expect(fit('augerTungsten', 'augerScab').penetration).not.toBe(fit('augerTungsten').penetration + 1);
  });

  it('every one is sold before round 10 in Endless Humans (the Office variant too), with a catalogue line and a co-op row', () => {
    // The Office variant is the same contract on another map.
    expect(CONTRACTS.find(c => c.id === 'outpost')?.alsoOn?.office).toBeDefined();
    const gun = WEAPON_WARES.auger!;
    expect(gun.price).toBe(2600);
    expect(gun.wave).toBe(8);
    expect(lockWave('outpost', gun.wave)).toBe(4);
    const want: Record<string, [number, number]> = {
      augerScope: [700, 8], augerBipod: [900, 9], augerTungsten: [1600, 10], augerScab: [1800, 11], augerCrank: [600, 9],
      augerDirector: [1100, 10], augerHeavy: [2200, 13], augerNear: [1900, 12], augerFire: [1700, 11], augerLate: [2000, 14], augerBrake: [1200, 10],
      augerLong: [1500, 12], augerShort: [1300, 11], augerTray: [1500, 13], augerMotor: [2400, 15], augerShield: [1600, 12],
    };
    for (const id of AUGER_MODS) {
      const ware = MOD_WARES[id];
      expect([ware.price, ware.wave], id).toEqual(want[id]);
      expect(lockWave('outpost', ware.wave), id).toBeLessThanOrEqual(FINAL_WAVE - 1);
      expect(lockWave('outpost', ware.wave), id).toBeGreaterThanOrEqual(lockWave('outpost', gun.wave));
      expect(ware.lore.length, id).toBeGreaterThan(40);
      expect(REMOTE_MODS[id], id).toBeDefined();
    }
    expect(REMOTE_MODS.augerBipod.look).toBe('rate');
    expect(REMOTE_MODS.augerScab.look).toBe('round');
    expect(REMOTE_MODS.augerTungsten.look).toBe('round');
  });
});

describe('the AUGER mods on the range', () => {
  let r: Range;
  const DOWN = new THREE.Vector3(0, 0, -1);
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
  });
  const equip = (...mods: ModId[]) => {
    r.weapons.give('auger');
    for (const m of mods) {
      r.weapons.grantMod(m);
      r.weapons.fitMod(m, true);
    }
    r.weapons.switchTo('auger');
    r.run(0.6);
  };
  const shotOf = (...mods: ModId[]): ShotSpec =>
    fillShot({ damage: 0, source: '', team: 'player' }, fit(...mods), fit(...mods).damage, r.weapons.modifiers, new THREE.Vector3(0, 1, 0));
  /** Seconds between shots with the trigger pressed every other frame for `seconds`. */
  const pump = (seconds: number): number[] => {
    const times: number[] = [];
    const off = r.ctx.events.on('weapon:fired', () => times.push(r.ctx.time.elapsed));
    for (let f = 0; f < seconds * 60; f++) {
      r.input.simulate('fire', f % 2 === 0);
      r.run(1 / 60);
    }
    r.input.simulate('fire', false);
    off?.();
    return times.slice(1).map((t, i) => t - times[i]!);
  };

  it('Bipod: 0.5 s between shots standing still, 0.7 while moving', () => {
    equip('augerBipod');
    r.run(0.4);
    const still = pump(2.2);
    expect(still.length).toBeGreaterThanOrEqual(3);
    for (const dt of still) expect(dt).toBeCloseTo(0.5, 1);
    // Walking: the legs come up and the gun is back at its own rate.
    r.player.velocity.set(2, 0, 0);
    const walk = pump(2.2);
    expect(walk.length).toBeGreaterThanOrEqual(2);
    for (const dt of walk) expect(dt).toBeCloseTo(0.7, 1);
  });

  it('Bipod: the legs the model shows and the brace the shots go by agree, through a reload too', () => {
    const charges: number[] = [];
    (r.ctx.viewmodel as unknown as { setCharge: (v: number) => void }).setCharge = v => { charges.push(v); };
    equip('augerBipod');
    r.run(0.4);
    expect(charges.at(-1)).toBe(1);
    // Fire a shot, then reload standing still: the legs stay down all through it, and the brace with them.
    r.tap('fire');
    r.run(0.6);
    charges.length = 0;
    r.tap('reload');
    expect(r.weapons.reloading).toBe(true);
    r.run(2);
    expect(r.weapons.reloading).toBe(false);
    expect(charges.length).toBeGreaterThan(30);
    expect(charges.every(v => v === 1)).toBe(true);
    for (const dt of pump(1.6)) expect(dt).toBeCloseTo(0.5, 1);
    // Moving lifts both at once.
    r.player.velocity.set(2, 0, 0);
    r.run(1 / 60);
    expect(charges.at(-1)).toBe(0);
  });

  it('Geared crank: a reload from empty takes 2.0 s', () => {
    equip('augerCrank');
    r.weapons.ammo('auger').mag = 0;
    r.tap('reload');
    expect(r.weapons.reloading).toBe(true);
    r.run(1.9);
    expect(r.weapons.reloading).toBe(true);
    r.run(0.2);
    expect(r.weapons.reloading).toBe(false);
  });

  it('Tungsten: strikes 7 of a file of 9, passes 2.3 m of concrete, not 2.5, and throws 4 fragments out of a body', () => {
    const line = Array.from({ length: 9 }, (_, i) => r.enemies.add(0, -10 - i * 2));
    r.combat.fireRay(r.player.eye, DOWN, shotOf('augerTungsten'));
    expect(line.filter(d => d.hits.some(h => h.type === 'bullet')).length).toBe(7);

    r.reset();
    const one = r.enemies.add(0, -10);
    let rays = 0;
    const fire = r.combat.fireRay.bind(r.combat);
    r.combat.fireRay = (o, d, s) => { if (s.type === 'pellet') rays++; return fire(o, d, s); };
    r.combat.fireRay(r.player.eye, DOWN, shotOf('augerTungsten'));
    expect(one.hits.length).toBe(1);
    expect(rays).toBe(4);

    for (const [thick, through] of [[2.3, 1], [2.5, 0]] as const) {
      r.reset();
      r.wall(-5, thick);
      const behind = r.enemies.add(0, -5 - thick - 2);
      r.combat.fireRay(r.player.eye, DOWN, shotOf('augerTungsten'));
      expect(behind.hits.filter(h => h.type === 'bullet').length, `${thick} m`).toBe(through);
    }
  });

  it('Scab: stops in the first body with no cone; off a 0.5 m wall 20 fragments and no round through; off 0.8 m nothing comes out', () => {
    const line = [-10, -12].map(z => r.enemies.add(0, z));
    let rays = 0;
    const fire = r.combat.fireRay.bind(r.combat);
    r.combat.fireRay = (o, d, s) => { if (s.type === 'pellet') rays++; return fire(o, d, s); };
    r.combat.fireRay(r.player.eye, DOWN, shotOf('augerScab'));
    expect(line.map(d => d.hits.filter(h => h.type !== 'explosive').length)).toEqual([1, 0]);
    expect(rays).toBe(0);

    for (const [thick, frags] of [[0.5, 20], [0.8, 0]] as const) {
      r.reset();
      r.wall(-5, thick);
      const behind = [-0.9, 0, 0.9].map(x => r.enemies.add(x, -5 - thick - 1.5));
      rays = 0;
      r.combat.fireRay = (o, d, s) => { if (s.type === 'pellet') rays++; return fire(o, d, s); };
      r.combat.fireRay(r.player.eye, DOWN, shotOf('augerScab'));
      expect(rays, `${thick} m`).toBe(frags);
      expect(behind.every(d => !d.hits.some(h => h.type === 'bullet')), `${thick} m`).toBe(true);
      if (frags === 0) expect(behind.every(d => d.hits.length === 0)).toBe(true);
    }
  });
});
