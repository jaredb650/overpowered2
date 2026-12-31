/** The satchel's charge mods (charges.ts): what sets each off, what does not, and what comes out of it. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { lockWave, modWares } from '../contracts/shop/data';
import type { ExplosionSpec, MissileTarget, ModId } from '../core/gameplay';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { directDamage, splashDamage } from '../enemies/vehicles/armour';
import { VEHICLES } from '../enemies/vehicles/data';
import { blastPower } from '../world/framedBuilding';
import { canDamageMaterial, damageMultiplierForMaterial } from '../world/destructionMaterials';
import { claimClass } from '../net/authority';
import { CHARGES, CHARGE_KINDS } from './chargeData';
import { claymoreFired } from './charges';
import { MODS, MOD_ORDER, moddedDef } from './mods';
import { TUNING } from './data';
import { makeRange, type Dummy, type Range } from './testkit';
import { chargeGeometry, CHARGE_WORLD, strokes } from './viewmodels/models/charges';
import { REMOTE_MODS } from './watch';

const IDS: readonly ModId[] = ['satchelDemo', 'satchelMine', 'satchelClaymore', 'satchelShaped', 'satchelTankMine', 'satchelIed'];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let r: Range;
let blasts: (ExplosionSpec & { at: THREE.Vector3 })[];
let direct: { amount: number; source: string }[];
let under: ExplosionSpec[];
let hulls: MissileTarget[];

beforeEach(async () => {
  r = await makeRange();
  r.reset();
  blasts = [];
  direct = [];
  under = [];
  hulls = [];
  r.ctx.world = { objects: { damageExplosivesInRadius() {}, damageExplosive() { return false; } } } as unknown as typeof r.ctx.world;
  const explode = r.combat.explode.bind(r.combat);
  r.combat.explode = (at, spec) => {
    blasts.push({ ...spec, at: at.clone() });
    explode(at, spec);
  };
  Object.assign(r.enemies, {
    vehicles: {
      paintable(out: MissileTarget[]) { out.push(...hulls); return hulls.length; },
      direct(_c: unknown, _p: unknown, amount: number, _k: unknown, source: string) { direct.push({ amount, source }); return hulls.length > 0; },
      shot: () => false,
      blast(_at: unknown, spec: ExplosionSpec) { under.push({ ...spec }); return 0; },
    },
  });
  r.weapons.give('satchel');
  r.weapons.switchTo('satchel');
  r.run(0.6);
});

function fit(id: ModId): void {
  r.weapons.grantMod(id);
  r.weapons.fitMod(id, true);
}
const charge = () => r.combat.projectiles.active.find(p => p.sticky && p.source === 'satchel');
/** Throws one down at the floor ahead and waits for it to arm. */
function lay(id: ModId, down = -1): THREE.Vector3 {
  fit(id);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, down, -1).normalize();
  r.tap('fire');
  r.run(2);
  const p = charge();
  expect(p?.resting, id).toBe(true);
  expect(blasts).toHaveLength(0);
  return p!.position.clone();
}
const hull = (x: number, z: number, away: number): MissileTarget => ({ center: V(x, 1, z), alive: true, hullDistance: p => Math.max(0, Math.hypot(p.x - x, p.z - z) - away) });

describe('the satchel\'s charges', () => {
  it('has six, one at a time, each for sale after the satchel and before round 10, and each told to friends', () => {
    expect(MOD_ORDER.filter(m => MODS[m].weapon === 'satchel')).toEqual(IDS);
    IDS.forEach((id, i) => {
      expect(MODS[id].slot).toBe('ammo');
      expect(moddedDef('satchel', new Set([id])).charge).toBe(CHARGE_KINDS[i]);
      const ware = modWares('crucible')[id];
      expect(ware.wave).toBeGreaterThan(3);
      expect(lockWave('outpost', ware.wave)).toBeLessThan(FINAL_WAVE);
      expect(REMOTE_MODS[id].look).not.toBe('none');
    });
    fit('satchelMine');
    fit('satchelClaymore');
    expect(r.weapons.fitted.has('satchelMine')).toBe(false);
    expect(r.weapons.ammoMode).toBe('CLAYMORE');
  });

  it('makes the plain satchel little to a building and the demolition charge what the satchel was', () => {
    const at = (id: ModId | null) => {
      if (id) fit(id);
      r.wall(-7, 1);
      r.player.forward.set(0, 0, -1);
      r.tap('fire');
      r.run(1);
      r.tap('aim');
      r.run(0.2);
      return blasts.pop()!;
    };
    const plain = at(null), demo = at('satchelDemo');
    expect([plain.damage, plain.radius, plain.source, plain.wreck]).toEqual([420, 10.5, 'satchel', 'satchel_light']);
    expect([demo.damage, demo.radius, demo.source, demo.wreck]).toEqual([420, 10.5, 'satchel', undefined]);
    expect(damageMultiplierForMaterial('concrete', 'satchel_light') * 4).toBeCloseTo(damageMultiplierForMaterial('concrete', 'satchel'));
    expect(blastPower('satchel_light', 10.5)).toBeLessThan(blastPower('satchel', 10.5) / 3);
    for (const s of ['satchel_mine', 'satchel_claymore', 'satchel_shaped']) expect(blastPower(s, 4)).toBe(0);
    // Steel balls are buckshot to a wall.
    expect(canDamageMaterial('masonry', 'satchel_claymore')).toBe(false);
  });

  it('lays a mine that waits for a foot: not for the player, not for a near miss, and it takes the legs', () => {
    const at = lay('satchelMine');
    expect(at.y).toBeLessThan(0.12);
    const man = r.enemies.add(at.x + 2, at.z, 90);
    r.player.position.copy(at).setY(0);
    r.run(0.5);
    expect(blasts).toHaveLength(0);
    man.position.set(at.x + 0.5, 0, at.z);
    man.center.set(at.x + 0.5, 1.2, at.z);
    r.run(0.25);
    expect(blasts).toHaveLength(1);
    expect(blasts[0]!.source).toBe('satchel_mine');
    expect(man.alive).toBe(false);
    expect((man as Dummy).hits.map(h => h.region)).toEqual(expect.arrayContaining(['shinL']));
    expect(charge()).toBeUndefined();
  });

  it('never sets a mine off for a prisoner or one of the story\'s people, and the clacker still works', () => {
    const at = lay('satchelMine');
    const man = r.enemies.add(at.x, at.z, 90);
    man.outOfIt = true;
    r.run(0.5);
    man.outOfIt = false;
    man.scriptedNpc = true;
    r.run(0.5);
    expect(blasts).toHaveLength(0);
    r.tap('aim');
    r.run(0.1);
    expect(blasts).toHaveLength(1);
  });

  it('drops a mine thrown at a wall or a man to the floor instead of gluing it there', () => {
    for (const id of ['satchelMine', 'satchelTankMine'] as ModId[]) {
      r.reset();
      r.weapons.give('satchel');
      r.weapons.switchTo('satchel');
      r.run(0.6);
      fit(id);
      r.wall(-5, 1);
      r.player.eye.set(0, 1.6, 0);
      r.player.forward.set(0, 0, -1);
      r.tap('fire');
      r.run(2.5);
      expect(charge()!.resting).toBe(true);
      expect(charge()!.position.y).toBeLessThan(0.12);
    }
    r.reset();
    r.weapons.give('satchel');
    r.weapons.switchTo('satchel');
    r.run(0.6);
    fit('satchelTankMine');
    const man = r.enemies.add(0, -3, 500);
    r.player.forward.set(0, -0.15, -1).normalize();
    r.tap('fire');
    r.run(2);
    expect((man as Dummy).hits).toHaveLength(1);
    expect(charge()!.position.y).toBeLessThan(0.12);
  });

  it('stands a claymore up facing the way it was thrown and fires its fan at who is in front, not behind or beside', () => {
    const at = lay('satchelClaymore');
    const front = r.enemies.add(at.x + 0.5, at.z - 9, 200);
    const behind = r.enemies.add(at.x, at.z + 6, 200);
    const beside = r.enemies.add(at.x + 9, at.z, 200);
    r.run(0.3);
    // Nine metres off is too far to set it off by himself.
    expect(blasts).toHaveLength(0);
    r.tap('aim');
    r.run(0.1);
    expect(blasts.map(b => b.source)).toEqual(['satchel_claymore']);
    expect(claymoreFired.fan).toBe(CHARGES.claymore.balls);
    expect(front.alive).toBe(false);
    expect((front as Dummy).hits.every(h => h.type === 'pellet' && h.source === 'satchel_claymore')).toBe(true);
    expect((behind as Dummy).hits).toHaveLength(0);
    expect((beside as Dummy).hits).toHaveLength(0);
  });

  it('sets a claymore off by itself on a man close in front, and never through a wall', () => {
    const at = lay('satchelClaymore');
    r.wall(at.z - 2, 0.3);
    const man = r.enemies.add(at.x, at.z - 4, 200);
    r.run(0.5);
    expect(blasts).toHaveLength(0);
    man.position.z = at.z - 1.2;
    man.center.z = at.z - 1.2;
    r.run(0.2);
    expect(blasts).toHaveLength(1);
    expect(man.alive).toBe(false);
  });

  it('sends the shaped charge\'s jet down its beam through everyone on it, with next to no blast', () => {
    fit('satchelShaped');
    r.wall(-7, 1);
    r.player.eye.set(0, 1.2, 0);
    r.player.forward.set(0, 0.02, -1).normalize();
    r.tap('fire');
    r.run(2);
    const p = charge()!;
    expect(p.inward).toBe(false);
    expect(p.tripArmed).toBe(true);
    // Off the line by more than an arm: nothing.
    const line = [r.enemies.add(p.position.x + 1.6, -4, 300), r.enemies.add(p.position.x, 3, 300), r.enemies.add(p.position.x, 9, 300), r.enemies.add(p.position.x + 3, 3, 300)];
    line[1]!.position.z = line[1]!.center.z = 22;
    line[2]!.position.z = line[2]!.center.z = 26;
    r.run(0.3);
    expect(blasts).toHaveLength(0);
    line[0]!.position.x = line[0]!.center.x = p.position.x;
    r.run(0.2);
    expect(blasts).toHaveLength(1);
    expect(blasts[0]!.radius).toBeLessThan(2.5);
    expect(line.map(e => e.alive)).toEqual([false, false, false, true]);
  });

  it('turns the jet into a hull it is stuck on, and one of them is enough for a tank', () => {
    fit('satchelShaped');
    hulls.push(hull(0, -8, 1.05));
    r.wall(-7, 1);
    r.player.forward.set(0, 0, -1);
    r.tap('fire');
    r.run(1.5);
    expect(charge()!.inward).toBe(true);
    r.tap('aim');
    r.run(0.1);
    expect(direct).toEqual([{ amount: CHARGES.shaped.vehicle, source: 'satchel_shaped' }]);
    const tank = VEHICLES.tank, part = tank.parts[0]!;
    expect(directDamage(tank, part, CHARGES.shaped.vehicle, 'rocket', 'satchel_shaped')).toBeGreaterThanOrEqual(tank.health);
  });

  it('lets men walk over an anti-tank mine and goes off under a hull or a Titan', () => {
    const at = lay('satchelTankMine');
    r.enemies.add(at.x, at.z, 90);
    r.run(0.5);
    expect(blasts).toHaveLength(0);
    hulls.push(hull(at.x + 6, at.z, 2));
    r.run(0.5);
    expect(blasts).toHaveLength(0);
    hulls[0] = hull(at.x + 1, at.z, 2);
    r.run(0.3);
    expect(blasts.map(b => b.source)).toEqual(['satchel_tankmine']);
    expect(under.some(s => s.damage === CHARGES.tankmine.vehicle && s.source === 'satchel_tankmine')).toBe(true);
    const tank = VEHICLES.tank;
    expect(splashDamage(tank, CHARGES.tankmine.vehicle * 0.85, 'barrel', 'satchel_tankmine')).toBeGreaterThanOrEqual(tank.health);
    expect(splashDamage(tank, CHARGES.tankmine.blast, 'barrel', 'satchel_tankmine')).toBeLessThan(tank.health / 4);
    hulls.length = 0;
    const next = lay2('satchelTankMine');
    const titan = r.enemies.add(next.x, next.z, 9000);
    (titan as { id: string }).id = 'titan';
    r.run(0.3);
    expect((titan as Dummy).hits.some(h => h.amount === CHARGES.tankmine.heavy)).toBe(true);
  });
  /** As `lay`, after others have gone off. */
  function lay2(id: ModId): THREE.Vector3 {
    blasts.length = 0;
    r.enemies.clear();
    return lay(id);
  }

  /** Holds the trigger for `seconds` on the floor ahead. */
  const press = (seconds: number) => {
    r.input.simulate('fire', true);
    r.run(seconds);
    r.input.simulate('fire', false);
    r.run(0.1);
  };

  it('plants an IED by hand and never throws it: hold to seat it, two at most, a satchel pack to each', () => {
    fit('satchelIed');
    const ammo = r.weapons.ammo('satchel');
    expect([ammo.mag, ammo.reserve, ammo.maxReserve]).toEqual([2, 1, 4]);
    r.player.eye.set(0, 1.6, 0);
    r.player.forward.set(0, -0.8, -1).normalize();
    // A tap, or a hold let go of too soon, leaves it in the hand.
    r.tap('fire');
    press(1);
    expect(r.weapons.iedPlant).toBe(0);
    expect(r.combat.projectiles.chargesOut('satchel')).toBe(0);
    expect(ammo.mag).toBe(2);
    press(1.7);
    expect(charge()!.resting).toBe(true);
    expect(charge()!.position.distanceTo(V(0, 0, -2))).toBeLessThan(0.3);
    expect(ammo.mag).toBe(1);
    // Looking at the sky it goes down at the feet. The third is refused, with rounds left for it.
    r.run(1);
    r.player.forward.set(0, 0.9, -0.3).normalize();
    press(1.7);
    expect(r.combat.projectiles.chargesOut('satchel')).toBe(2);
    r.run(3);
    expect(ammo.mag).toBeGreaterThan(0);
    press(1.7);
    expect(r.combat.projectiles.chargesOut('satchel')).toBe(2);
    expect(blasts).toHaveLength(0);
  });

  it('is rung: the phone opens once one is down, the antenna comes out, and only the call sets it off', () => {
    fit('satchelIed');
    r.player.eye.set(0, 1.6, 0);
    r.player.forward.set(0, -0.8, -1).normalize();
    r.tap('aim');
    expect(r.weapons.iedPhone).toBe(0);
    press(1.7);
    r.run(0.5);
    expect(r.weapons.iedPhone).toBe(1);
    expect(r.weapons.ammoMode).toBe('RMB ANTENNA · 1');
    // Neither a man nor a tank on top of it does.
    hulls.push(hull(0, -2, 2));
    r.run(1);
    hulls.length = 0;
    expect(blasts).toHaveLength(0);
    const near = r.enemies.add(3, -7, 5000), far = r.enemies.add(0, -95, 100);
    r.tap('aim');
    r.run(0.7);
    expect(r.weapons.iedPhone).toBe(2);
    expect(r.record.sounds).toContain('phone_antenna');
    expect(r.weapons.ammoMode).toBe('RMB RING IT · 1');
    expect(blasts).toHaveLength(0);
    r.tap('aim');
    r.run(CHARGES.ied.rings + 0.1);
    expect(r.record.sounds.filter(s => s === 'phone_key')).toHaveLength(3);
    expect(r.record.sounds).toContain('phone_ring');
    expect(blasts).toHaveLength(0);
    r.run(CHARGES.ied.call - CHARGES.ied.rings);
    expect(new Set(blasts.map(b => b.source))).toEqual(new Set(['satchel_ied']));
    // It kills as far as the shop says it does, and no man on foot carries anything that comes near it.
    expect(blasts.map(b => Math.round(b.radius))).toEqual([CHARGES.ied.radius]);
    expect(CHARGES.ied.radius).toBeGreaterThan(TUNING.rocketSiege.radius);
    expect([near.alive, far.alive]).toEqual([false, true]);
    expect(splashDamage(VEHICLES.tank, Infinity, 'siege', 'satchel_ied')).toBeGreaterThanOrEqual(VEHICLES.tank.health);
    // Shut again, with nothing to ring.
    r.run(1);
    expect(r.weapons.iedPhone).toBe(0);
  });

  it('is a claim from a thing standing in the world, so a friend\'s mine round a corner still counts', () => {
    for (const s of ['satchel_mine', 'satchel_claymore', 'satchel_shaped', 'satchel_tankmine', 'satchel_ied']) expect(claimClass(s, 'pellet')).toBe('world');
    expect(claimClass('satchel', 'explosive')).toBe('blast');
  });

  it('flies the same model as is in the hand, base down, and spells its front', () => {
    for (const kind of ['plain', ...CHARGE_KINDS] as const) {
      const g = chargeGeometry(kind);
      g.computeBoundingBox();
      expect(-g.boundingBox!.min.y, kind).toBeCloseTo(CHARGE_WORLD[kind].base, 2);
      expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
    }
    expect(strokes('FRONT TOWARD ENEMY').length).toBeGreaterThan(100);
  });
});
