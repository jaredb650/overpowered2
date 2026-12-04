/**
 * ARBITRATION (PVP): the server browser (docs/proposals/pvp.md sections 8.2 and 9). Where a player picks a callsign, finds
 * or names a server, and joins; or hosts a quick match for friends; or reads how to run a dedicated server.
 *
 *   new PvpBrowserScreen(container).show({ onConnect, onQuickHost, onOpenLoadout, onBack })
 *
 * Three pages:
 *   Servers           every server it knows of, asked over HTTP (`GET /info`) for what it is running and timed for its
 *                     ping: the public list (`GET /servers` on the Worker, tools/turn-worker/worker.js, if an address
 *                     for it is set), a server on this machine, the player's favourites and the last few joined, and the
 *                     one an invite link names. Over it, Direct Connect: paste any ws://, wss:// or https:// address.
 *   Quick host        a match hosted from this browser for up to 8: map, mode, players, three mutators, launch.
 *   Dedicated server  the two commands that start a server for up to 32, to copy.
 *
 * A server that does not answer `/info` stays on the list and can still be joined: the probe is plain HTTP, and a proxy
 * or a browser rule can block it where the WebSocket itself would get through.
 *
 * The lookups (`probeServer`, `fetchDirectory`, `resolveServerInput`, ...) are plain functions at the top, so the tests
 * use them with a fake `fetch`. DOM only: no three.js. Styles are src/ui/css/pvp.css, every class `pvp-`. `fetch`, timers
 * and `performance.now()` are right here: this is a menu at the network's edge, not gameplay.
 */
import { TURN_URL } from '../../net/turn';
import { normalizeServerUrl, parseServerUrlFromLocation } from '../../net/wsRoom';
import { loadLoadout } from '../../pvp/loadout';
import type { PvpModeId, PvpMutatorId, PvpTeam } from '../../pvp/types';
import { div, h, span, type Kid } from '../dom';
import { button, fill, loadoutSummary, mark } from './pvpLoadout';
import '../css/pvp.css';

// ---------------------------------------------------------------------------------------------
// Maps and modes, as the browser names them
// ---------------------------------------------------------------------------------------------

export type PvpArchetype = 'tactical' | 'parkour' | 'combined_arms';

export interface PvpBrowserMap {
  id: string;
  name: string;
  archetype: PvpArchetype;
  /** Built for PVP, or one of the game's own maps with a PVP overlay. */
  built: 'new' | 'classic';
  /** Players it is built for. */
  players: string;
  blurb: string;
  /** The modes it is laid out for, the best first. */
  modes: readonly PvpModeId[];
}

/** Every map a match can be hosted on (pvp.md section 7), by theatre. */
export const PVP_BROWSER_MAPS: readonly PvpBrowserMap[] = [
  { id: 'sandglass', name: 'Docket 2', archetype: 'tactical', built: 'new', players: '8 to 16', blurb: 'Three lanes, two sites, thin walls at Mid.', modes: ['demolish', 'tdm', 'cp5', 'koth'] },
  { id: 'abattoir', name: 'The Abattoir', archetype: 'tactical', built: 'new', players: '4 to 12', blurb: 'A courtyard, a pit and four breach rooms.', modes: ['tdm', 'ffa', 'koth', 'demolish'] },
  { id: 'killhouse', name: 'Kill House', archetype: 'tactical', built: 'classic', players: '4 to 12', blurb: 'Close quarters with no pause.', modes: ['ffa', 'tdm', 'koth'] },
  { id: 'office', name: 'Office', archetype: 'tactical', built: 'classic', players: '6 to 16', blurb: 'Floors of desks. Roofed: no air streaks.', modes: ['tdm', 'koth', 'demolish'] },
  { id: 'bank', name: 'Bank', archetype: 'tactical', built: 'classic', players: '8 to 16', blurb: 'Atrium, skylight and vault.', modes: ['attack_defend', 'tdm'] },
  { id: 'spindle', name: 'The Spindle', archetype: 'parkour', built: 'new', players: '8 to 20', blurb: 'A cooling tower: four decks, 55 m of wall run.', modes: ['ffa', 'tdm', 'koth', 'ctf'] },
  { id: 'skyline_pvp', name: 'Tithe Towers', archetype: 'parkour', built: 'new', players: '8 to 20', blurb: 'Twin roofs, three bridges, a long drop.', modes: ['tdm', 'ctf', 'koth', 'ffa'] },
  { id: 'rooftop', name: 'Rooftop', archetype: 'parkour', built: 'classic', players: '4 to 12', blurb: 'Vertical and open to the sky.', modes: ['ffa', 'tdm', 'koth'] },
  { id: 'crucible', name: 'Crucible', archetype: 'parkour', built: 'classic', players: '8 to 16', blurb: 'The ring road, the core pads, the foundry pit.', modes: ['ffa', 'tdm', 'koth', 'cp5'] },
  { id: 'faultline', name: 'Salt Fault', archetype: 'combined_arms', built: 'new', players: '12 to 24', blurb: 'A canyon, two citadels, tunnels for those on foot.', modes: ['ctf', 'conquest', 'cp5', 'tdm'] },
  { id: 'frontline', name: 'Iron Front', archetype: 'combined_arms', built: 'new', players: '16 to 32', blurb: 'Seven facilities, runways, a foundry of Frames.', modes: ['conquest', 'attack_defend'] },
  { id: 'badlands', name: 'Badlands', archetype: 'combined_arms', built: 'classic', players: '12 to 24', blurb: 'Open desert, ground vehicles.', modes: ['conquest', 'ctf', 'tdm'] },
  { id: 'endless_war', name: 'Endless War', archetype: 'combined_arms', built: 'classic', players: '16 to 32', blurb: 'The whole warfront.', modes: ['conquest'] },
  { id: 'holdfast', name: 'Holdfast', archetype: 'combined_arms', built: 'classic', players: '12 to 24', blurb: 'A fortress, a siege, Frames.', modes: ['attack_defend'] },
  { id: 'dogfight', name: 'Dogfight', archetype: 'combined_arms', built: 'classic', players: '4 to 16', blurb: 'Jets only.', modes: ['tdm', 'ffa'] },
];

export const PVP_ARCHETYPES: readonly { id: PvpArchetype; label: string }[] = [
  { id: 'tactical', label: 'Infantry' },
  { id: 'parkour', label: 'Parkour' },
  { id: 'combined_arms', label: 'Combined arms' },
];

export interface PvpModeInfo {
  id: PvpModeId;
  /** The badge: TDM, 5-CP. */
  short: string;
  name: string;
  /** The Council's name for it. */
  council: string;
  blurb: string;
}

export const PVP_MODES: readonly PvpModeInfo[] = [
  { id: 'tdm', short: 'TDM', name: 'Team Deathmatch', council: 'Dispute Resolution', blurb: 'Two sides. The first to the kill limit wins.' },
  { id: 'ffa', short: 'FFA', name: 'Free For All', council: 'Open Contract', blurb: 'Every contractor for themselves.' },
  { id: 'cp5', short: '5-CP', name: '5 Control Points', council: 'Hostile Takeover', blurb: 'A chain of five points. Take them all.' },
  { id: 'attack_defend', short: 'A/D', name: 'Attack / Defend', council: 'Foreclosure', blurb: 'Push through the sectors, then swap sides.' },
  { id: 'conquest', short: 'CONQ', name: 'Lattice Conquest', council: 'Total Liquidation', blurb: 'Hold facilities to bleed the other side’s tickets.' },
  { id: 'koth', short: 'KOTH', name: 'King of the Hill', council: 'Priority Claim', blurb: 'One zone. Hold it for 180 s.' },
  { id: 'ctf', short: 'CTF', name: 'Capture the Flag', council: 'Asset Recovery', blurb: 'Bring their flag home three times.' },
  { id: 'demolish', short: 'DEMO', name: 'Demolish', council: 'Summary Judgment', blurb: 'One life a round. Plant the charge or stop it.' },
];

const MODE_BY_ID = new Map<string, PvpModeInfo>(PVP_MODES.map(m => [m.id, m]));
const MAP_BY_ID = new Map<string, PvpBrowserMap>(PVP_BROWSER_MAPS.map(m => [m.id, m]));
export const isPvpMode = (id: unknown): id is PvpModeId => typeof id === 'string' && MODE_BY_ID.has(id);
export const pvpMapName = (id: string): string => MAP_BY_ID.get(id)?.name ?? id;

const MUTATOR_LABEL: Readonly<Record<string, string>> = {
  instagib: 'Instagib', air_superiority: 'Air superiority', no_streaks: 'No streaks', pure_killstreaks: 'Pure killstreaks', bot_backfill: 'Bots',
};

/** The most a match hosted from a browser seats. */
export const PVP_QUICK_HOST_MAX = 8;
export const PVP_TEAM_CHOICES: readonly { team: PvpTeam; label: string }[] = [
  { team: 0, label: 'Auto' }, { team: 1, label: 'Syndicate' }, { team: 2, label: 'Directorate' },
];

/** The two ways to start a dedicated server, as the page gives them to copy. */
export const PVP_DEDICATED_COMMANDS = {
  tunnel: 'npm run server -- --map frontline --mode conquest --tunnel',
  docker: 'docker compose -f server/docker-compose.yml up',
} as const;

// ---------------------------------------------------------------------------------------------
// Storage: the callsign, favourites, the last few servers joined
// ---------------------------------------------------------------------------------------------

export const PVP_CALLSIGN_KEY = 'op2_pvp_callsign';
export const PVP_FAVORITES_KEY = 'op2_pvp_favorites';
export const PVP_RECENT_KEY = 'op2_pvp_recent';
export const PVP_CALLSIGN_MAX = 16;
export const PVP_DEFAULT_CALLSIGN = 'CONTRACTOR';
/** A dedicated server started on this machine with its defaults (server/docker-compose.yml). */
export const PVP_LOCAL_SERVER = 'ws://127.0.0.1:8080';
const RECENT_MAX = 6;
const FAVORITES_MAX = 32;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const browserStore = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};
const storeOf = (s: Store | null | undefined): Store | null => (s === undefined ? browserStore() : s);

/** A name a scoreboard can show: one line, no control characters, at most 16 long. Empty becomes the default. */
export function cleanCallsign(raw: unknown): string {
  if (typeof raw !== 'string') return PVP_DEFAULT_CALLSIGN;
  const name = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, PVP_CALLSIGN_MAX).trim();
  return name || PVP_DEFAULT_CALLSIGN;
}

export function loadCallsign(s?: Store | null): string {
  try {
    return cleanCallsign(storeOf(s)?.getItem(PVP_CALLSIGN_KEY));
  } catch {
    return PVP_DEFAULT_CALLSIGN;
  }
}

export function saveCallsign(name: string, s?: Store | null): string {
  const clean = cleanCallsign(name);
  try {
    storeOf(s)?.setItem(PVP_CALLSIGN_KEY, clean);
  } catch { /* storage is full or blocked: the name lasts until the page closes */ }
  return clean;
}

function loadUrls(key: string, max: number, s?: Store | null): string[] {
  try {
    const raw: unknown = JSON.parse(storeOf(s)?.getItem(key) ?? '[]');
    if (!Array.isArray(raw)) return [];
    const urls = raw.map(u => (typeof u === 'string' ? normalizeServerUrl(u) : null)).filter((u): u is string => !!u);
    return [...new Set(urls)].slice(0, max);
  } catch {
    return [];
  }
}

function saveUrls(key: string, urls: readonly string[], max: number, s?: Store | null): void {
  try {
    storeOf(s)?.setItem(key, JSON.stringify([...new Set(urls)].slice(0, max)));
  } catch { /* storage is full or blocked */ }
}

export const loadFavorites = (s?: Store | null): string[] => loadUrls(PVP_FAVORITES_KEY, FAVORITES_MAX, s);
export const loadRecent = (s?: Store | null): string[] => loadUrls(PVP_RECENT_KEY, RECENT_MAX, s);

// ---------------------------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------------------------

/**
 * What a player pasted, as a server's WebSocket address, or null. Takes a ws:// or wss:// address, the https:// address a
 * tunnel prints, a bare host, and a whole invite link (the page's address with `?server=` in it).
 */
export function resolveServerInput(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  if (/[?&]server=/.test(text)) {
    try {
      const inner = new URL(text).searchParams.get('server');
      if (inner) return normalizeServerUrl(inner);
    } catch { /* not a link: read it as an address */ }
  }
  return normalizeServerUrl(text);
}

/** The HTTP address a server answers `/info` and `/health` under: ws:// is http://, wss:// is https://. Ends in a slash. */
export function httpBaseFor(serverUrl: string): string | null {
  const ws = normalizeServerUrl(serverUrl);
  if (!ws) return null;
  const url = new URL(ws);
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  url.search = '';
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.toString();
}

/** The link that opens the game on this server: the page's own address with `?server=`. */
export function inviteLinkFor(serverUrl: string, pageUrl?: string): string {
  const page = pageUrl ?? (typeof location === 'undefined' ? 'https://jaredb650.github.io/overpowered2/' : `${location.origin}${location.pathname}`);
  return `${page.split(/[?#]/)[0]}?server=${encodeURIComponent(serverUrl)}`;
}

/** The server list's address: what the caller gave, a build's VITE_PVP_DIRECTORY_URL, else the TURN Worker's, which serves both. */
export function directoryUrlFor(given?: string | null): string {
  if (given !== undefined && given !== null) return given.trim();
  return ((import.meta.env?.VITE_PVP_DIRECTORY_URL as string | undefined) || TURN_URL || '').trim();
}

// ---------------------------------------------------------------------------------------------
// Asking servers what they are running
// ---------------------------------------------------------------------------------------------

/** What a server says of itself, as far as the table needs it. Read leniently: an older or newer server may say less or more. */
export interface PvpServerListing {
  name: string;
  mapId: string;
  /** Null: it named a mode this build does not know. */
  mode: PvpModeId | null;
  players: number;
  maxPlayers: number;
  bots: number;
  /** 0: not said. */
  tickRate: number;
  passworded: boolean;
  vehiclesEnabled: boolean;
  mutators: string[];
  build: string;
}

const count = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, max) : '');

/**
 * A server's `/info` answer, or one entry of the Worker's list, made safe to show. Null if it is not a game server's
 * answer at all (no map and no mode). Both spellings are read: `mode` (a server) and `modeId` (the list).
 */
export function parseServerInfo(raw: unknown): PvpServerListing | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const mapId = text(r.mapId ?? r.map, 32);
  const modeRaw = r.mode ?? r.modeId;
  if (!mapId && !isPvpMode(modeRaw)) return null;
  const mutators = Array.isArray(r.mutators) ? r.mutators.map(m => text(m, 24)).filter(Boolean).slice(0, 8) : [];
  return {
    name: text(r.name, 48) || 'Arbitration server',
    mapId,
    mode: isPvpMode(modeRaw) ? modeRaw : null,
    players: count(r.players, 255),
    maxPlayers: count(r.maxPlayers, 255),
    bots: count(r.bots, 255),
    tickRate: count(r.tickRate, 240),
    passworded: r.passworded === true,
    vehiclesEnabled: r.vehiclesEnabled === true || MAP_BY_ID.get(mapId)?.archetype === 'combined_arms',
    mutators,
    build: text(r.build ?? r.version, 40),
  };
}

export type PvpProbe = { ok: true; info: PvpServerListing; pingMs: number } | { ok: false; error: string };

export interface ProbeEnv {
  fetch?: typeof fetch;
  /** Milliseconds, for the ping. Default `performance.now()`. */
  now?: () => number;
  /** A server that has not answered in this long is given up on. Default 3500. */
  timeoutMs?: number;
}

/**
 * Asks one server what it is running (`GET /info`) and times it. The first request also opens the connection, so the ping
 * is taken from a second one on the same connection (`GET /health`): one round trip, as the game will see it. Never throws.
 */
export async function probeServer(serverUrl: string, env: ProbeEnv = {}): Promise<PvpProbe> {
  const base = httpBaseFor(serverUrl);
  const fetcher = env.fetch ?? globalThis.fetch?.bind(globalThis);
  if (!base) return { ok: false, error: 'Not a server address' };
  if (!fetcher) return { ok: false, error: 'This browser cannot ask' };
  const now = env.now ?? (() => performance.now());
  const timed = async (path: string): Promise<{ ms: number; body: unknown }> => {
    const stop = typeof AbortController === 'undefined' ? null : new AbortController();
    const timer = setTimeout(() => stop?.abort(), env.timeoutMs ?? 3500);
    const from = now();
    try {
      const answer = await fetcher(`${base}${path}`, { cache: 'no-store', signal: stop?.signal });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      const body: unknown = await answer.json();
      return { ms: now() - from, body };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    const first = await timed('info');
    const info = parseServerInfo(first.body);
    if (!info) return { ok: false, error: 'Not an Arbitration server' };
    let ping = first.ms;
    try {
      ping = Math.min(ping, (await timed('health')).ms);
    } catch { /* an old server with no /health: the first timing stands */ }
    return { ok: true, info, pingMs: Math.max(1, Math.round(ping)) };
  } catch {
    return { ok: false, error: 'No answer' };
  }
}

/** The public list (`GET <directory>/servers`): each server's address and what it last said. Empty if there is none or it is down. */
export async function fetchDirectory(directoryUrl: string, env: ProbeEnv = {}): Promise<{ url: string; info: PvpServerListing }[]> {
  const fetcher = env.fetch ?? globalThis.fetch?.bind(globalThis);
  if (!directoryUrl || !fetcher) return [];
  const stop = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = setTimeout(() => stop?.abort(), env.timeoutMs ?? 3500);
  try {
    const answer = await fetcher(`${directoryUrl.replace(/\/+$/, '')}/servers`, { cache: 'no-store', signal: stop?.signal });
    if (!answer.ok) return [];
    const body = (await answer.json()) as { servers?: unknown } | null;
    const list = Array.isArray(body?.servers) ? body.servers : [];
    const out: { url: string; info: PvpServerListing }[] = [];
    for (const entry of list.slice(0, 200) as unknown[]) {
      const url = normalizeServerUrl((entry as { url?: unknown } | null)?.url as string | undefined);
      const info = parseServerInfo(entry);
      if (url && info && !out.some(o => o.url === url)) out.push({ url, info });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------------------------
// The table's rows
// ---------------------------------------------------------------------------------------------

export type PvpServerSource = 'directory' | 'local' | 'favorite' | 'recent' | 'invite' | 'direct';

export interface PvpServerRow {
  url: string;
  source: PvpServerSource;
  favorite: boolean;
  /** asking: a probe is out. online: it answered. listed: on the public list, its own answer not in yet. offline: no answer. */
  state: 'asking' | 'online' | 'listed' | 'offline';
  info: PvpServerListing | null;
  pingMs: number | null;
  error: string;
}

export interface PvpServerFilter {
  archetype: PvpArchetype | 'all';
  mode: PvpModeId | 'all';
  search: string;
}

const SOURCE_LABEL: Readonly<Record<PvpServerSource, string>> = {
  directory: 'Public', local: 'This machine', favorite: 'Favourite', recent: 'Recent', invite: 'Invite', direct: 'Direct',
};

/** The theatre a row belongs to: its map's, or combined arms for an unknown map with vehicles on. */
export function rowArchetype(row: PvpServerRow): PvpArchetype | null {
  if (!row.info) return null;
  return MAP_BY_ID.get(row.info.mapId)?.archetype ?? (row.info.vehiclesEnabled ? 'combined_arms' : null);
}

/**
 * The rows a filter leaves, best first: servers that answered, then those still being asked, then the silent; favourites
 * ahead of the rest; fuller ahead of emptier; nearer ahead of further. A server that has said nothing yet passes only a
 * filter that asks nothing of its map or mode.
 */
export function filterServers(rows: readonly PvpServerRow[], filter: PvpServerFilter): PvpServerRow[] {
  const needle = filter.search.trim().toLowerCase();
  const rank = (r: PvpServerRow): number => (r.state === 'online' ? 0 : r.state === 'offline' ? 2 : 1);
  return rows.filter(r => {
    if (filter.archetype !== 'all' && rowArchetype(r) !== filter.archetype) return false;
    if (filter.mode !== 'all' && r.info?.mode !== filter.mode) return false;
    if (!needle) return true;
    const hay = [r.url, r.info?.name, r.info?.mapId, r.info ? pvpMapName(r.info.mapId) : '', r.info?.mode, r.info?.mode ? MODE_BY_ID.get(r.info.mode)?.name : ''];
    return hay.some(s => !!s && s.toLowerCase().includes(needle));
  }).sort((a, b) =>
    rank(a) - rank(b) || Number(b.favorite) - Number(a.favorite) || (b.info?.players ?? 0) - (a.info?.players ?? 0)
    || (a.pingMs ?? 9999) - (b.pingMs ?? 9999) || a.url.localeCompare(b.url));
}

// ---------------------------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------------------------

export interface PvpQuickHostOptions {
  mapId: string;
  modeId: PvpModeId;
  /** 2 to 8. */
  maxPlayers: number;
  playerName: string;
  botBackfill: boolean;
  pureKillstreaks: boolean;
  instagib: boolean;
  /** The three toggles as the server names them. */
  mutators: PvpMutatorId[];
}

/** What the Quick host page has picked. */
export interface PvpHostSettings {
  mapId: string;
  modeId: PvpModeId;
  maxPlayers: number;
  botBackfill: boolean;
  pureKillstreaks: boolean;
  instagib: boolean;
}

export type PvpBrowserTab = 'servers' | 'host' | 'dedicated';

export interface PvpBrowserShowOptions {
  /** Join this server. `preferredTeam` is left out when the player asked for no side. */
  onConnect(serverUrl: string, playerName: string, preferredTeam?: PvpTeam): void;
  onQuickHost(opts: PvpQuickHostOptions): void;
  onOpenLoadout(): void;
  onBack(): void;
  tab?: PvpBrowserTab;
  /** The public list's address (the Worker). Default: `directoryUrlFor()`. Empty: no public list. */
  directoryUrl?: string;
  /** The server this client is on now, if any: its invite link is offered. */
  connectedUrl?: string | null;
  /** An address to open Direct Connect on. Default: the page address's `?server=`. */
  serverUrl?: string | null;
  /** The page address invite links are built on. Default: this page's. */
  pageUrl?: string;
  /** False: ask no server until Refresh is pressed. */
  autoRefresh?: boolean;
  fetch?: typeof fetch;
  now?: () => number;
  storage?: Store | null;
  /** Puts text on the clipboard. Default: the browser's. */
  copy?: (text: string) => void | Promise<void>;
}

const HOST_SIZES = [2, 4, 6, 8] as const;

export class PvpBrowserScreen {
  readonly el: HTMLElement;
  private opts: PvpBrowserShowOptions | null = null;
  private shown = false;
  private tab: PvpBrowserTab = 'servers';
  private rows: PvpServerRow[] = [];
  private filter: PvpServerFilter = { archetype: 'all', mode: 'all', search: '' };
  private favorites: string[] = [];
  private team: PvpTeam = 0;
  private refreshing = false;
  /** Goes up with every refresh, so an answer to an older one is dropped. */
  private round = 0;
  private direct: { url: string | null; note: string; bad: boolean } = { url: null, note: '', bad: false };
  private copied = '';
  private host: PvpHostSettings = { mapId: 'killhouse', modeId: 'tdm', maxPlayers: PVP_QUICK_HOST_MAX, botBackfill: true, pureKillstreaks: false, instagib: false };
  private note = '';

  private readonly tabs = div('pvp-tabs');
  private readonly id = div('pvp-br-id');
  private readonly main = div('pvp-br-main');
  private readonly foot = span('pvp-foot-note');
  private readonly callsign = h('input', 'pvp-input pvp-callsign');
  private readonly server = h('input', 'pvp-input pvp-server');
  private readonly search = h('input', 'pvp-input pvp-search');
  private readonly loadoutLink = div('pvp-loadout-slot');
  private readonly teamBox = div('pvp-seg pvp-teams');
  private readonly directBox = div('pvp-direct-out');
  private readonly directBar: HTMLElement;
  private readonly archetypeBox = div('pvp-seg');
  private readonly modeBox = div('pvp-seg');
  private readonly refreshBtn: HTMLButtonElement;
  private readonly filterBox: HTMLElement;
  /** The page `main` holds now. The Servers page is put in once and then filled in place: it has fields in it. */
  private drawn: PvpBrowserTab | null = null;
  private readonly table = div('pvp-table');
  private readonly count = span('pvp-count');
  private readonly onKey = (e: KeyboardEvent): void => this.key(e);

  constructor(private readonly container: HTMLElement) {
    const field = (el: HTMLInputElement, name: string, label: string, placeholder: string, max: number): void => {
      el.type = 'text';
      el.maxLength = max;
      el.spellcheck = false;
      el.placeholder = placeholder;
      mark(el, { 'data-field': name, 'aria-label': label, autocomplete: 'off' });
    };
    field(this.callsign, 'callsign', 'Callsign', PVP_DEFAULT_CALLSIGN, PVP_CALLSIGN_MAX);
    field(this.server, 'server', 'Server address', 'wss://, ws:// or the https:// address a tunnel prints', 200);
    field(this.search, 'search', 'Search servers', 'Search name, map or mode', 48);
    this.callsign.addEventListener('change', () => this.setCallsign(this.callsign.value));
    this.server.addEventListener('input', () => this.typedServer());
    this.search.addEventListener('input', () => this.setSearch(this.search.value));
    // Built once. A field that is taken out of the page and put back loses the cursor, so nothing here is ever rebuilt
    // around `server` or `search`: the parts beside them are refilled in place.
    this.directBar = div(
      'pvp-direct',
      span('pvp-h', 'Direct connect'),
      this.server,
      mark(button('pvp-btn', () => void this.probeDirect(), 'Probe'), { 'data-action': 'probe' }),
      mark(button('pvp-btn pvp-btn--hot', () => this.connectDirect(), 'Connect'), { 'data-action': 'connect' }),
      this.directBox,
    );
    this.refreshBtn = mark(button('pvp-btn', () => void this.refresh(), 'Refresh'), { 'data-action': 'refresh' });
    this.filterBox = div('pvp-filters', mark(this.archetypeBox, { 'data-filter': 'archetype' }), mark(this.modeBox, { 'data-filter': 'mode' }), this.search, this.count, this.refreshBtn);
    this.el = div(
      'pvp-root pvp-br',
      div(
        'pvp-head',
        div('pvp-head-id', span('pvp-form', 'Form 19-B · Section 19: Jurisdictional Dispute Resolution'), span('pvp-title', 'Arbitration')),
        this.tabs,
        div('pvp-head-actions', mark(button('pvp-btn pvp-back', () => this.back(), 'Back [Esc]'), { 'data-action': 'back' })),
      ),
      this.id,
      this.main,
      div('pvp-foot', this.foot, span('pvp-foot-legal', 'Two contractors, one site, one fee. The Office will hear the matter now.')),
    );
    mark(this.el, { role: 'dialog', 'aria-label': 'Arbitration server browser' });
    fill(
      this.id,
      h('label', 'pvp-field', span('pvp-field-k', 'Callsign'), this.callsign),
      div('pvp-field', span('pvp-field-k', 'Side'), this.teamBox),
      this.loadoutLink,
    );
    this.el.style.display = 'none';
    this.container.append(this.el);
  }

  get visible(): boolean {
    return this.shown;
  }

  /** The servers on the table now, filtered and in order. */
  get servers(): PvpServerRow[] {
    return filterServers(this.rows, this.filter);
  }

  get playerName(): string {
    return cleanCallsign(this.callsign.value);
  }

  show(opts: PvpBrowserShowOptions): void {
    this.opts = opts;
    this.tab = opts.tab ?? 'servers';
    this.favorites = loadFavorites(opts.storage);
    this.callsign.value = loadCallsign(opts.storage);
    this.copied = '';
    this.note = '';
    const named = opts.serverUrl !== undefined ? resolveServerInput(opts.serverUrl) : parseServerUrlFromLocation();
    this.server.value = named ?? opts.connectedUrl ?? '';
    this.direct = { url: resolveServerInput(this.server.value), note: named ? 'From your invite link.' : '', bad: false };
    this.seedRows(named);
    this.el.style.display = '';
    if (!this.shown) globalThis.addEventListener?.('keydown', this.onKey as EventListener, true);
    this.shown = true;
    this.render();
    if (opts.autoRefresh !== false) void this.refresh();
  }

  hide(): void {
    if (this.shown) globalThis.removeEventListener?.('keydown', this.onKey as EventListener, true);
    this.shown = false;
    // Answers still on their way belong to a page that has gone.
    this.round++;
    this.refreshing = false;
    this.el.style.display = 'none';
  }

  destroy(): void {
    this.hide();
    this.opts = null;
    this.el.remove();
  }

  /** The loadout button's summary, read again: call it after the loadout screen closes. */
  refreshLoadout(): void {
    const l = loadLoadout(this.opts?.storage);
    const sum = loadoutSummary(l);
    const cell = (key: string, value: string, id: string): HTMLElement => mark(span('pvp-kit', span('pvp-kit-k', key), span('pvp-kit-v', value)), { 'data-kit': id });
    const b = button(
      'pvp-loadout-link', () => this.opts?.onOpenLoadout(),
      span('pvp-loadout-h', span('pvp-loadout-t', 'Loadout'), span('pvp-loadout-name', l.name)),
      cell('Rifle', sum.rifle, 'rifle'), cell('Shotgun', sum.shotgun, 'shotgun'), cell('Pistol', sum.pistol, 'pistol'), cell('Brain chip', sum.brainChip, 'brainChip'),
      span('pvp-loadout-go', 'Edit'),
    );
    fill(this.loadoutLink, mark(b, { 'data-action': 'loadout', title: 'Open the loadout form' }));
  }

  // ---- what the player can do; public so a test can do it without the mouse ----

  selectTab(tab: PvpBrowserTab): void {
    this.tab = tab;
    this.render();
  }

  setCallsign(name: string): void {
    this.callsign.value = saveCallsign(name, this.opts?.storage);
  }

  setTeam(team: PvpTeam): void {
    this.team = team;
    this.renderTeams();
  }

  setFilter(filter: Partial<PvpServerFilter>): void {
    this.filter = { ...this.filter, ...filter };
    this.renderFilters();
    this.renderTable();
  }

  setSearch(text: string): void {
    this.filter = { ...this.filter, search: text };
    // The field being typed in is not redrawn.
    this.renderTable();
  }

  toggleFavorite(url: string): void {
    const on = this.favorites.includes(url);
    this.favorites = on ? this.favorites.filter(u => u !== url) : [url, ...this.favorites];
    saveUrls(PVP_FAVORITES_KEY, this.favorites, FAVORITES_MAX, this.opts?.storage);
    for (const r of this.rows) if (r.url === url) r.favorite = !on;
    this.say(on ? 'Removed from your favourites.' : 'Kept as a favourite: it is asked every time this page opens.');
    this.renderTable();
  }

  /** Asks the public list and every server on the table again. Resolves when every answer is in or given up on. */
  async refresh(): Promise<void> {
    const opts = this.opts;
    if (!opts) return;
    const round = ++this.round;
    const env: ProbeEnv = { fetch: opts.fetch, now: opts.now };
    this.refreshing = true;
    const of = (source: PvpServerSource): string[] => this.rows.filter(r => r.source === source).map(r => r.url);
    this.seedRows(of('invite')[0] ?? null, of('direct'), of('directory'));
    for (const r of this.rows) r.state = 'asking';
    this.renderFilters();
    this.renderTable();
    const listed = await fetchDirectory(directoryUrlFor(opts.directoryUrl), env);
    if (round !== this.round) return;
    for (const { url, info } of listed) {
      const row = this.rows.find(r => r.url === url);
      if (row) {
        if (!row.info) row.info = info;
      } else {
        this.rows.push({ url, source: 'directory', favorite: this.favorites.includes(url), state: 'listed', info, pingMs: null, error: '' });
      }
    }
    this.renderTable();
    await Promise.all(this.rows.slice(0, 80).map(row => this.ask(row, round, env)));
    if (round !== this.round) return;
    // A server the list no longer names, and that did not answer either, has gone.
    this.rows = this.rows.filter(r => r.source !== 'directory' || r.state === 'online' || listed.some(l => l.url === r.url));
    this.refreshing = false;
    this.renderFilters();
    this.renderTable();
  }

  /** Reads the Direct Connect field. False, with the reason on screen, if it is not a server address. */
  typedServer(): boolean {
    const raw = this.server.value;
    const url = resolveServerInput(raw);
    this.copied = '';
    this.direct = !raw.trim() ? { url: null, note: '', bad: false }
      : url ? { url, note: url === raw.trim() ? '' : `Read as ${url}`, bad: false }
        : { url: null, note: 'Not a server address. Paste a ws:// or wss:// address, the https:// address a tunnel prints, or a whole invite link.', bad: true };
    this.renderDirect();
    return !!url;
  }

  /** Asks the server in the Direct Connect field what it is running, and puts it on the table. */
  async probeDirect(): Promise<PvpProbe | null> {
    if (!this.typedServer() || !this.direct.url || !this.opts) return null;
    const url = this.direct.url;
    let row = this.rows.find(r => r.url === url);
    if (!row) {
      row = { url, source: 'direct', favorite: this.favorites.includes(url), state: 'asking', info: null, pingMs: null, error: '' };
      this.rows.push(row);
    }
    this.direct = { url, note: 'Asking…', bad: false };
    this.renderDirect();
    const result = await this.ask(row, this.round, { fetch: this.opts.fetch, now: this.opts.now });
    if (this.direct.url !== url) return result;
    this.direct = result.ok
      ? { url, note: `Answered in ${result.pingMs} ms: ${result.info.name}, ${pvpMapName(result.info.mapId)}, ${result.info.players}/${result.info.maxPlayers} players.`, bad: false }
      : { url, note: `${result.error} at ${httpBaseFor(url)}info. The socket may still take you: Connect tries it.`, bad: true };
    this.renderDirect();
    this.renderTable();
    return result;
  }

  /** Joins the server in the Direct Connect field. */
  connectDirect(): void {
    if (this.typedServer() && this.direct.url) this.connect(this.direct.url);
  }

  /** Joins a server: the callsign is kept, the server remembered, and the game told. */
  connect(serverUrl: string): void {
    const url = normalizeServerUrl(serverUrl);
    const opts = this.opts;
    if (!url || !opts) return;
    const name = saveCallsign(this.callsign.value, opts.storage);
    this.callsign.value = name;
    saveUrls(PVP_RECENT_KEY, [url, ...loadRecent(opts.storage).filter(u => u !== url)], RECENT_MAX, opts.storage);
    this.say(`Connecting to ${url} as ${name}.`);
    if (this.team === 0) opts.onConnect(url, name);
    else opts.onConnect(url, name, this.team);
  }

  setHost(change: Partial<PvpHostSettings>): void {
    const next = { ...this.host, ...change };
    const map = MAP_BY_ID.get(next.mapId);
    if (!map || !isPvpMode(next.modeId)) return;
    next.maxPlayers = Math.min(PVP_QUICK_HOST_MAX, Math.max(2, Math.round(next.maxPlayers)));
    // A new map that was not laid out for the mode in hand takes its own best mode, and says so.
    if (change.mapId && change.mapId !== this.host.mapId && change.modeId === undefined && !map.modes.includes(next.modeId)) {
      const was = MODE_BY_ID.get(next.modeId)!.name;
      next.modeId = map.modes[0]!;
      this.note = `${map.name} is not laid out for ${was}: the mode is now ${MODE_BY_ID.get(next.modeId)!.name}. Pick any other if you like.`;
    } else if (change.mapId || change.modeId) {
      this.note = '';
    }
    this.host = next;
    this.render();
  }

  /** Starts the quick match with what is picked. */
  launchHost(): void {
    const opts = this.opts;
    if (!opts) return;
    const name = saveCallsign(this.callsign.value, opts.storage);
    this.callsign.value = name;
    const { mapId, modeId, maxPlayers, botBackfill, pureKillstreaks, instagib } = this.host;
    const mutators: PvpMutatorId[] = [];
    if (botBackfill) mutators.push('bot_backfill');
    if (pureKillstreaks) mutators.push('pure_killstreaks');
    if (instagib) mutators.push('instagib');
    opts.onQuickHost({ mapId, modeId, maxPlayers, playerName: name, botBackfill, pureKillstreaks, instagib, mutators });
  }

  /** Copies text and says so beside the button that asked. */
  copy(what: string, value: string): void {
    const done = (ok: boolean): void => {
      this.copied = ok ? what : '';
      this.note = ok ? 'Copied.' : 'Could not reach the clipboard: select the text and copy it.';
      this.render();
    };
    try {
      const write = this.opts?.copy ?? ((t: string) => globalThis.navigator?.clipboard?.writeText(t));
      const result = write(value);
      if (result && typeof (result as Promise<void>).then === 'function') (result as Promise<void>).then(() => done(true), () => done(false));
      else done(true);
    } catch {
      done(false);
    }
  }

  back(): void {
    const opts = this.opts;
    this.setCallsign(this.callsign.value);
    this.hide();
    opts?.onBack();
  }

  // ---- inside ----

  private say(note: string): void {
    this.note = note;
    this.foot.textContent = note;
  }

  /** The rows every refresh starts from: an invite's server, this machine's, the favourites, the last few joined. */
  private seedRows(invite: string | null, direct: readonly string[] = [], listed: readonly string[] = []): void {
    const storage = this.opts?.storage;
    const old = new Map(this.rows.map(r => [r.url, r]));
    const rows: PvpServerRow[] = [];
    const add = (raw: string | null | undefined, source: PvpServerSource): void => {
      const url = raw ? normalizeServerUrl(raw) : null;
      if (!url || rows.some(r => r.url === url)) return;
      const was = old.get(url);
      rows.push({ url, source, favorite: this.favorites.includes(url), state: 'asking', info: was?.info ?? null, pingMs: was?.pingMs ?? null, error: '' });
    };
    add(invite, 'invite');
    add(this.opts?.connectedUrl, 'direct');
    for (const url of direct) add(url, 'direct');
    for (const url of this.favorites) add(url, 'favorite');
    add(PVP_LOCAL_SERVER, 'local');
    for (const url of loadRecent(storage)) add(url, 'recent');
    // The public list's servers stay on the table while the list is asked again, so a refresh does not empty it.
    for (const url of listed) add(url, 'directory');
    this.rows = rows;
  }

  private async ask(row: PvpServerRow, round: number, env: ProbeEnv): Promise<PvpProbe> {
    row.state = row.state === 'listed' ? 'listed' : 'asking';
    const result = await probeServer(row.url, env);
    if (round !== this.round) return result;
    if (result.ok) Object.assign(row, { state: 'online', info: result.info, pingMs: result.pingMs, error: '' });
    else Object.assign(row, { state: 'offline', pingMs: null, error: result.error });
    if (this.shown) this.renderTable();
    return result;
  }

  private key(e: KeyboardEvent): void {
    if (!this.shown) return;
    const typing = (e.target as { tagName?: string } | null)?.tagName === 'INPUT';
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (e.repeat) return;
      return this.back();
    }
    // The game must not act on keys pressed over this page.
    e.stopPropagation();
    if (e.code === 'Enter' && typing && e.target === this.server) {
      e.preventDefault();
      this.connectDirect();
    }
  }

  // ---- drawing ----

  private render(): void {
    const tabs: readonly { id: PvpBrowserTab; label: string }[] = [
      { id: 'servers', label: 'Servers' },
      { id: 'host', label: `Quick host · ${PVP_QUICK_HOST_MAX} players` },
      { id: 'dedicated', label: 'Dedicated server · 32 players' },
    ];
    fill(this.tabs, ...tabs.map(t => mark(button(`pvp-tab${t.id === this.tab ? ' on' : ''}`, () => this.selectTab(t.id), t.label), { 'data-tab': t.id, 'aria-pressed': t.id === this.tab })));
    mark(this.main, { 'data-tab': this.tab });
    this.renderTeams();
    this.refreshLoadout();
    if (this.tab === 'servers') {
      if (this.drawn !== 'servers') fill(this.main, this.directBar, this.filterBox, this.table);
      this.renderDirect();
      this.renderFilters();
      this.renderTable();
    } else if (this.tab === 'host') {
      fill(this.main, ...this.hostPage());
    } else {
      fill(this.main, ...this.dedicatedPage());
    }
    this.drawn = this.tab;
    this.foot.textContent = this.note || 'Pick a server and Join, paste an address, or host. [Esc] back.';
  }

  private renderTeams(): void {
    fill(this.teamBox, ...PVP_TEAM_CHOICES.map(c => mark(
      button(`pvp-seg-b pvp-team-${c.team}${c.team === this.team ? ' on' : ''}`, () => this.setTeam(c.team), c.label),
      { 'data-team': c.team, 'aria-pressed': c.team === this.team, title: c.team === 0 ? 'The server puts you where it is short.' : `Ask for ${c.label}. The server may still balance the sides.` },
    )));
  }

  private renderDirect(): void {
    const url = this.direct.url ?? this.opts?.connectedUrl ?? null;
    const link = url ? inviteLinkFor(url, this.opts?.pageUrl) : '';
    fill(
      this.directBox,
      this.direct.note ? mark(span(`pvp-direct-note${this.direct.bad ? ' bad' : ''}`, this.direct.note), { role: 'status' }) : null,
      link ? div(
        'pvp-invite',
        span('pvp-invite-k', this.opts?.connectedUrl && url === this.opts.connectedUrl ? 'You are on this server. Invite link' : 'Invite link'),
        mark(span('pvp-invite-v', link), { 'data-invite': link }),
        mark(button('pvp-btn pvp-btn--small', () => this.copy('invite', link), this.copied === 'invite' ? 'Copied' : 'Copy link'), { 'data-action': 'copy-invite' }),
      ) : null,
    );
  }

  private renderFilters(): void {
    const seg = <T extends string>(box: HTMLElement, name: string, value: T, choices: readonly { id: T; label: string; title?: string }[], pick: (id: T) => void): void =>
      fill(box, ...choices.map(c => mark(
        button(`pvp-seg-b${c.id === value ? ' on' : ''}`, () => pick(c.id), c.label),
        { [`data-${name}`]: c.id, 'aria-pressed': c.id === value, ...(c.title ? { title: c.title } : {}) },
      )));
    seg<PvpArchetype | 'all'>(this.archetypeBox, 'archetype', this.filter.archetype, [{ id: 'all', label: 'All' }, ...PVP_ARCHETYPES], id => this.setFilter({ archetype: id }));
    seg<PvpModeId | 'all'>(this.modeBox, 'mode', this.filter.mode, [{ id: 'all', label: 'Any mode' }, ...PVP_MODES.map(m => ({ id: m.id, label: m.short, title: `${m.name} (${m.council})` }))], id => this.setFilter({ mode: id }));
    this.refreshBtn.textContent = this.refreshing ? 'Asking\u2026' : 'Refresh';
    this.refreshBtn.classList.toggle('busy', this.refreshing);
  }

  private renderTable(): void {
    const head = div(
      'pvp-row pvp-row--head',
      span('pvp-c-fav', ''), span('pvp-c-name', 'Server'), span('pvp-c-map', 'Map'), span('pvp-c-mode', 'Mode'), span('pvp-c-players', 'Players'),
      span('pvp-c-tick', 'Tick'), span('pvp-c-mut', 'Mutators'), span('pvp-c-ping', 'Ping'), span('pvp-c-join', ''),
    );
    const rows = this.servers;
    this.count.textContent = `${rows.length} of ${this.rows.length} ${this.rows.length === 1 ? 'server' : 'servers'}`;
    const body = rows.length ? rows.map(r => this.serverRow(r)) : [div(
      'pvp-empty',
      span('pvp-empty-t', this.rows.length ? 'No server passes these filters.' : 'No servers known.'),
      span('pvp-empty-d', 'Paste an address above, host a quick match for 8, or start a dedicated server: the next two pages say how.'),
    )];
    fill(this.table, head, div('pvp-rows', ...body));
  }

  private serverRow(r: PvpServerRow): HTMLElement {
    const i = r.info;
    const mode = i?.mode ? MODE_BY_ID.get(i.mode)! : null;
    const arch = rowArchetype(r);
    const ping = r.pingMs === null ? null : r.pingMs;
    const pingCls = ping === null ? '' : ping < 60 ? ' good' : ping < 130 ? ' fair' : ' poor';
    const full = !!i && i.maxPlayers > 0 && i.players >= i.maxPlayers;
    const star = mark(button(`pvp-fav${r.favorite ? ' on' : ''}`, () => this.toggleFavorite(r.url), r.favorite ? '★' : '☆'), {
      'data-action': 'favorite', 'aria-pressed': r.favorite, 'aria-label': r.favorite ? 'Remove from favourites' : 'Keep as a favourite', title: r.favorite ? 'A favourite. Click to remove.' : 'Keep as a favourite',
    });
    const join = mark(button('pvp-btn pvp-btn--hot pvp-join', () => this.connect(r.url), r.state === 'offline' ? 'Try' : 'Join'), {
      'data-action': 'join', title: r.state === 'offline' ? 'It did not answer the probe. The socket may still take you.' : full ? 'Full: the server decides whether there is room.' : `Join as ${this.playerName}`,
    });
    const row = div(
      `pvp-row pvp-row--${r.state}${r.favorite ? ' fav' : ''}`,
      span('pvp-c-fav', star),
      span(
        'pvp-c-name',
        span('pvp-srv-n', i?.name ?? (r.state === 'asking' ? 'Asking…' : 'No answer'), i?.passworded ? span('pvp-tag pvp-tag--warn', 'Locked') : null),
        span('pvp-srv-u', span('pvp-srv-src', SOURCE_LABEL[r.source]), r.url),
      ),
      span('pvp-c-map', i ? span('pvp-map-n', pvpMapName(i.mapId)) : '—', arch ? span(`pvp-arch pvp-arch--${arch}`, PVP_ARCHETYPES.find(a => a.id === arch)!.label) : null),
      span('pvp-c-mode', mode ? mark(span(`pvp-badge pvp-badge--${mode.id}`, mode.short), { title: `${mode.name} (${mode.council})` }) : '—'),
      span('pvp-c-players', i ? span(`pvp-num${full ? ' full' : ''}`, `${i.players}/${i.maxPlayers}`) : '—', i && i.bots > 0 ? span('pvp-sub', `${i.bots} bots`) : null),
      span('pvp-c-tick', i && i.tickRate > 0 ? span('pvp-num', `${i.tickRate} Hz`) : '—'),
      span('pvp-c-mut', ...(i?.mutators.length ? i.mutators.map(m => span('pvp-tag', MUTATOR_LABEL[m] ?? m)) : [span('pvp-sub', i ? 'Standard' : '')])),
      span('pvp-c-ping', ping === null ? span('pvp-sub', r.state === 'offline' ? r.error || 'No answer' : '…') : span(`pvp-num pvp-ping${pingCls}`, `${ping} ms`)),
      span('pvp-c-join', join),
    );
    return mark(row, { 'data-server': r.url, 'data-state': r.state });
  }

  private hostPage(): Kid[] {
    const host = this.host;
    const map = MAP_BY_ID.get(host.mapId)!;
    const maps = div('pvp-host-maps', ...PVP_ARCHETYPES.map(a => div(
      'pvp-host-group',
      div('pvp-col-h', span('pvp-col-k', a.label), span('pvp-col-r', a.id === 'combined_arms' ? 'Vehicles, Frames, air' : a.id === 'parkour' ? 'Wall runs and pads' : 'On foot, tight lanes')),
      div('pvp-mapgrid', ...PVP_BROWSER_MAPS.filter(m => m.archetype === a.id).map(m => mark(button(
        `pvp-card pvp-map${m.id === host.mapId ? ' on' : ''}`, () => this.setHost({ mapId: m.id }),
        span('pvp-card-n', m.name), span('pvp-card-m', `${m.players} players · ${m.built === 'new' ? 'new' : 'classic'}`), span('pvp-card-d', m.blurb),
      ), { 'data-map': m.id, 'aria-pressed': m.id === host.mapId, title: `--map ${m.id}` }))),
    )));
    const modes = div('pvp-host-modes', div('pvp-col-h', span('pvp-col-k', 'Mode'), span('pvp-col-r', 'Any of the eight')), ...PVP_MODES.map(m => {
      const fits = map.modes.includes(m.id);
      return mark(button(
        `pvp-card pvp-mode${m.id === host.modeId ? ' on' : ''}${fits ? '' : ' unfit'}`, () => this.setHost({ modeId: m.id }),
        span('pvp-card-n', span(`pvp-badge pvp-badge--${m.id}`, m.short), m.name), span('pvp-card-m', m.council), span('pvp-card-d', m.blurb),
        fits ? span('pvp-tag pvp-tag--hot', 'Laid out for this map') : null,
      ), { 'data-mode': m.id, 'aria-pressed': m.id === host.modeId, title: fits ? `${map.name} is laid out for it.` : `${map.name} was not laid out for it. It will still start.` });
    }));
    const toggle = (key: 'botBackfill' | 'pureKillstreaks' | 'instagib', label: string, what: string): HTMLElement => mark(button(
      `pvp-toggle${host[key] ? ' on' : ''}`, () => this.setHost({ [key]: !host[key] }),
      span('pvp-toggle-box'), span('pvp-toggle-n', label), span('pvp-toggle-d', what),
    ), { 'data-toggle': key, 'aria-pressed': host[key], role: 'switch', 'aria-checked': host[key] });
    const mode = MODE_BY_ID.get(host.modeId)!;
    const big = map.archetype === 'combined_arms' && map.built === 'new';
    const settings = div(
      'pvp-host-set',
      div('pvp-col-h', span('pvp-col-k', 'Match'), span('pvp-col-r', 'Hosted from this browser')),
      div('pvp-field', span('pvp-field-k', 'Players'), div('pvp-seg', ...HOST_SIZES.map(n => mark(
        button(`pvp-seg-b${n === host.maxPlayers ? ' on' : ''}`, () => this.setHost({ maxPlayers: n }), String(n)), { 'data-players': n, 'aria-pressed': n === host.maxPlayers },
      )))),
      toggle('botBackfill', 'Bot backfill', 'Empty seats are filled by bots, who leave as people join.'),
      toggle('pureKillstreaks', 'Pure killstreaks', 'Streaks are paid in kills alone, not score.'),
      toggle('instagib', 'Instagib', 'Lance and Sabot only. Any hit kills. No health regeneration.'),
      mark(div(
        'pvp-host-sum',
        span('pvp-host-sum-map', map.name), span('pvp-host-sum-mode', span(`pvp-badge pvp-badge--${mode.id}`, mode.short), `${mode.name} · ${mode.council}`),
        span('pvp-host-sum-n', `Up to ${host.maxPlayers} · host ${this.playerName}`),
        big ? span('pvp-note', `${map.name} is built for ${map.players} players: it will be quiet with ${host.maxPlayers}. A dedicated server seats 32.`) : null,
      ), { 'data-host-summary': `${host.mapId}:${host.modeId}:${host.maxPlayers}` }),
      mark(button('pvp-btn pvp-btn--hot pvp-btn--big pvp-launch', () => this.launchHost(), 'Launch quick host'), { 'data-action': 'launch' }),
      span('pvp-note', 'Peer to peer, up to 8. Your browser is the server: the match ends if you close it. No slow motion in Arbitration.'),
    );
    return [maps, modes, settings];
  }

  private dedicatedPage(): Kid[] {
    const command = (id: keyof typeof PVP_DEDICATED_COMMANDS, title: string, lines: string[]): HTMLElement => div(
      'pvp-ded-card',
      div('pvp-col-h', span('pvp-col-k', title)),
      div('pvp-cmd', mark(h('code', 'pvp-cmd-t', PVP_DEDICATED_COMMANDS[id]), { 'data-command': id }),
        mark(button('pvp-btn pvp-btn--small', () => this.copy(id, PVP_DEDICATED_COMMANDS[id]), this.copied === id ? 'Copied' : 'Copy'), { 'data-action': `copy-${id}` })),
      h('ol', 'pvp-steps', ...lines.map(line => h('li', 'pvp-step', line))),
    );
    return [
      div('pvp-sec-h', span('pvp-h', 'Host a dedicated server'), span('pvp-sec-count', 'Up to 32 players'),
        span('pvp-sec-r', 'A server of its own: it does not stop when you do, nobody has host advantage, and it runs the big maps. Node 22, from this repository.')),
      div(
        'pvp-ded-cols',
        command('tunnel', 'From your own machine, with an invite link', [
          'Run it in the repository. Change the map and the mode to taste; add --max-players 24 or --bots 6.',
          '--tunnel opens a free Cloudflare Quick Tunnel: no account, no router settings, no port forwarding.',
          'The server prints a ready invite link, this game’s address with ?server=wss://… on the end. Send it to your friends: it opens the game on your server.',
          'Or paste the https:// address it prints into Direct Connect on the Servers page.',
        ]),
        command('docker', 'On any machine with Docker', [
          'Builds the image and starts the server on port 8080. Settings are environment variables: PVP_MAP, PVP_MODE, PVP_MAX_PLAYERS.',
          `On the same network, players join ${PVP_LOCAL_SERVER.replace('127.0.0.1', '<that machine>')}. This page asks ${PVP_LOCAL_SERVER} by itself.`,
          'For players on the public site, put it behind https (Caddy, Fly.io): the site is https, so it needs a wss:// address.',
          'A server started with a public address appears on the Servers page for everyone.',
        ]),
      ),
      div('pvp-note', 'Admins: /login, then /map, /mode, /bots, /kick, /scramble and /instagib in the match chat.'),
    ];
  }
}
