import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { Enemy } from '../../enemies/Enemy';
import { Outpost } from '../../enemies/outpost';
import { GameHost } from '../host';
import type { CampaignHud } from '../hud';
import { OUTPOST } from '../missions/outpost';
import { MissionRunner } from '../runner';
import { FakeHost } from '../testkit';
import { confineDefender } from './encounters';

function fixture() {
  const fake = new FakeHost();
  const alive: Enemy[] = [];
  const withdraw = vi.fn((e: Enemy) => alive.splice(alive.indexOf(e), 1));
  const enemies = { alive, withdraw };
  const hud = { follow: vi.fn(() => vi.fn()) };
  const ctx = { enemies, hud, events: fake.bus, time: { elapsed: 0, realDt: 0 } } as unknown as Ctx;
  const host = new GameHost(ctx, {} as CampaignHud);
  const run = new MissionRunner(OUTPOST, fake);
  host.runner = run;
  return { host, run, fake, alive, withdraw, hud, ctx };
}

describe('Outpost defenders required to advance', () => {
  it('keeps early crew spills inside both road barriers and releases the bounds on pool reuse', () => {
    const e = new Enemy();
    for (const side of [-1, 1]) {
      e.position.set(side * 111, 1, 34);
      confineDefender(e, side === 1 ? 'soft.first' : 'soft.second');
      expect(e.combatBounds!.containsPoint(e.position)).toBe(true);
      expect(e.position.x * side).toBeGreaterThan(100);
      expect(e.groundSampleAt.x).toBe(e.position.x);
      expect(e.combatBounds!.containsPoint(new Vector3(side * 94, 0, -20))).toBe(false);
      expect(e.combatBounds!.containsPoint(new Vector3(0, 0, 6))).toBe(false);
      e.reset();
      expect(e.combatBounds).toBeNull();
    }
    confineDefender(e, 'soft.tower');
    expect(e.combatBounds).toBeNull();
  });

  it('keeps panic, knockback and the last step of a leap on the playable side of room exits', () => {
    const o = Object.create(Outpost.prototype) as Outpost;
    const e = new Enemy();
    confineDefender(e, 'mess.east');
    expect(o.blocksRoomEntry(e, 22, -71)).toBe(true);
    expect(o.blocksRoomEntry(e, 24, -43)).toBe(true);
    expect(o.blocksRoomEntry(e, 24, -49)).toBe(false);
    confineDefender(e, 'plate.round');
    expect(o.blocksRoomEntry(e, 9, -36)).toBe(true);
    expect(o.blocksRoomEntry(e, 20, -42)).toBe(false);
    expect(o.blocksRoomEntry(e, 44, -37)).toBe(false);
  });

  it('allows recovery, then retires a lost last defender once without awarding a kill', () => {
    const { run, host, alive, withdraw, hud } = fixture();
    run.start('mess');
    for (const tag of ['mess.floor', 'mess.west', 'mess.east']) {
      while (run.left(tag) > (tag === 'mess.east' ? 1 : 0)) run.unitGone(tag, true, 'smg');
    }
    const e = new Enemy();
    e.uid = 42;
    e.position.set(35, 0, -57);
    alive.push(e);
    host.enlist(e, 'mess.east');
    const kills = vi.spyOn(run, 'noteKill');
    const tick = (dt: number) => { run.update(dt); host.update(dt); };
    tick(60);
    expect(run.beat?.id).toBe('mess');
    expect(hud.follow).toHaveBeenCalledTimes(1);
    e.position.y = -6;
    tick(0.1);
    e.position.y = 0;
    tick(2);
    e.position.y = -6;
    tick(2);
    expect(withdraw).not.toHaveBeenCalled();
    tick(3.1);
    tick(0.1);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(kills).not.toHaveBeenCalled();
    expect(run.beat?.id).toBe('armoury');
    expect(hud.follow.mock.results[0]!.value).toHaveBeenCalledTimes(1);
  });

  it('restocks only the empty ammo stations through a long fight', () => {
    const { host, ctx } = fixture();
    const pickups: { kind: string; position: Vector3; active: boolean }[] = [];
    const placePickup = (kind: string, p: Vector3) => pickups.push({ kind, position: p.clone(), active: true });
    Object.assign(ctx, { progression: { pickups, placePickup } });
    for (let i = 0; i < 100; i++) {
      host.drop('ammo', OUTPOST.marks.wreckAmmo!);
      host.drop('ammo', OUTPOST.marks.apronAmmoEast!);
    }
    expect(pickups).toHaveLength(2);
    pickups[0]!.active = false;
    host.drop('ammo', OUTPOST.marks.wreckAmmo!);
    expect(pickups).toHaveLength(3);
  });

  it('remembers a release before a delayed squad gets its first spawn slot', () => {
    const { host, ctx, fake } = fixture();
    const lieStill = vi.fn();
    const enemies = {
      alive: [], outpost: { hostile: 0, squads: [{ lieStill }], formSquad: vi.fn() },
      spawn: () => {
        const enemy = new Enemy();
        fake.bus.emit('enemy:spawned', { enemy });
        expect(enemy.combatBounds).toBeTruthy();
        return enemy;
      },
    };
    Object.assign(ctx, { enemies, world: { nav: { nearest: () => false, groundHeight: () => NaN } } });
    host.squad({ do: 'squad', tag: 'mess.west', men: ['trooper'], at: 'messWest', orders: 'ambush' }, OUTPOST.marks.messWest!);
    host.release('mess.west');
    host.update(0.1);
    expect(enemies.outpost.formSquad).toHaveBeenCalledOnce();
    expect(lieStill).not.toHaveBeenCalled();
  });
});
