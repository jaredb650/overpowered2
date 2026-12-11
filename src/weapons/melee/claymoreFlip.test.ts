import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRange, type Range } from '../testkit';
import { BloodCoat } from '../viewmodels/blood';
import { Rig } from '../viewmodels/rig';
import { CLAYMORE_FLIP } from './claymoreFlip';

describe('Claymore reload key', () => {
  let r: Range;
  let rig: Rig;
  const f = CLAYMORE_FLIP;

  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    r.weapons.give('greatsword');
    r.weapons.switchTo('greatsword');
    r.run(0.5);
    // Exercise the real animation clock and coats without initializing WebGL.
    rig = new Rig();
    rig['ctx'] = r.ctx;
    for (const id of ['sword', 'greatsword']) {
      const coat = new BloodCoat();
      coat.add(0, 0, -1, 0.8, 0, 0.5, () => 0.5);
      rig['coats'].set(id, coat);
    }
    r.ctx.viewmodel = rig;
    r.record.sounds.length = 0;
  });

  it('casts blood once at the snap and never starts an attack or reload', () => {
    const enemy = r.enemies.add(0, -1.5);
    const fired = vi.fn();
    r.ctx.events.on('weapon:fired', fired);
    r.tap('reload');
    expect(rig.a.swing).toBe('claymoreFlip');
    expect(r.weapons.reloading).toBe(false);
    rig['stepTimers'](f.seconds * (f.clean - 0.01));
    expect(rig.weaponBlood('greatsword')).toBeCloseTo(0.8);
    r.tap('reload');
    rig['stepTimers'](f.seconds * 0.04);
    expect(rig.weaponBlood('greatsword')).toBe(0);
    expect(rig.weaponBlood('sword')).toBeCloseTo(0.8);
    rig['stepTimers'](f.seconds * 0.6);
    r.run(1);
    expect(rig.a.swing).toBeNull();
    expect(r.record.sounds.filter(id => id === 'blood_drip')).toHaveLength(1);
    expect(enemy.hits).toHaveLength(0);
    expect(fired).not.toHaveBeenCalled();
    expect(r.weapons.guarding).toBe(false);
    expect(r.player.velocity.length()).toBe(0);
  });

  it('also flips a clean blade, without manufacturing blood', () => {
    rig.clearWeaponBlood('greatsword');
    r.tap('reload');
    rig['stepTimers'](1.1);
    expect(r.record.sounds).toContain('claymore_swing_light');
    expect(r.record.sounds).not.toContain('blood_drip');
    expect(rig.a.swing).toBeNull();
  });

  it.each(['fire', 'aim'] as const)('gives way to %s before the snap, leaving the coat intact', action => {
    r.tap('reload');
    rig['stepTimers'](0.26);
    r.tap(action);
    expect(rig.a.swing).toBe(action === 'fire' ? 'light1' : 'parryWhiff');
    rig['stepTimers'](0.5);
    expect(rig.weaponBlood('greatsword')).toBeCloseTo(0.8);
    expect(r.record.sounds).not.toContain('blood_drip');
  });

  it('queues after impact and leaves the next swing in the chain available', () => {
    r.tap('fire');
    r.run(0.2);
    r.tap('reload');
    expect(rig.a.swing).toBe('light1');
    r.run(0.26);
    expect(rig.a.swing).toBe('claymoreFlip');
    r.tap('fire');
    expect(rig.a.swing).toBe('light2');
  });

  it('cannot replace a charged attack or a guard', () => {
    r.input.simulate('fire', true);
    r.run(0.3);
    r.tap('reload');
    expect(rig.a.swing).toBe('load');
    r.input.simulate('aim', true);
    r.run(0.35);
    r.tap('reload');
    expect(r.weapons.guarding).toBe(true);
    expect(rig.a.swing).toBe('windup');
  });
});
