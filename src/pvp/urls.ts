/**
 * ARBITRATION (PVP): the page addresses a match is reached by. A map cannot be swapped under a running world
 * (contracts/select.ts), so joining a server, hosting a quick match and following a server to its next map are each a page
 * load, and the address is the only thing that crosses it:
 *
 *   ?pvp=1                                           the game's menu, opened on the server browser
 *   ?server=wss://host[&name=CALLSIGN][&team=1|2]    join that server. With no `?map`, or the wrong one, the page asks the
 *                                                    server which map it is on (`/info`) and loads that one first
 *   ?map=<map>&server=...                            the server's map is already the page's: straight into the match
 *   ?map=<map>&pvp_room=<code>                      join a friend's Quick Host, following it if its map has changed
 *   ?map=<map>&pvp_quickhost=1&mode=<mode>&max=<2..8>&bots=<n>&mutators=<a,b>&name=CALLSIGN
 *                                                    a Quick Host in this browser on that map. `bots=0`: none; `bots=1`:
 *                                                    fill the empty seats (the host page's switch); more: that many
 *
 * Pure: no three.js and no DOM, so the tests and the server's tools can read it.
 */
import type { PvpModeId, PvpMutatorId, PvpTeam } from './types';

/** Every key PVP reads off the address. None of them rides along when the menu moves to another contract (`contractSearch`). */
export const PVP_URL_KEYS = ['pvp', 'server', 'pvp_quickhost', 'pvp_room', 'mode', 'max', 'bots', 'mutators', 'name', 'team', 'password'] as const;

const MODES: readonly PvpModeId[] = ['tdm', 'ffa', 'cp5', 'attack_defend', 'conquest', 'koth', 'ctf', 'demolish'];
const MUTATORS: readonly PvpMutatorId[] = ['instagib', 'air_superiority', 'no_streaks', 'pure_killstreaks', 'bot_backfill'];
/** Seats a Quick Host has (src/pvp/p2pHost.ts): one browser runs the match. */
export const PVP_QUICK_HOST_SEATS = 8;
export const PVP_NAME_FALLBACK = 'CONTRACTOR';

export const isPvpModeId = (id: unknown): id is PvpModeId => (MODES as readonly unknown[]).includes(id);
export const isPvpMutatorId = (id: unknown): id is PvpMutatorId => (MUTATORS as readonly unknown[]).includes(id);

/** What the address asks of PVP. All of it is as typed: nothing here says the server or the map exists. */
export interface PvpRequest {
  /** `?pvp=1`: open the server browser. */
  browser: boolean;
  /** `?server=`: a `ws://` or `wss://` address to join, or null. */
  server: string | null;
  /** `?pvp_quickhost=1`: run a Quick Host on this page's map. */
  quickHost: boolean;
  /** Guest invite, or a Quick Host reopening its room after a map vote. */
  room: string | null;
  /** The map named by `?map=`, or null. */
  map: string | null;
  mode: PvpModeId;
  /** Seats, 2 to 8, for a Quick Host. */
  maxPlayers: number;
  /** Bots a Quick Host fills empty seats with, 0 to one fewer than its seats. They leave as people join. */
  bots: number;
  mutators: PvpMutatorId[];
  name: string;
  /** The side asked for, or null for whichever is smaller. */
  team: PvpTeam | null;
  password: string;
  /** Any of the ways in was asked for. */
  wanted: boolean;
}

/** A callsign as the scoreboard can show it: one line, at most 16 long, capitals. */
export function cleanPvpName(raw: string | null | undefined): string {
  const name = (raw ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16).trim();
  return name || PVP_NAME_FALLBACK;
}

/**
 * A server address as a WebSocket address, or null if it is not one. An invite link's `https://` (a tunnel prints one)
 * becomes `wss://`; a bare `host:port` is taken as `ws://` on the same machine or network.
 */
export function normalizePvpServer(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `ws://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  const scheme = url.protocol === 'https:' ? 'wss:' : url.protocol === 'http:' ? 'ws:' : url.protocol;
  if ((scheme !== 'ws:' && scheme !== 'wss:') || !url.hostname) return null;
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
  return `${scheme}//${url.host}${path}`;
}

/** Where a server answers plain questions (`/info`, `/health`): the same host over http or https. Null if the address is not one. */
export function pvpServerHttpBase(server: string): string | null {
  const ws = normalizePvpServer(server);
  if (!ws) return null;
  return ws.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
}

/** Reads the address. Anything missing or out of range takes its default. */
export function parsePvpRequest(search: string | URLSearchParams): PvpRequest {
  const q = typeof search === 'string' ? new URLSearchParams(search) : search;
  const on = (key: string): boolean => { const v = q.get(key); return v !== null && v !== '0' && v !== 'false'; };
  const int = (key: string, fallback: number, lo: number, hi: number): number => {
    const n = Number(q.get(key));
    return q.get(key) !== null && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
  };
  const server = normalizePvpServer(q.get('server'));
  const quickHost = on('pvp_quickhost');
  const code = q.get('pvp_room');
  const room = !server && code && /^[a-f0-9]{32}$/.test(code) ? code : null;
  const mode = q.get('mode');
  const team = q.get('team');
  const mutators = [...new Set((q.get('mutators') ?? '').split(',').map(s => s.trim()).filter(isPvpMutatorId))];
  const maxPlayers = int('max', PVP_QUICK_HOST_SEATS, 2, PVP_QUICK_HOST_SEATS);
  // `bots=1` is the host page's switch: fill every empty seat. A larger number is that many bots. The bot_backfill mutator
  // with no number says the same as the switch.
  const asked = int('bots', mutators.includes('bot_backfill') ? 1 : 0, 0, PVP_QUICK_HOST_SEATS);
  const bots = asked === 0 ? 0 : asked === 1 ? maxPlayers - 1 : Math.min(asked, maxPlayers - 1);
  if (bots > 0 && !mutators.includes('bot_backfill')) mutators.push('bot_backfill');
  return {
    browser: on('pvp'),
    server,
    quickHost,
    room,
    map: q.get('map'),
    mode: isPvpModeId(mode) ? mode : 'tdm',
    maxPlayers,
    bots,
    mutators,
    name: cleanPvpName(q.get('name')),
    team: team === '1' ? 1 : team === '2' ? 2 : null,
    password: q.get('password') ?? '',
    wanted: on('pvp') || server !== null || quickHost || room !== null,
  };
}

/** The address with every PVP key taken off, and `map`, `autostart` and `deploy` with them: what is left is the dev flags. */
function carried(from: string): URLSearchParams {
  const next = new URLSearchParams(from);
  for (const key of PVP_URL_KEYS) next.delete(key);
  for (const key of ['map', 'contract', 'autostart', 'deploy', 'custom', 'starter', 'join']) next.delete(key);
  return next;
}

export interface PvpJoinTarget {
  server: string;
  /** The map the server is on, if it is known. Unset: the page asks the server first. */
  mapId?: string | null;
  name?: string;
  team?: PvpTeam | null;
  password?: string;
}

/** The address that joins a server: `?map=<map>&server=<url>&name=<callsign>&team=<team>`. Dev flags of `from` ride along. */
export function pvpJoinSearch(target: PvpJoinTarget, from = ''): string {
  const next = carried(from);
  if (target.mapId) next.set('map', target.mapId);
  next.set('server', normalizePvpServer(target.server) ?? target.server);
  next.set('name', cleanPvpName(target.name));
  if (target.team === 1 || target.team === 2) next.set('team', String(target.team));
  if (target.password) next.set('password', target.password);
  return `?${next.toString()}`;
}

export interface PvpQuickHostTarget {
  mapId: string;
  room?: string | null;
  mode: PvpModeId;
  maxPlayers: number;
  /** Fill the empty seats with bots. */
  bots: boolean | number;
  mutators?: readonly PvpMutatorId[];
  name?: string;
}

/** The address that hosts a quick match: `?map=<map>&pvp_quickhost=1&mode=<mode>&max=<n>&bots=<0|1>&mutators=<csv>&name=<callsign>`. */
export function pvpQuickHostSearch(target: PvpQuickHostTarget, from = ''): string {
  const next = carried(from);
  next.set('map', target.mapId);
  next.set('pvp_quickhost', '1');
  if (target.room) next.set('pvp_room', target.room);
  next.set('mode', target.mode);
  next.set('max', String(Math.min(PVP_QUICK_HOST_SEATS, Math.max(2, Math.round(target.maxPlayers)))));
  next.set('bots', String(typeof target.bots === 'number' ? Math.max(0, Math.round(target.bots)) : target.bots ? 1 : 0));
  const mutators = (target.mutators ?? []).filter(isPvpMutatorId);
  if (mutators.length > 0) next.set('mutators', mutators.join(','));
  next.set('name', cleanPvpName(target.name));
  return `?${next.toString()}`;
}

/** Start from an empty query. Only the map, room and explicit loopback test setting cross to another player. */
export function pvpInviteUrl(href: string, mapId: string, room: string): URL {
  const page = new URL(href);
  const invite = new URL(page.origin + page.pathname);
  invite.searchParams.set('map', mapId);
  invite.searchParams.set('pvp_room', room);
  if (page.searchParams.get('net') === 'loop') invite.searchParams.set('net', 'loop');
  return invite;
}

/** The address of the server browser. */
export function pvpBrowserSearch(from = ''): string {
  const next = carried(from);
  next.set('pvp', '1');
  return `?${next.toString()}`;
}

/** The address with PVP taken off it: the game's own menu on this page's map. */
export function pvpLeaveSearch(from = ''): string {
  const next = carried(from);
  const rest = next.toString();
  return rest ? `?${rest}` : '';
}
