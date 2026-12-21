import { afterEach, describe, expect, it, vi } from 'vitest';
import { contractSearch } from '../../contracts/select';
import { Hub } from '../../net/fakeHub';
import { openLoopRoom } from '../../net/loopback';
import { S2C_VOTE_STATE, type S2CVoteState } from '../../net/pvpWire';
import { PvpSession } from '../client';
import { inviteGuest, QuickHostInvite } from '../invite';
import * as transport from '../p2pHost';
import { PvpP2pHost } from '../p2pHost';
import { parsePvpRequest, pvpBrowserSearch, pvpInviteUrl, pvpQuickHostSearch } from '../urls';

const code = '0123456789abcdef'.repeat(2);
const mapId = 'killhouse';
const mode = 'tdm';
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Quick Host invites', () => {
  it('shares only the map and room, keeps loopback explicit and strips the room on exit', () => {
    const from = 'https://host:pw@example.com/game/play/?pvp_quickhost=1&name=Host&password=private&dev=1&join=other&autostart=1&netsim=bad&token=test';
    const invite = pvpInviteUrl(from + '#private', mapId, code);
    expect(invite.href).toBe(`https://example.com/game/play/?map=killhouse&pvp_room=${code}`);
    expect(parsePvpRequest(invite.search)).toMatchObject({ wanted: true, quickHost: false, room: code, map: mapId, password: '' });
    expect(pvpInviteUrl(from + '&net=loop', mapId, code).href).toBe(invite.href + '&net=loop');
    expect(pvpBrowserSearch(invite.search)).toBe('?pvp=1');
    expect(contractSearch('crucible', invite.search)).not.toContain('pvp_room');
    expect(parsePvpRequest('?pvp_room=bad')).toMatchObject({ wanted: false, room: null });
    expect(parsePvpRequest(invite.search + '&server=wss://example.com').room).toBeNull();
  });

  it('stays offline until asked, reuses one link and lets the host select it if copying fails', async () => {
    const hub = new Hub();
    const room = hub.open(code, code, 'host');
    const open = vi.spyOn(transport, 'openQuickHostRoom').mockResolvedValue(room);
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('blocked'));
    const modal = vi.fn();
    const select = vi.fn();
    const input = { dataset: {}, select, setAttribute: vi.fn(), value: '' };
    const dialog = { append: vi.fn(), showModal: vi.fn(), remove: vi.fn(), onclose: () => {} };
    vi.stubGlobal('document', {
      createElement: (tag: string) => tag === 'input' ? input : tag === 'dialog' ? dialog : { dataset: {}, setAttribute: vi.fn(), remove: vi.fn() },
      body: { append: vi.fn() },
    });
    vi.stubGlobal('location', { href: 'https://example.com/play/?pvp_quickhost=1&password=private' });
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const host = new PvpP2pHost({ mapId, mode });
    const invite = new QuickHostInvite(host, modal, null);
    try {
      expect(open).not.toHaveBeenCalled();
      await invite.copy();
      expect(writeText).toHaveBeenCalledWith(`https://example.com/play/?map=killhouse&pvp_room=${invite.code}`);
      expect(modal).not.toHaveBeenCalled();
      await invite.copy();
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(invite.code);
      expect(input.value).toBe(writeText.mock.calls[0][0]);
      expect(select).toHaveBeenCalled();
      expect(modal).toHaveBeenCalledWith(true, false);
      dialog.onclose();
      expect(modal).toHaveBeenLastCalledWith(false, true);
    } finally {
      invite.dispose();
      host.close();
    }
    expect(room.closed).toBe(true);
  });

  it('lets two guests meet before the host on real loopback, then gives each a bot seat and returns it on quit', async () => {
    const roomId = crypto.randomUUID();
    const open = (self: string) => openLoopRoom(roomId, roomId, { self, locks: null });
    const host = new PvpP2pHost({ mapId, mode, maxPlayers: 3, minPlayers: 3 });
    const local = host.connectLocal({ name: 'Host' }, { pingIntervalMs: 0 });
    local.connect();
    const failed = vi.fn();
    const a = open('a');
    const b = open('b');
    const peer = vi.fn();
    a.onPeerJoin(peer);
    const first = inviteGuest(code, 'Alpha', failed, async () => a);
    const second = inviteGuest(code, 'Bravo', failed, async () => b);
    try {
      first.connect();
      second.connect();
      await vi.waitFor(() => expect(peer).toHaveBeenCalledWith('b'));
      expect(first.ready || second.ready).toBe(false);
      expect(host.authority.bots).toBe(2);
      host.attachRoom(open('host'));
      await vi.waitFor(() => expect(first.ready && second.ready).toBe(true));
      expect(new Set([local.slot, first.slot, second.slot]).size).toBe(3);
      expect(host.authority.bots).toBe(0);
      first.close();
      await vi.waitFor(() => expect(host.authority.bots).toBe(1));
      expect(second.ready).toBe(true);
      expect(failed).not.toHaveBeenCalled();
    } finally {
      first.close();
      second.close();
      host.close();
    }
  });

  it('follows the guest’s winning vote, carrying the same room through both page loads', async () => {
    const hub = new Hub();
    const hostChanged = vi.fn();
    const host = new PvpP2pHost({ mapId, mode, warmupSec: 0, onMapChange: hostChanged });
    host.attachRoom(hub.open(code, code, 'host'));
    const link = inviteGuest(code, 'Friend', vi.fn(), async () => hub.open(code, code, 'guest'));
    const guestChanged = vi.fn();
    const votes: S2CVoteState[] = [];
    const guest = new PvpSession({ link, hud: null, bridge: { onMapChange: guestChanged },
      onMessage: msg => { if (msg.op === S2C_VOTE_STATE && msg.open) votes.push(msg); } });
    try {
      guest.connect();
      await Promise.resolve();
      hub.flush();
      expect(guest.ready).toBe(true);
      host.authority.scoreA = host.authority.scoreLimit;
      host.tick();
      hub.flush();
      const vote = votes[0];
      expect(vote.options[1].mapId).not.toBe(mapId);
      expect(guest.vote(vote.vote, 1)).toBe(true);
      hub.flush();
      host.tick(15_001);
      hub.flush();
      const next = vote.options[1];
      expect(hostChanged).toHaveBeenCalledWith(next.mapId, next.mode);
      expect(guestChanged).toHaveBeenLastCalledWith(next.mapId, next.mode, expect.anything());
      const from = '?net=loop&dev=1';
      const hostSearch = pvpQuickHostSearch({ ...next, room: code, maxPlayers: 4, bots: true }, from);
      const guestSearch = pvpInviteUrl('http://localhost/play/' + from, guest.mapId, code).search;
      expect(parsePvpRequest(hostSearch)).toMatchObject({ room: code, map: guest.mapId, quickHost: true });
      expect(parsePvpRequest(guestSearch)).toMatchObject({ room: code, map: guest.mapId, quickHost: false });
      expect(guestSearch).toContain('net=loop');
    } finally {
      guest.dispose();
      host.close();
    }
  });

  it('closes a refused guest immediately and cleans up a severed connection', async () => {
    vi.useFakeTimers();
    const hub = new Hub();
    const host = new PvpP2pHost({ mapId, mode, maxPlayers: 2 });
    host.connectLocal({ name: 'Host' }, { pingIntervalMs: 0 }).connect();
    host.attachRoom(hub.open(code, code, 'host'));
    const failed = vi.fn();
    const guest = hub.open(code, code, 'a');
    const full = hub.open(code, code, 'b');
    inviteGuest(code, 'Alpha', failed, async () => guest).connect();
    await Promise.resolve();
    hub.flush();
    inviteGuest(code, 'Bravo', failed, async () => full).connect();
    await Promise.resolve();
    hub.flush();
    expect(failed).toHaveBeenCalledWith('Every seat is taken.', false);
    expect(full.closed).toBe(true);
    hub.sever('host', 'a');
    hub.flush();
    vi.advanceTimersByTime(500);
    expect(failed).toHaveBeenLastCalledWith('Lost contact with the host.', true);
    expect(guest.closed).toBe(true);
    host.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves a host that falls silent without a peer-leave event', async () => {
    vi.useFakeTimers();
    const hub = new Hub();
    const host = new PvpP2pHost({ mapId, mode });
    host.attachRoom(hub.open(code, code, 'host'));
    const failed = vi.fn();
    const room = hub.open(code, code, 'guest');
    const link = inviteGuest(code, 'Guest', failed, async () => room);
    link.connect();
    await Promise.resolve();
    hub.flush();
    expect(link.ready).toBe(true);
    hub.mute('host', 'guest');
    vi.advanceTimersByTime(15_000);
    hub.flush();
    expect(failed).toHaveBeenCalledWith('Lost contact with the host.', true);
    expect(room.closed).toBe(true);
    expect(host.authority.humans).toBe(0);
    host.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out a missing host and leaves a late room after cancellation', async () => {
    vi.useFakeTimers();
    const hub = new Hub();
    const failed = vi.fn();
    const room = hub.open(code, code, 'guest');
    inviteGuest(code, 'Guest', failed, async () => room).connect();
    await Promise.resolve();
    vi.advanceTimersByTime(30_000);
    expect(room.closed).toBe(true);
    expect(failed).toHaveBeenCalledWith(expect.stringContaining('No host'), false);
    const late = hub.open(code, code, 'late');
    const link = inviteGuest(code, 'Late', failed, async () => late);
    link.connect();
    link.close();
    await Promise.resolve();
    expect(late.closed).toBe(true);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
