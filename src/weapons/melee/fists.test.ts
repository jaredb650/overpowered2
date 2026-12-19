import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Player } from '../../player/Player';
import { makeRange, type Range } from '../testkit';
import { PUNCHES } from './data';

describe('bare hands', () => {
  let r: Range;

  beforeEach(async () => {
    r = await makeRange();
    r.weapons.setLoadout(['fists']);
    r.run(0.25);
  });

  it('offers fists first on 5 outside PvP and never drops them', () => {
    for (const kit of [['smg'], ['smg', 'sword', 'greatsword']] as const) {
      r.weapons.setLoadout(kit);
      r.tap('weapon5');
      r.run(0.45);
      expect(r.weapons.current).toBe('fists');
      expect(r.weapons.part('fists', true)).toBeNull();
    }
    r.tap('weapon5');
    r.run(0.45);
    expect(r.weapons.current).toBe('sword');
    r.weapons.setLoadout([]);
    expect(r.weapons.current).toBe('fists');
  });

  it('leaves key 5 for the katana in PvP', () => {
    r.ctx.pvp = { active: true } as NonNullable<typeof r.ctx.pvp>;
    r.weapons.setLoadout(['smg', 'sword']);
    expect(r.weapons.owned.has('fists')).toBe(false);
    r.tap('weapon5');
    r.run(0.45);
    expect(r.weapons.current).toBe('sword');
  });

  it.each([
    [null, 'up'], ['left', 'left'], ['right', 'right'], ['forward', 'overhead'], ['back', 'thrust'],
  ] as const)('a tap jabs, holding %s loads the %s punch and waits for release', (key, load) => {
    const target = r.enemies.add(0, -1.15);
    const swing = vi.spyOn(r.ctx.viewmodel, 'swing');
    if (key) r.input.simulate(key, true);
    r.tap('fire');
    expect(swing.mock.calls[0]![0]).toBe('light1');
    expect(target.hits).toHaveLength(0);
    expect(r.record.sounds).toContain('fist_swing');
    expect(r.record.sounds).not.toContain('fist_hit');
    r.run(0.25);
    expect(r.record.sounds.filter(id => id === 'fist_hit')).toHaveLength(1);
    expect(target.hits[0]).toMatchObject({ source: 'fists', type: 'melee', amount: 18, severMult: 0 });
    r.input.simulate('fire', true);
    r.run(0.3);
    expect(r.weapons.loading).toBe(true);
    expect(target.hits).toHaveLength(1);
    if (key) r.input.simulate(key, false);
    r.input.simulate('fire', false);
    r.run(0.04);
    expect(swing.mock.calls[1]![0]).toBe(PUNCHES[load].move);
    expect(target.hits).toHaveLength(1);
    r.run(0.5);
    expect(target.hits).toHaveLength(2);
    expect(r.record.sounds.filter(id => id === 'fist_heavy')).toHaveLength(1);
    expect(target.hits[1]!.amount).toBeCloseTo(18 * PUNCHES[load].mult);
  });

  it('jabs left on buffered taps and after a pause, playing only air on misses', () => {
    const swing = vi.spyOn(r.ctx.viewmodel, 'swing');
    r.tap('fire');
    r.run(0.07);
    r.tap('fire');
    r.run(0.6);
    r.tap('fire');
    r.run(0.24);
    expect(swing.mock.calls.map(([move]) => move)).toEqual(['light1', 'light1', 'light1']);
    expect(r.record.sounds.filter(id => id.startsWith('fist_'))).toEqual(Array(3).fill('fist_swing'));
  });

  it.each(['armor', 'machine', 'wall'])('plays one hard impact on %s without a body hit', material => {
    if (material === 'wall') r.wall(-1, 0.15);
    else Object.assign(r.enemies.add(0, -1.15), material === 'armor' ? { armor: 1 } : { machine: true });
    r.tap('fire');
    r.run(0.3);
    expect(r.record.sounds.filter(id => id.startsWith('fist_'))).toEqual([
      'fist_swing', material === 'wall' ? 'fist_wall' : 'fist_plate',
    ]);
  });

  it.each(['left', 'right'] as const)('reserves the %s hook kick for the first collision in a crowd', side => {
    const kick = vi.spyOn(r.ctx.camera, 'kick');
    const fov = vi.spyOn(r.ctx.camera, 'fovPunch');
    const swing = PUNCHES[side];
    const hook = () => {
      r.input.simulate(side, true);
      r.input.simulate('fire', true);
      r.run(0.25);
      r.input.simulate('fire', false);
      r.run(0.45);
    };
    hook();
    expect(kick.mock.calls).toEqual([swing.lean]);
    expect(fov).not.toHaveBeenCalled();
    kick.mockClear();
    const targets = [r.enemies.add(-0.12, -1), r.enemies.add(0.12, -1)];
    hook();
    for (const target of targets) expect(target.hits).toHaveLength(1);
    expect(kick.mock.calls).toEqual([swing.lean, swing.kick]);
    expect(Math.sign(swing.kick[1])).toBe(side === 'left' ? -1 : 1);
    expect(fov.mock.calls).toEqual([[2.8, 0.14]]);
  });

  it('buffers a second jab in recovery and clears a held punch on switch', () => {
    const target = r.enemies.add(0, -1.15);
    r.tap('fire');
    r.run(0.07);
    r.tap('fire');
    r.run(0.52);
    expect(target.hits).toHaveLength(2);
    r.input.simulate('fire', true);
    r.run(0.3);
    r.weapons.setLoadout(['smg']);
    r.input.simulate('fire', false);
    r.tap('weapon5');
    r.run(0.8);
    expect(target.hits).toHaveLength(2);
  });

  it('keeps a tapped parry briefly, then drops it and can time another from guard', () => {
    const from = new THREE.Vector3(0, 0, -1);
    r.tap('aim');
    r.run(0.05);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.parrying).toBe(true);
    r.run(0.2);
    expect(r.weapons.parryMelee(from)).toBe(false);
    r.input.simulate('aim', true);
    r.run(0.3);
    expect(r.weapons.parrying).toBe(false);
    r.tap('fire');
    expect(r.weapons.parrying).toBe(true);
    expect(r.weapons.parryMelee(from)).toBe(true);
    expect(r.weapons.parrying).toBe(false);
  });

  it('parries a frontal melee hit once, guards subsequent blows, and passes bullets, blasts and attacks from behind', () => {
    const player = new Player(r.ctx);
    const attacker = r.enemies.add(0, -1.4);
    const daze = vi.spyOn(r.enemies, 'afflict');
    const incoming = new THREE.Vector3(0, 0, 1);
    const max = player.health;
    r.input.simulate('aim', true);
    r.run(0.06);
    expect(r.weapons.parrying).toBe(true);
    expect(r.weapons.guard(incoming)).toBe('none');
    const blow = { type: 'melee', amount: 5, source: 'husk', from: attacker.position } as const;
    player.takeDamage(blow);
    expect(daze).toHaveBeenCalledWith(attacker, 'daze', expect.any(Number));
    expect(r.weapons.parrying).toBe(false);
    r.run(0.4);
    expect(r.weapons.guarding).toBe(true);
    player.takeDamage(blow);
    player.takeDamage({ ...blow, type: 'slash' });
    player.takeDamage({ ...blow, type: 'contact' });
    expect(player.health).toBe(max);
    expect(daze).toHaveBeenCalledTimes(1);
    player.takeDamage({ ...blow, type: 'bullet' });
    player.takeDamage({ ...blow, type: 'explosive' });
    player.takeDamage({ ...blow, from: new THREE.Vector3(0, 0, 1) });
    expect(player.health).toBe(max - 15);
    r.input.simulate('aim', false);
    r.run(0.05);
    player.takeDamage(blow);
    expect(player.health).toBe(max - 20);
  });
});
