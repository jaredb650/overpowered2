import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../core/math';
import { PVP_BUTTON, S2C_SNAPSHOT } from '../../net/pvpWire';
import { HeadlessPhysics } from '../../world/kit/nullKit';
import { PvpMatchAuthority, type PvpWorldQuery } from '../p2pHost';
import { PVP_PLAYER_FLAG as F, type PvpMapLayout } from '../types';

const layout: PvpMapLayout = {
  mapId: 'lane', archetype: 'tactical', recommendedModes: ['tdm'], maxPlayers: 8, vehiclesEnabled: false,
  spawnsA: [{ pos: [0, 0, 0], yaw: 0 }], spawnsB: [{ pos: [0, 0, -24], yaw: Math.PI }],
  spawnsFfa: [], weaponPickups: [], capsules: [],
};

function lane(world?: PvpWorldQuery, human = false) {
  const a = new PvpMatchAuthority({ mapId: 'lane', layout, mode: 'tdm', warmupSec: 0, minPlayers: human ? 2 : 1, random: mulberry32(5), botAimError: 0, world });
  if (human) a.join('HUMAN');
  else a.backfill();
  a.step();
  return a;
}

function duel(world?: PvpWorldQuery) {
  const a = lane(world, true);
  a.step(350);
  const bot = a.players.get(1)!, foe = a.players.get(0)!;
  bot.shieldUntil = foe.shieldUntil = bot.thinkAt = 0;
  a.place(1, [0, 0, 0]);
  a.place(0, [0, 0, -14]);
  return { a, bot, foe };
}

describe('Quick Host bot movement', () => {
  it('goes around a thin wall, steps up, and refuses the drop beyond the platform', async () => {
    const physics = await HeadlessPhysics.create();
    try {
      physics.addStaticBox(0, -0.5, -5, 20, 0.5, 10);
      physics.addStaticBox(0, 1, -3, 2, 1, 0.025);
      physics.addStaticBox(0, 0.2, -12, 20, 0.2, 3);
      let rays = 0;
      const a = lane({ raycast([x, y, z], [dx, dy, dz], limit) {
        rays++;
        return physics.castRay({ x, y, z }, { x: dx, y: dy, z: dz }, limit)?.dist ?? null;
      } });
      const bot = a.view(0)!;
      let passed = false;
      for (let i = 0; i < 150; i++) {
        rays = 0;
        const prev = bot.pos;
        a.step();
        const [x, y, z] = bot.pos;
        expect(rays).toBeLessThanOrEqual(12);
        if (prev[2] > -3 && z <= -3) {
          expect(Math.abs(x)).toBeGreaterThan(2);
          passed = true;
        }
        expect(z).toBeGreaterThanOrEqual(-15);
        expect(y).toBeCloseTo(z < -9 ? 0.4 : 0, 4);
        expect(bot.vel[0]).toBeCloseTo((x - prev[0]) * 30);
      }
      expect(passed).toBe(true);
      expect(bot.pos[2]).toBeLessThan(-10);
    } finally { physics.dispose(); }
  });

  it('escapes a narrow corner after all normal shoulder probes fail', async () => {
    const physics = await HeadlessPhysics.create();
    try {
      physics.addStaticBox(0, -0.5, 0, 25, 0.5, 25);
      for (const z of [-0.37, 0.37]) physics.addStaticBox(0, 1, z, 1.5, 1, 0.1);
      const a = lane({ raycast([x, y, z], [dx, dy, dz], limit) {
        return physics.castRay({ x, y, z }, { x: dx, y: dy, z: dz }, limit)?.dist ?? null;
      } });
      for (let i = 0; i < 100; i++) {
        const prevZ = a.view(0)!.pos[2];
        a.step();
        const [x, , z] = a.view(0)!.pos;
        if (Math.abs(prevZ) < 0.27 && Math.abs(z) >= 0.27) expect(Math.abs(x)).toBeGreaterThan(1.5);
      }
      expect(a.view(0)!.pos[2]).toBeLessThan(-2);
    } finally { physics.dispose(); }
  });

  it('keeps its own floor without geometry, even against a high target', () => {
    const { a, bot } = duel();
    a.place(0, [0, 12, -18]);
    for (let i = 0; i < 25; i++) a.step();
    expect(bot.pos[1]).toBe(0);
    expect(bot.pos[2]).toBeLessThan(-2);
    expect(bot.pitch).toBeGreaterThan(0);
  });
});

describe('Quick Host bot engagement', () => {
  it('reacts, respects both shields, and sends a single firing snapshot per accepted shot', () => {
    const { a, bot, foe } = duel();
    foe.shieldUntil = a.timeMs + 400;
    bot.shieldUntil = a.timeMs + 1500;
    const flashes: number[] = [];
    a.emit = (_, m) => {
      if (m.op === S2C_SNAPSHOT && m.players.find(p => p.slot === bot.slot)!.flags & F.firing) flashes.push(m.tick);
    };
    for (let i = 0; i < 10; i++) a.step();
    expect(bot.target).toBe(-1);
    for (let i = 0; i < 30; i++) a.step();
    expect(bot.target).toBe(foe.slot);
    expect(flashes).toEqual([]);
    bot.nextFire.set(bot.loadout.rifle, a.timeMs + 800); // Host rate limit refuses the trigger.
    for (let i = 0; i < 10; i++) a.step();
    expect(flashes).toEqual([]);
    bot.nextFire.clear();
    a.step();
    expect(bot.buttons & PVP_BUTTON.fire).toBeTruthy();
    expect(bot.nextFire.has(bot.loadout.rifle)).toBe(true);
    expect(foe.damageLog.size).toBe(1);
    a.step();
    expect(flashes).toEqual([a.tick - 1]);
    expect(bot.buttons & PVP_BUTTON.fire).toBe(0);
  });

  it('loses sight immediately, searches only the last visible spot, then resumes patrol', () => {
    let hidden = false;
    const { a, bot } = duel({ raycast: (_o, d, limit) => hidden && limit > 2 ? 1 : d[1] === -1 ? 0.57 : null });
    a.step();
    expect(bot.target).toBe(0);
    expect(bot.shootAt).toBeGreaterThan(a.timeMs + 200);
    hidden = true;
    a.place(0, [8, 0, -15]);
    a.step();
    expect(bot.target).toBe(-1);
    for (let i = 0; i < 30; i++) a.step();
    expect(bot.goal).toEqual([0, 0, -14]);
    for (let i = 0; i < 20; i++) a.step();
    expect(bot.goal).toEqual(layout.spawnsA[0].pos);
    expect(bot.nextFire.size).toBe(0);
  });

  it('cannot track past sight range, and turns before firing a shotgun at a close threat behind it', () => {
    const { a, bot } = duel();
    a.step();
    a.place(0, [0, 0, -90]);
    a.step();
    expect(bot.target).toBe(-1);
    a.place(1, [0, 0, 0]);
    a.place(0, [0, 0, 1.5]);
    bot.thinkAt = 0;
    a.step();
    expect(bot.weaponId).toBe(bot.loadout.shotgun);
    expect(bot.vel[2]).toBeLessThan(0);
    expect(Math.abs(bot.yaw)).toBeLessThan(0.25);
    for (let i = 0; i < 6; i++) a.step();
    expect(bot.nextFire.size).toBe(0);
    for (let i = 0; i < 17; i++) a.step();
    expect(bot.nextFire.has(bot.loadout.shotgun)).toBe(true);
  });
});
