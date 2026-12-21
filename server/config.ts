/**
 * The PVP server's settings (docs/proposals/pvp.md section 8.2). Four places they come from, each over the one before:
 *
 *   the defaults  <  a JSON file (`--config`, or `PVP_CONFIG`)  <  the environment (`PVP_*`)  <  the command line
 *
 *   npx tsx server/index.ts --map faultline --mode conquest --max-players 24 --bots 6 --tunnel
 *   PVP_MAP=rooftop PVP_MODE=ffa npx tsx server/index.ts
 *   npx tsx server/index.ts --config server.config.json
 *
 * `parseServerConfig` never throws and never exits: it returns the settings, what it had to correct (`warnings`) and what
 * it could not accept (`errors`). server/index.ts prints them and decides. Nothing here reads a clock or opens a socket.
 *
 * About `--advertise` and `PVP_ADVERTISE_URL`: they take one of two things, told apart by how the address starts.
 *   https://list.example.com   a server list. The server posts a heartbeat to <url>/servers/heartbeat every 30 s.
 *   wss://pvp.example.com      this server's own public address (what server/fly.toml and docker-compose.yml set):
 *                              it is what `/info` and the heartbeat tell players to connect to.
 * `--master` / `PVP_MASTER_URL` and `--public-url` / `PVP_PUBLIC_URL` name each one outright.
 */
import { readFileSync } from 'node:fs';
import { PVP_MAP_IDS, PVP_MAP_LAYOUTS } from '../src/pvp/mapLayouts';
import type { PvpModeId, PvpMutatorId } from '../src/pvp/types';
import { isPvpMode, PVP_MODE_IDS } from './modes';
import type { ModeOptions } from './modes/types';

export interface MapRotationEntry { mapId: string; modeId: PvpModeId }

export interface ServerConfig {
  port: number;
  host: string;
  /** What the server browser shows. */
  name: string;
  mapId: string;
  modeId: PvpModeId;
  maxPlayers: number;
  /** Simulation ticks a second: 30 or 60. */
  tickRate: number;
  /** Snapshots a second sent to each client. */
  snapshotRate: number;
  /** '' for an open server. */
  password: string;
  mutators: PvpMutatorId[];
  /** Bots keep the server at least this full, and leave as people join. 0: none. */
  bots: number;
  /** Open a Cloudflare Quick Tunnel and print the invite link. */
  tunnel: boolean;
  /** The server list heartbeats are posted to (http or https). '': none. */
  advertiseUrl: string;
  /** This server's own ws:// or wss:// address, as players reach it. '': not known (a tunnel fills it in). */
  publicUrl: string;
  /** Bearer token for `POST /admin`. '': the HTTP admin door is shut. */
  rconToken: string;
  /** `/login <password>` in chat. '': nobody can log in from chat. */
  adminPassword: string;
  /** The JSON file that was read, or ''. */
  configPath: string;
  /** The maps and modes played in turn. Never empty: at the least, the map and mode the server started on. */
  mapRotation: MapRotationEntry[];
  /** Seconds the vote for the next map and mode stays open after a match. */
  voteSec: number;
  modeOptions: ModeOptions;
  /** Milliseconds behind the newest snapshot a client draws the other players: the hit check rewinds this much further. */
  interpDelayMs: number;
  /** Read the client's address from the proxy's headers (a tunnel, Fly.io). */
  trustProxy: boolean;
  /** The game build the server runs, for the browser's version check. */
  build: string;
}

export const DEFAULT_PORT = 8080;
export const VOTE_SEC = 15;
/** The floor `bot_backfill` fills to when no number is given. */
export const DEFAULT_BOT_FLOOR = 8;

export const DEFAULT_CONFIG: Readonly<ServerConfig> = {
  port: DEFAULT_PORT, host: '0.0.0.0', name: 'OVERPOWERED 2 Arbitration', mapId: 'killhouse', modeId: 'tdm', maxPlayers: 16,
  tickRate: 30, snapshotRate: 20, password: '', mutators: [], bots: 0, tunnel: false, advertiseUrl: '', publicUrl: '',
  rconToken: '', adminPassword: '', configPath: '', mapRotation: [], voteSec: VOTE_SEC, modeOptions: {}, interpDelayMs: 100,
  trustProxy: false, build: 'dev',
};

export const MUTATOR_IDS: readonly PvpMutatorId[] = ['instagib', 'air_superiority', 'no_streaks', 'pure_killstreaks', 'bot_backfill'];

export const USAGE = `OVERPOWERED 2 ARBITRATION dedicated server

  npx tsx server/index.ts [options]

  --port <n>            Port to listen on (default ${DEFAULT_PORT}; PVP_PORT)
  --host <addr>         Address to bind (default 0.0.0.0; PVP_HOST)
  --map <id>            ${PVP_MAP_IDS.join(', ')} (PVP_MAP)
  --mode <id>           ${PVP_MODE_IDS.join(', ')} (PVP_MODE)
  --max-players <n>     2 to 64 (default 16; PVP_MAX_PLAYERS)
  --tick-rate <n>       30 or 60 (default 30)
  --name <text>         The server's name in the browser (PVP_NAME)
  --password <text>     Players must give it to join
  --mutators <a,b>      ${MUTATOR_IDS.join(', ')} (PVP_MUTATORS)
  --pure-killstreaks    Streaks are paid for with kills only
  --bots <n>            Bots keep the server at least this full, and leave as people join (PVP_BOTS)
  --tunnel              Open a Cloudflare Quick Tunnel and print an invite link (needs cloudflared)
  --advertise <url>     https://...: post heartbeats to that server list. wss://...: this server's public address
                        (PVP_ADVERTISE_URL)
  --config <file>       A JSON file of these settings, with mapRotation (PVP_CONFIG)
  --rcon-token <text>   Opens POST /admin to whoever sends this Bearer token
  --help                This text
`;

export interface ParsedConfig {
  config: ServerConfig;
  /** Things that were corrected. The server starts. */
  warnings: string[];
  /** Things that could not be accepted. The server should not start. */
  errors: string[];
  help: boolean;
}

export interface ConfigIo {
  /** Reads a text file, or throws. Default: `fs.readFileSync`. */
  readFile?: (path: string) => string;
}

// ---------------------------------------------------------------------------------------------
// Reading one value
// ---------------------------------------------------------------------------------------------

const MODE_ALIASES: Readonly<Record<string, PvpModeId>> = {
  '5cp': 'cp5', '5_cp': 'cp5', push: 'cp5', ad: 'attack_defend', attackdefend: 'attack_defend', attack_defend: 'attack_defend',
  elimination: 'demolish', demolition: 'demolish', hill: 'koth', deathmatch: 'ffa', teamdeathmatch: 'tdm',
};

/** 'attackDefend', 'attack-defend' and 'Attack Defend' all become 'attack_defend'. */
const snake = (raw: string): string =>
  raw.trim().replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toLowerCase();

export function normalizeModeId(raw: unknown): PvpModeId | null {
  if (typeof raw !== 'string') return null;
  const id = snake(raw);
  if (isPvpMode(id)) return id;
  return MODE_ALIASES[id] ?? MODE_ALIASES[id.replace(/_/g, '')] ?? null;
}

export function normalizeMapId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const id = snake(raw);
  if (PVP_MAP_IDS.includes(id)) return id;
  // 'endlesswar' and 'skyline' are close enough to say what was meant.
  const squashed = id.replace(/_/g, '');
  return PVP_MAP_IDS.find(m => m.replace(/_/g, '') === squashed) ?? PVP_MAP_IDS.find(m => m.startsWith(id) && id.length >= 4) ?? null;
}

export function normalizeMutator(raw: unknown): PvpMutatorId | null {
  if (typeof raw !== 'string') return null;
  const id = snake(raw);
  const known: Readonly<Record<string, PvpMutatorId>> = {
    instagib: 'instagib', air_superiority: 'air_superiority', no_streaks: 'no_streaks', no_killstreaks: 'no_streaks',
    pure_killstreaks: 'pure_killstreaks', killstreaks: 'pure_killstreaks', bot_backfill: 'bot_backfill', bots: 'bot_backfill',
    min_bots: 'bot_backfill',
  };
  return known[id] ?? null;
}

/** A comma list, an array, or an object of switches ({ instagib: true, noStreaks: false }) as mutator ids. */
export function parseMutators(raw: unknown, warnings: string[] = []): PvpMutatorId[] {
  let names: unknown[] = [];
  if (typeof raw === 'string') names = raw.split(',').map(s => s.trim()).filter(Boolean);
  else if (Array.isArray(raw)) names = raw;
  else if (raw && typeof raw === 'object') names = Object.entries(raw as Record<string, unknown>).filter(([, on]) => on !== false && on !== 0 && on !== null).map(([k]) => k);
  const out: PvpMutatorId[] = [];
  for (const name of names) {
    const id = normalizeMutator(name);
    if (!id) warnings.push(`'${String(name)}' is not a mutator (${MUTATOR_IDS.join(', ')}).`);
    else if (!out.includes(id)) out.push(id);
  }
  return out;
}

const int = (raw: unknown): number | null => {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(n) ? Math.round(n) : null;
};

const bool = (raw: unknown): boolean | null => {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on', ''].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return null;
};

/** One line of text for a name: no control characters, at most `max` long. */
const line = (raw: unknown, max: number): string =>
  (typeof raw === 'string' ? raw : '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// ---------------------------------------------------------------------------------------------
// The command line
// ---------------------------------------------------------------------------------------------

/** Flags that stand alone. Every other flag takes the word after it, or what follows its `=`. */
const SWITCHES = new Set(['tunnel', 'pure-killstreaks', 'help', 'trust-proxy']);
const FLAGS = new Set([
  'port', 'host', 'map', 'mode', 'max-players', 'tick-rate', 'name', 'mutators', 'bots', 'tunnel', 'advertise', 'config',
  'rcon-token', 'pure-killstreaks', 'password', 'admin-password', 'master', 'public-url', 'trust-proxy', 'vote-sec', 'help',
]);

export function parseArgv(argv: readonly string[], warnings: string[] = []): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '-h') { out.set('help', 'true'); continue; }
    if (!arg.startsWith('--')) { warnings.push(`'${arg}' is not an option and was ignored.`); continue; }
    const eq = arg.indexOf('=');
    const key = (eq < 0 ? arg.slice(2) : arg.slice(2, eq)).toLowerCase();
    if (!FLAGS.has(key)) { warnings.push(`--${key} is not an option and was ignored.`); if (eq < 0 && !SWITCHES.has(key) && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('--')) i++; continue; }
    if (eq >= 0) { out.set(key, arg.slice(eq + 1)); continue; }
    if (SWITCHES.has(key)) {
      // `--tunnel false` is allowed; `--tunnel --bots 4` is a switch and then another flag.
      const next = argv[i + 1];
      if (next !== undefined && bool(next) !== null && next !== '') { out.set(key, next); i++; } else out.set(key, 'true');
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) { warnings.push(`--${key} needs a value and was ignored.`); continue; }
    out.set(key, next);
    i++;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Putting it together
// ---------------------------------------------------------------------------------------------

type Source = 'the config file' | 'the environment' | 'the command line';

/** Lays one source over the settings. Every value is checked; a bad one is left as it was and said so. */
function apply(config: ServerConfig, raw: Record<string, unknown>, from: Source, warnings: string[], errors: string[]): void {
  const bad = (what: string, value: unknown, why: string): void => { errors.push(`${what} '${String(value)}' from ${from}: ${why}`); };
  const has = (k: string): boolean => raw[k] !== undefined && raw[k] !== null && raw[k] !== '';

  if (has('port')) {
    const n = int(raw.port);
    if (n === null || n < 0 || n > 65535) bad('Port', raw.port, 'a port is 0 to 65535.'); else config.port = n;
  }
  if (has('host')) config.host = String(raw.host).trim();
  if (has('name')) {
    const name = line(raw.name, 48);
    if (name) config.name = name; else warnings.push(`The server name from ${from} was empty and was ignored.`);
  }
  if (has('map')) {
    const id = normalizeMapId(raw.map);
    if (!id) bad('Map', raw.map, `the maps are ${PVP_MAP_IDS.join(', ')}.`); else config.mapId = id;
  }
  if (has('mode')) {
    const id = normalizeModeId(raw.mode);
    if (!id) bad('Mode', raw.mode, `the modes are ${PVP_MODE_IDS.join(', ')}.`); else config.modeId = id;
  }
  if (has('maxPlayers')) {
    const n = int(raw.maxPlayers);
    if (n === null) bad('Max players', raw.maxPlayers, 'it is a number from 2 to 64.');
    else {
      config.maxPlayers = Math.min(64, Math.max(2, n));
      if (config.maxPlayers !== n) warnings.push(`Max players ${n} from ${from} was set to ${config.maxPlayers}: a server seats 2 to 64.`);
    }
  }
  if (has('tickRate')) {
    const n = int(raw.tickRate);
    if (n === null || n < 10 || n > 120) bad('Tick rate', raw.tickRate, 'it is 30 or 60.');
    else {
      config.tickRate = n >= 45 ? 60 : 30;
      if (config.tickRate !== n) warnings.push(`Tick rate ${n} from ${from} was set to ${config.tickRate}: the server ticks at 30 or 60.`);
    }
  }
  if (has('password')) config.password = String(raw.password).slice(0, 64);
  if (has('adminPassword')) config.adminPassword = String(raw.adminPassword).slice(0, 64);
  if (has('rconToken')) config.rconToken = String(raw.rconToken).trim();
  if (raw.mutators !== undefined && raw.mutators !== null) {
    const list = parseMutators(raw.mutators, warnings);
    // The command line and the environment name the whole set; they do not add to the file's.
    config.mutators = list;
  }
  if (has('pureKillstreaks') && bool(raw.pureKillstreaks) && !config.mutators.includes('pure_killstreaks')) config.mutators.push('pure_killstreaks');
  if (has('bots')) {
    const n = int(raw.bots);
    if (n === null || n < 0) bad('Bots', raw.bots, 'it is a number, 0 or more.'); else config.bots = Math.min(64, n);
  }
  if (has('tunnel')) {
    const b = bool(raw.tunnel);
    if (b === null) bad('Tunnel', raw.tunnel, 'it is on or off.'); else config.tunnel = b;
  }
  if (has('trustProxy')) config.trustProxy = bool(raw.trustProxy) === true;
  if (has('advertise')) {
    const url = String(raw.advertise).trim();
    if (/^wss?:\/\//i.test(url)) config.publicUrl = url;
    else if (/^https?:\/\//i.test(url)) config.advertiseUrl = url.replace(/\/+$/, '');
    else bad('Advertise address', url, 'it starts with https:// (a server list) or wss:// (this server\'s own address).');
  }
  if (has('master')) {
    const url = String(raw.master).trim();
    if (/^https?:\/\//i.test(url)) config.advertiseUrl = url.replace(/\/+$/, ''); else bad('Server list address', url, 'it starts with http:// or https://.');
  }
  if (has('publicUrl')) {
    const url = String(raw.publicUrl).trim();
    if (/^wss?:\/\//i.test(url)) config.publicUrl = url; else bad('Public address', url, 'it starts with ws:// or wss://.');
  }
  if (has('voteSec')) {
    const n = int(raw.voteSec);
    if (n === null || n < 0 || n > 120) bad('Vote time', raw.voteSec, 'it is 0 to 120 seconds.'); else config.voteSec = n;
  }
  if (has('interpDelayMs')) {
    const n = int(raw.interpDelayMs);
    if (n !== null && n >= 0 && n <= 250) config.interpDelayMs = n;
  }
  if (raw.modeOptions && typeof raw.modeOptions === 'object' && !Array.isArray(raw.modeOptions)) {
    const o = raw.modeOptions as Record<string, unknown>;
    const next: ModeOptions = { ...config.modeOptions };
    for (const key of ['scoreLimit', 'timeLimitSec', 'warmupSec', 'roundEndSec', 'halftimeSec', 'tickets', 'kothRotateSec'] as const) {
      const n = typeof o[key] === 'number' && Number.isFinite(o[key]) ? (o[key] as number) : null;
      if (n !== null && n >= 0) next[key] = n;
    }
    if (typeof o.kothRotate === 'boolean') next.kothRotate = o.kothRotate;
    config.modeOptions = next;
  }
  if (raw.mapRotation !== undefined && raw.mapRotation !== null) {
    if (!Array.isArray(raw.mapRotation)) bad('Map rotation', typeof raw.mapRotation, 'it is a list of { mapId, modeId }.');
    else {
      const rotation: MapRotationEntry[] = [];
      for (const entry of raw.mapRotation as unknown[]) {
        const e = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        const mapId = normalizeMapId(e.mapId ?? e.map), modeId = normalizeModeId(e.modeId ?? e.mode);
        if (!mapId || !modeId) warnings.push(`Rotation entry ${JSON.stringify(entry)} from ${from} names no such map or mode and was left out.`);
        else rotation.push({ mapId, modeId });
      }
      config.mapRotation = rotation;
    }
  }
}

/** The keys a JSON file may use, under their own names and the wire's. */
function fromFile(json: Record<string, unknown>): Record<string, unknown> {
  const mutators = json.mutators;
  const minBots = mutators && typeof mutators === 'object' && !Array.isArray(mutators) ? (mutators as Record<string, unknown>).minBots : undefined;
  return {
    port: json.port, host: json.host, name: json.name, map: json.mapId ?? json.map, mode: json.modeId ?? json.mode,
    maxPlayers: json.maxPlayers, tickRate: json.tickRate, password: json.password, adminPassword: json.adminPassword,
    rconToken: json.rconToken, mutators, pureKillstreaks: json.pureKillstreaks, bots: json.bots ?? json.minBots ?? minBots,
    tunnel: json.tunnel, advertise: json.advertise ?? json.advertiseUrl, master: json.masterUrl, publicUrl: json.publicUrl,
    voteSec: json.voteSec, interpDelayMs: json.interpDelayMs, modeOptions: json.modeOptions, mapRotation: json.mapRotation,
    trustProxy: json.trustProxy,
  };
}

function fromEnv(env: Record<string, string | undefined>): Record<string, unknown> {
  return {
    port: env.PVP_PORT, host: env.PVP_HOST, name: env.PVP_NAME, map: env.PVP_MAP, mode: env.PVP_MODE, maxPlayers: env.PVP_MAX_PLAYERS,
    tickRate: env.PVP_TICK_RATE, password: env.PVP_PASSWORD, adminPassword: env.PVP_ADMIN_PASSWORD, rconToken: env.PVP_RCON_TOKEN,
    mutators: env.PVP_MUTATORS === undefined || env.PVP_MUTATORS === '' ? undefined : env.PVP_MUTATORS, bots: env.PVP_BOTS,
    advertise: env.PVP_ADVERTISE_URL, master: env.PVP_MASTER_URL, publicUrl: env.PVP_PUBLIC_URL, trustProxy: env.PVP_TRUST_PROXY,
  };
}

function fromArgs(args: Map<string, string>): Record<string, unknown> {
  return {
    port: args.get('port'), host: args.get('host'), name: args.get('name'), map: args.get('map'), mode: args.get('mode'),
    maxPlayers: args.get('max-players'), tickRate: args.get('tick-rate'), password: args.get('password'),
    adminPassword: args.get('admin-password'), rconToken: args.get('rcon-token'), mutators: args.get('mutators'),
    pureKillstreaks: args.get('pure-killstreaks'), bots: args.get('bots'), tunnel: args.get('tunnel'), advertise: args.get('advertise'),
    master: args.get('master'), publicUrl: args.get('public-url'), trustProxy: args.get('trust-proxy'), voteSec: args.get('vote-sec'),
  };
}

/**
 * The server's settings from a command line (without `node` and the script), an environment and, if one is named, a JSON
 * file. Never throws.
 */
export function parseServerConfig(
  argv: readonly string[] = [], env: Record<string, string | undefined> = {}, io: ConfigIo = {},
): ParsedConfig {
  const warnings: string[] = [];
  const errors: string[] = [];
  const config: ServerConfig = { ...DEFAULT_CONFIG, mutators: [], mapRotation: [], modeOptions: {} };
  const args = parseArgv(argv, warnings);
  const help = bool(args.get('help') ?? 'false') === true;

  // The file: named on the command line it must be there; named by the environment it may be missing (the Docker
  // image always sets PVP_CONFIG, whether or not a file was mounted).
  const flagPath = args.get('config');
  const path = flagPath ?? (env.PVP_CONFIG && env.PVP_CONFIG.trim() ? env.PVP_CONFIG.trim() : '');
  if (path) {
    let text: string | null = null;
    try {
      text = (io.readFile ?? ((p: string) => readFileSync(p, 'utf8')))(path);
    } catch (err) {
      const missing = (err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'EISDIR';
      if (flagPath !== undefined || !missing) errors.push(`Config file ${path} could not be read: ${(err as Error).message}`);
    }
    if (text !== null) {
      try {
        const json: unknown = JSON.parse(text);
        if (!json || typeof json !== 'object' || Array.isArray(json)) errors.push(`Config file ${path} is not a JSON object.`);
        else {
          config.configPath = path;
          apply(config, fromFile(json as Record<string, unknown>), 'the config file', warnings, errors);
        }
      } catch (err) {
        errors.push(`Config file ${path} is not JSON: ${(err as Error).message}`);
      }
    }
  }
  apply(config, fromEnv(env), 'the environment', warnings, errors);
  apply(config, fromArgs(args), 'the command line', warnings, errors);

  // Bots and their mutator go together: either one turns the other on.
  if (config.bots > 0 && !config.mutators.includes('bot_backfill')) config.mutators.push('bot_backfill');
  if (config.mutators.includes('bot_backfill') && config.bots === 0) config.bots = Math.min(DEFAULT_BOT_FLOOR, config.maxPlayers);
  if (config.bots > config.maxPlayers) {
    warnings.push(`${config.bots} bots is more than the ${config.maxPlayers} seats: ${config.maxPlayers} at most.`);
    config.bots = config.maxPlayers;
  }
  config.mutators.sort((a, b) => MUTATOR_IDS.indexOf(a) - MUTATOR_IDS.indexOf(b));

  const layout = PVP_MAP_LAYOUTS[config.mapId];
  if (layout) {
    // Said only to an operator who chose the number: the default is not a mistake to be told about.
    const chose = args.has('max-players') || !!env.PVP_MAX_PLAYERS || config.configPath !== '';
    if (chose && config.maxPlayers > layout.maxPlayers) warnings.push(`${config.mapId} is laid out for ${layout.maxPlayers} players; this server seats ${config.maxPlayers}.`);
    if (!layout.recommendedModes.includes(config.modeId)) warnings.push(`${config.mapId} was not laid out for ${config.modeId} (it has ${layout.recommendedModes.join(', ')}).`);
  }
  // The rotation always holds where the server starts, first.
  if (!config.mapRotation.some(e => e.mapId === config.mapId && e.modeId === config.modeId)) {
    config.mapRotation = [{ mapId: config.mapId, modeId: config.modeId }, ...config.mapRotation];
  }
  if (config.tunnel && config.publicUrl) warnings.push('Both --tunnel and a public address were given: the tunnel\'s address is the one advertised.');
  return { config, warnings, errors, help };
}

/** A config for a test or an embedded server: the defaults with these changed, and a rotation that holds the start. */
export function makeConfig(over: Partial<ServerConfig> = {}): ServerConfig {
  const config: ServerConfig = { ...DEFAULT_CONFIG, mutators: [], mapRotation: [], modeOptions: {}, ...over };
  config.mutators = [...(over.mutators ?? [])];
  config.modeOptions = { ...(over.modeOptions ?? {}) };
  config.mapRotation = (over.mapRotation ?? []).map(e => ({ ...e }));
  if (config.bots > 0 && !config.mutators.includes('bot_backfill')) config.mutators.push('bot_backfill');
  if (!config.mapRotation.some(e => e.mapId === config.mapId && e.modeId === config.modeId)) {
    config.mapRotation.unshift({ mapId: config.mapId, modeId: config.modeId });
  }
  return config;
}
