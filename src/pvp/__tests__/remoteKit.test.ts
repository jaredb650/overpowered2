import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { makeConfig } from '../../../server/config';
import { PvpServerWorld } from '../../../server/sim/world';
import {
  C2S_HELLO, C2S_LOADOUT_SET, PVP_PROTOCOL_VERSION, S2C_WEAPON_KIT, WIRE_KIT_MODS,
  decodeS2C, encodeC2S, encodeS2C, weaponToIndex, type S2CWeaponKit,
} from '../../net/pvpWire';
import { PvpSession } from '../client';
import { defaultPvpLoadout, modsFor, PVP_STARTER_WEAPONS } from '../loadout';
import { PvpP2pHost } from '../p2pHost';
import { RemoteKits, remoteMods, weaponKit } from '../remoteKit';

describe('equipped PvP attachments', () => {
  it('gives each legal mod one byte on its own gun, with a three-byte clear', () => {
    expect([...encodeS2C(weaponKit(63))]).toEqual([S2C_WEAPON_KIT, 63, 0]);
    for (const weapon of PVP_STARTER_WEAPONS) {
      const mods = modsFor(weapon);
      const table = WIRE_KIT_MODS[weapon];
      expect(table.length).toBeLessThan(256);
      expect(new Set(table).size).toBe(table.length);
      expect(table).toEqual(expect.arrayContaining(mods));
      const msg: S2CWeaponKit = { op: S2C_WEAPON_KIT, slot: 0, guns: [{ weapon, mods }] };
      const bytes = encodeS2C(msg);
      expect(bytes).toHaveLength(5 + mods.length);
      expect(decodeS2C(bytes)).toEqual(msg);
    }
  });

  it('rejects invalid counts, slots, weapons, indexes and duplicates', () => {
    const smg = weaponToIndex('smg');
    for (const body of [
      [64, 0], [0, 4], [0, 1, weaponToIndex('rocket'), 0], [0, 1, smg, 255], [0, 1, smg, 1, 255],
      [0, 1, smg, 2, 0, 0], [0, 2, smg, 0, smg, 0],
    ]) expect(decodeS2C(new Uint8Array([S2C_WEAPON_KIT, ...body]))).toBeNull();
    expect(() => encodeS2C({ op: S2C_WEAPON_KIT, slot: 0, guns: [{ weapon: 'smg', mods: ['rivetDot'] }] })).toThrow();
  });

  it('holds the latest kit until the first snapshot and discards even a pending kit on leave', () => {
    const kits = new RemoteKits();
    const players = new Map<number, object>();
    const manager = { get: (slot: number) => players.get(slot) ?? null };
    const loadout = defaultPvpLoadout();
    kits.receive(weaponKit(0, loadout), manager);
    kits.receive(weaponKit(1, loadout), manager);
    kits.receive(weaponKit(0, { ...loadout, rifleMods: ['smgLight'] }), manager);
    kits.receive(weaponKit(1), manager);
    players.set(0, {}).set(1, {});
    kits.bind(manager);
    expect(remoteMods(players.get(0)!, 'smg')).toEqual(['smgLight']);
    expect(remoteMods(players.get(1)!, 'smg')).toEqual([]);
    expect(remoteMods(players.get(0)!, 'rocket')).toEqual([]);
    kits.clear(manager);
    expect(remoteMods(players.get(0)!, 'smg')).toEqual([]);
  });

  it('Quick Host catches up a joining session, updates once under protection and clears before reuse', () => {
    const host = new PvpP2pHost({ mapId: 'sandglass', mode: 'tdm', warmupSec: 0 });
    const join = () => host.connectLocal({ name: 'PLAYER' }, { pingIntervalMs: 0 });
    const first = join();
    const kits: S2CWeaponKit[] = [];
    const viewer = new PvpSession({
      link: join(), scene: new Scene(), hud: null,
      onMessage: msg => { if (msg.op === S2C_WEAPON_KIT && msg.slot === first.slot) kits.push(msg); },
    });
    try {
      first.connect();
      for (let i = 0; i < 12; i++) host.tick();
      viewer.connect();
      const player = viewer.players!.get(first.slot)!;
      expect(remoteMods(player, 'smg')).toEqual(defaultPvpLoadout().rifleMods);
      const change = { op: C2S_LOADOUT_SET, preset: 0, loadout: { ...defaultPvpLoadout(), rifleMods: ['smgLight'] } } as const;
      first.send(change);
      first.send(change);
      for (let i = 0; i < 80; i++) host.tick();
      first.send({ ...change, loadout: defaultPvpLoadout() }); // Queued until the next spawn.
      expect(kits).toHaveLength(2);
      expect(remoteMods(player, 'smg')).toEqual(['smgLight']);
      first.close();
      expect(remoteMods(player, 'smg')).toEqual([]);
      const next = join();
      next.connect();
      expect(next.slot).toBe(player.slot);
      next.send({ ...change, loadout: { ...change.loadout, rifleMods: ['suppressor'] } });
      for (let i = 0; i < 12; i++) host.tick();
      expect(remoteMods(player, 'smg')).toEqual(['suppressor']);
    } finally {
      viewer.dispose();
      host.close();
    }
  });

  it('dedicated server advertises the worn loadout on spawn, join and a late first selection, then clears', async () => {
    const world = await PvpServerWorld.create(makeConfig({ mapId: 'sandglass', modeId: 'tdm', modeOptions: { warmupSec: 0 } }));
    const connect = (id: number) => {
      const kits: S2CWeaponKit[] = [];
      world.connect({ id, close() {}, send(bytes) {
        const msg = decodeS2C(bytes);
        if (msg?.op === S2C_WEAPON_KIT && msg.slot === 0) kits.push(msg);
        return true;
      } });
      world.receive(id, encodeC2S({ op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: 'Player ' + id, build: '', password: '', token: '' }));
      return kits;
    };
    try {
      const first = connect(1);
      const player = world.players[0]!;
      world.spawn(player);
      expect(first).toEqual([weaponKit(0, player.loadout)]);
      const viewer = connect(2);
      expect(viewer).toEqual(first);
      const send = (rifleMods: string[]) => world.receive(1, encodeC2S({
        op: C2S_LOADOUT_SET, preset: 0, loadout: { ...defaultPvpLoadout(), rifleMods },
      }));
      send(['smgLight', 'rivetDot']);
      expect(viewer[1]?.guns[0]).toEqual({ weapon: 'smg', mods: ['smgLight'] });
      send(['smgMag']);
      expect(viewer).toHaveLength(2);
      world.spawn(player);
      expect(viewer[2]?.guns[0]).toEqual({ weapon: 'smg', mods: ['smgMag'] });
      world.disconnect(1);
      expect(viewer[3]).toEqual(weaponKit(0));
    } finally {
      await world.close();
    }
  });
});
