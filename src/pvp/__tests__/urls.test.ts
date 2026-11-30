/** ARBITRATION (PVP): the page addresses a match is reached by (src/pvp/urls.ts), and that they leave the game's own alone. */
import { describe, expect, it } from 'vitest';
import { contractSearch, isMapId, pickContract } from '../../contracts/select';
import { PVP_MAP_IDS } from '../mapLayouts';
import {
  PVP_URL_KEYS, cleanPvpName, normalizePvpServer, parsePvpRequest, pvpBrowserSearch, pvpJoinSearch, pvpLeaveSearch, pvpQuickHostSearch, pvpServerHttpBase,
} from '../urls';

describe('PVP page addresses', () => {
  it('reads what the address asks for, and nothing from an address that asks for nothing', () => {
    expect(parsePvpRequest('')).toMatchObject({ wanted: false, browser: false, server: null, quickHost: false, map: null, mode: 'tdm', team: null });
    expect(parsePvpRequest('?contract=outpost&map=killhouse&dev=1')).toMatchObject({ wanted: false, map: 'killhouse' });
    expect(parsePvpRequest('?pvp=1')).toMatchObject({ wanted: true, browser: true, server: null, quickHost: false });
    expect(parsePvpRequest('?pvp=0')).toMatchObject({ wanted: false, browser: false });
    const join = parsePvpRequest('?map=sandglass&server=wss%3A%2F%2Fplay.example.com%2F&name=%20kestrel%20one%20&team=2&password=hunter2');
    expect(join).toMatchObject({ wanted: true, server: 'wss://play.example.com', map: 'sandglass', name: 'kestrel one', team: 2, password: 'hunter2', quickHost: false });
    // A tunnel's https link, a bare host and port, and things that are not addresses at all.
    expect(normalizePvpServer('https://abc.trycloudflare.com/')).toBe('wss://abc.trycloudflare.com');
    expect(normalizePvpServer('192.168.1.20:7777')).toBe('ws://192.168.1.20:7777');
    expect(normalizePvpServer('ws://127.0.0.1:7777/')).toBe('ws://127.0.0.1:7777');
    for (const bad of ['', '   ', 'not a url', 'ftp://example.com', 'javascript:alert(1)']) expect(normalizePvpServer(bad)).toBeNull();
    expect(parsePvpRequest('?server=ftp://nope')).toMatchObject({ server: null, wanted: false });
    expect(pvpServerHttpBase('wss://play.example.com')).toBe('https://play.example.com');
    expect(pvpServerHttpBase('ws://127.0.0.1:7777')).toBe('http://127.0.0.1:7777');
    expect(cleanPvpName(null)).toBe('CONTRACTOR');
    expect(cleanPvpName('a'.repeat(40))).toHaveLength(16);
  });

  it('reads a quick host: the mode, the seats, the bots and the mutators, each kept in range', () => {
    const host = parsePvpRequest('?map=spindle&pvp_quickhost=1&mode=ctf&max=6&bots=1&mutators=pure_killstreaks,warp_speed,instagib&name=HOST');
    expect(host).toMatchObject({ wanted: true, quickHost: true, map: 'spindle', mode: 'ctf', maxPlayers: 6, name: 'HOST' });
    // `bots=1` is the host page's switch: every empty seat. It is the bot_backfill mutator, and an unknown mutator is dropped.
    expect(host.bots).toBe(5);
    expect(host.mutators).toEqual(['pure_killstreaks', 'instagib', 'bot_backfill']);
    expect(parsePvpRequest('?pvp_quickhost=1&bots=3&max=8')).toMatchObject({ bots: 3, maxPlayers: 8, mutators: ['bot_backfill'] });
    expect(parsePvpRequest('?pvp_quickhost=1&bots=0')).toMatchObject({ bots: 0, mutators: [] });
    expect(parsePvpRequest('?pvp_quickhost=1&mutators=bot_backfill&max=4')).toMatchObject({ bots: 3, maxPlayers: 4 });
    expect(parsePvpRequest('?pvp_quickhost=1&mode=slowmo&max=99&bots=99')).toMatchObject({ mode: 'tdm', maxPlayers: 8, bots: 7 });
  });

  it('builds the addresses Join, Launch and the browser go to, keeping the dev flags and dropping the old page\'s game', () => {
    const from = '?contract=crucible&map=killhouse&autostart=1&deploy=1&dev=1&unlock=1&pvp=1';
    expect(pvpJoinSearch({ server: 'ws://127.0.0.1:7777', mapId: 'sandglass', name: 'KESTREL', team: 2 }, from))
      .toBe('?dev=1&unlock=1&map=sandglass&server=ws%3A%2F%2F127.0.0.1%3A7777&name=KESTREL&team=2');
    // The server's map is not known: no map on the address, and the page that loads asks the server.
    expect(pvpJoinSearch({ server: 'wss://play.example.com', name: 'KESTREL' }, '')).toBe('?server=wss%3A%2F%2Fplay.example.com&name=KESTREL');
    expect(pvpQuickHostSearch({ mapId: 'faultline', mode: 'conquest', maxPlayers: 8, bots: true, mutators: ['bot_backfill', 'instagib'], name: 'HOST' }, from))
      .toBe('?dev=1&unlock=1&map=faultline&pvp_quickhost=1&mode=conquest&max=8&bots=1&mutators=bot_backfill%2Cinstagib&name=HOST');
    expect(pvpQuickHostSearch({ mapId: 'abattoir', mode: 'ffa', maxPlayers: 40, bots: false }, '')).toBe('?map=abattoir&pvp_quickhost=1&mode=ffa&max=8&bots=0&name=CONTRACTOR');
    expect(pvpBrowserSearch('?map=sandglass&server=ws%3A%2F%2Fx&name=A&dev=1')).toBe('?dev=1&pvp=1');
    expect(pvpLeaveSearch('?pvp=1')).toBe('');
    expect(pvpLeaveSearch('?pvp=1&dev=1')).toBe('?dev=1');
    // What is built reads back as what was meant.
    const back = parsePvpRequest(pvpQuickHostSearch({ mapId: 'frontline', mode: 'conquest', maxPlayers: 8, bots: true, mutators: ['pure_killstreaks'], name: 'HOST' }));
    expect(back).toMatchObject({ quickHost: true, map: 'frontline', mode: 'conquest', maxPlayers: 8, bots: 7, mutators: ['pure_killstreaks', 'bot_backfill'], name: 'HOST' });
  });

  it('leaves the game\'s own selection alone: ?contract and ?map pick as before, and no PVP key follows the menu to another contract', () => {
    // Every PVP map is a map this build can load, and each of the six new ones picks itself.
    for (const id of ['sandglass', 'abattoir', 'spindle', 'skyline_pvp', 'faultline', 'frontline']) {
      expect(isMapId(id)).toBe(true);
      expect(pickContract(null, id).map).toBe(id);
      // No contract plays there: the default lends the page its menu, unranked, so nothing sets a record.
      expect(pickContract(null, id).ranked).toBe(false);
    }
    for (const id of PVP_MAP_IDS) expect(isMapId(id), id).toBe(true);
    expect(isMapId('atlantis')).toBe(false);
    expect(isMapId(null)).toBe(false);
    // The old pages still pick what they always did.
    const own = pickContract('outpost', null);
    expect([own.def.id, own.map, own.ranked]).toEqual(['outpost', own.def.map, true]);
    expect(pickContract(null, 'killhouse').map).toBe('killhouse');
    expect(pickContract(null, 'nowhere').map).toBe(pickContract(null, null).map);
    // Moving from a PVP page to a contract: the dev flags come along, the server and the hosted match do not.
    const next = new URLSearchParams(contractSearch('crucible', '?map=sandglass&server=ws%3A%2F%2Fx&name=A&team=2&pvp_quickhost=1&mode=ctf&max=8&bots=1&mutators=instagib&pvp=1&password=p&dev=1'));
    for (const key of PVP_URL_KEYS) expect(next.has(key), key).toBe(false);
    expect([next.get('contract'), next.get('dev'), next.get('deploy'), next.has('map')]).toEqual(['crucible', '1', '1', false]);
  });
});
