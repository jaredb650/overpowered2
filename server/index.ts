/**
 * The ARBITRATION dedicated server's command line (docs/proposals/pvp.md section 8.2).
 *
 *   npx tsx server/index.ts --map sandglass --mode tdm --max-players 16 --bots 8
 *   npx tsx server/index.ts --map faultline --mode conquest --max-players 24 --bots 6 --tunnel
 *   PVP_CONFIG=server.config.json npx tsx server/index.ts
 *
 * It reads the settings (server/config.ts), builds the map without a screen (server/mapLoader.ts), starts the world
 * (server/sim/world.ts) behind one port that speaks WebSocket and answers `/health`, `/info` and, with `--rcon-token`,
 * `/admin` (server/net/wsServer.ts, server/admin.ts).
 *
 *   --tunnel      opens a Cloudflare Quick Tunnel to the port and prints an invite link (`?server=wss://...`) to paste
 *                 to friends. No account, no port forwarding. Without cloudflared the server still runs on the LAN.
 *   --advertise   posts a heartbeat to a server list every 30 s (`<url>/servers/heartbeat`) and takes itself off the
 *                 list when it stops.
 *
 * Ctrl+C or SIGTERM tells every player the server is going, takes it off the list, stops the tunnel and exits.
 *
 * `startServer` is the same thing without the command line, for a test or another program: it returns once the port is
 * open and hands back a `close()`.
 */
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import { PVP_PROTOCOL_VERSION } from '../src/net/pvpWire';
import { createAdminHandler } from './admin';
import { parseServerConfig, USAGE, type ServerConfig } from './config';
import { WsServer } from './net/wsServer';
import { PvpServerWorld } from './sim/world';
import { startCloudflareTunnel, tunnelUrls, type Tunnel, type TunnelOptions } from './tunnel';

/** Seconds between heartbeats to the server list. Its own time to live is 90 s. */
export const HEARTBEAT_SEC = 30;
const HEARTBEAT_TIMEOUT_MS = 8000;

export interface StartOptions {
  /** Each line the server would print. Default `console.log`. */
  log?: (line: string) => void;
  /** Options for cloudflared, when the config asks for a tunnel. */
  tunnel?: TunnelOptions;
  /** Stands in for `startCloudflareTunnel`. A test hands in a fake. */
  startTunnel?: (port: number, opts: TunnelOptions) => Promise<Tunnel>;
  /** Stands in for the global `fetch`, for the heartbeat. */
  fetch?: typeof fetch;
  /** Milliseconds between heartbeats. Default 30 000. */
  heartbeatMs?: number;
  /** False: build the world but leave its clock stopped (a test steps it by hand). */
  realtime?: boolean;
}

export interface RunningServer {
  world: PvpServerWorld;
  ws: WsServer;
  /** The port that was bound: the one asked for, or the one the system gave for port 0. */
  port: number;
  host: string;
  /** `ws://127.0.0.1:<port>`, for a client on this machine. */
  localUrl: string;
  /** The address players elsewhere use: the tunnel's, or the one configured. '' when neither. */
  publicUrl: string;
  /** The link to paste to a friend, when there is a public address. */
  shareUrl: string;
  tunnel: Tunnel | null;
  /** Sends one heartbeat now. Resolves true if the list took it. */
  heartbeat(): Promise<boolean>;
  /** Stops everything and frees the port. Safe to call twice. */
  close(): Promise<void>;
}

/** This checkout's commit, for the browser's version check. 'dev' where there is no git (the Docker image). */
export function readBuildId(): string {
  if (process.env.PVP_BUILD) return process.env.PVP_BUILD.slice(0, 16);
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).toString().trim() || 'dev';
  } catch {
    return 'dev';
  }
}

/** The addresses of this machine on its networks, for the "connect from the LAN" line. */
function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

/** What a heartbeat tells the list about this server (tools/turn-worker/worker.js, `validateServer`). */
export function heartbeatBody(world: PvpServerWorld, url: string, token: string): Record<string, unknown> {
  const info = world.getServerInfo();
  return {
    url, name: info.name, mapId: info.mapId, modeId: info.mode, players: Math.min(info.players, info.maxPlayers), maxPlayers: info.maxPlayers,
    tickRate: info.tickRate, mutators: info.mutators, version: info.build, passworded: info.passworded, vehiclesEnabled: info.vehiclesEnabled,
    bots: info.bots, token,
  };
}

/**
 * Starts a server: the map, the world, the port, and (if the config asks) the tunnel and the heartbeat. Rejects if the
 * map cannot be built or the port cannot be bound. A tunnel or a list that fails is said and lived with: the match runs.
 */
export async function startServer(config: ServerConfig, opts: StartOptions = {}): Promise<RunningServer> {
  const log = opts.log ?? ((line: string) => console.log(line));
  const world = await PvpServerWorld.create(config, { log });
  let publicUrl = config.publicUrl;
  let shareUrl = publicUrl ? tunnelUrls(publicUrl.replace(/^ws/i, 'http')).shareUrl : '';
  const ws = new WsServer({
    // A few more sockets than seats: a player who finds the server full is told so in words, not just refused.
    maxClients: config.maxPlayers + 8,
    trustProxy: config.trustProxy || config.tunnel,
    getInfo: () => ({ ...world.getServerInfo(), modeId: world.config.modeId, protocol: PVP_PROTOCOL_VERSION, phase: world.mode.phase, url: publicUrl }),
    onRequest: createAdminHandler(() => world, config.rconToken),
  });
  ws.on('error', (err, client) => log(`[ws] ${client ? `client ${client.id}: ` : ''}${err.message}`));
  world.attach(ws);
  let bound: { port: number; host: string };
  try {
    bound = await ws.listen(config.port, config.host);
  } catch (err) {
    await world.close();
    throw err;
  }
  if (opts.realtime !== false) world.start();
  const localUrl = `ws://127.0.0.1:${bound.port}`;

  let tunnel: Tunnel | null = null;
  if (config.tunnel) {
    try {
      tunnel = await (opts.startTunnel ?? startCloudflareTunnel)(bound.port, { ...opts.tunnel, onExit: code => log(`[tunnel] cloudflared stopped (exit ${String(code)}). Players outside this network can no longer connect.`) });
      publicUrl = tunnel.wsUrl;
      shareUrl = tunnel.shareUrl;
    } catch (err) {
      // No tunnel is not no server: people on the same network can still play.
      log(`[tunnel] ${(err as Error).message}`);
    }
  }

  // The server list. One token for the life of the process: only it may change or remove this server's listing.
  const token = randomBytes(18).toString('base64url');
  const doFetch = opts.fetch ?? fetch;
  let listed = false, lastProblem = '';
  const beat = async (): Promise<boolean> => {
    if (!config.advertiseUrl) return false;
    if (!publicUrl) {
      if (lastProblem !== 'no-url') log('[list] Not advertised: the server has no public address. Use --tunnel, or give its wss:// address with --public-url.');
      lastProblem = 'no-url';
      return false;
    }
    try {
      const res = await doFetch(`${config.advertiseUrl}/servers/heartbeat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(heartbeatBody(world, publicUrl, token)),
        signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`the list answered ${res.status}`);
      if (!listed || lastProblem) log(`[list] Advertised on ${config.advertiseUrl} as ${publicUrl}.`);
      listed = true;
      lastProblem = '';
      return true;
    } catch (err) {
      const problem = (err as Error).message;
      // Said once, not every 30 s.
      if (problem !== lastProblem) log(`[list] Heartbeat to ${config.advertiseUrl} failed: ${problem}`);
      lastProblem = problem;
      return false;
    }
  };
  let beatTimer: ReturnType<typeof setInterval> | null = null;
  if (config.advertiseUrl) {
    void beat();
    beatTimer = setInterval(() => { void beat(); }, opts.heartbeatMs ?? HEARTBEAT_SEC * 1000);
    beatTimer.unref();
  }

  let closing: Promise<void> | null = null;
  const close = (): Promise<void> => (closing ??= (async () => {
    if (beatTimer) clearInterval(beatTimer);
    if (listed && publicUrl) {
      // Off the list now, not when its 90 s run out.
      try {
        await doFetch(`${config.advertiseUrl}/servers/heartbeat`, {
          method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: publicUrl, token }),
          signal: AbortSignal.timeout(3000),
        });
      } catch { /* the list will forget the server by itself */ }
    }
    await world.close();
    await ws.close();
    if (tunnel) await tunnel.stop();
  })());

  return {
    world, ws, port: bound.port, host: bound.host, localUrl, get publicUrl() { return publicUrl; }, get shareUrl() { return shareUrl; },
    tunnel, heartbeat: beat, close,
  };
}

/** The banner a started server prints. */
export function describeServer(s: RunningServer): string[] {
  const c = s.world.config;
  const lines = [
    `OVERPOWERED 2 ARBITRATION: ${c.name}`,
    `  ${c.modeId} on ${c.mapId}, ${c.maxPlayers} players, ${c.tickRate} ticks a second${c.bots > 0 ? `, bots fill to ${c.bots}` : ''}${c.mutators.length > 0 ? `, ${c.mutators.join(' + ')}` : ''}`,
    `  map built in ${Math.round(s.world.map.buildMs)} ms, ${s.world.map.colliderCount} colliders`,
    `  this machine:  ws://localhost:${s.port}   (http://localhost:${s.port}/info)`,
  ];
  for (const ip of lanAddresses()) lines.push(`  same network:  ws://${ip}:${s.port}`);
  if (s.publicUrl) lines.push(`  anywhere:      ${s.publicUrl}`);
  if (s.shareUrl) lines.push('', `  Invite link:   ${s.shareUrl}`, '');
  else if (!c.tunnel) lines.push('  The game\'s site is https, so players there need wss://: start with --tunnel for a link to send them.');
  if (c.rconToken) lines.push(`  admin:         POST http://localhost:${s.port}/admin with the Bearer token`);
  return lines;
}

/** The command line. Resolves with the exit code when the server has stopped, or at once for `--help` and a bad setting. */
export async function main(argv: readonly string[] = process.argv.slice(2), env: Record<string, string | undefined> = process.env): Promise<number> {
  const parsed = parseServerConfig(argv, env);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  for (const w of parsed.warnings) console.warn(`note: ${w}`);
  if (parsed.errors.length > 0) {
    for (const e of parsed.errors) console.error(`error: ${e}`);
    console.error('\nRun with --help for the options.');
    return 1;
  }
  const config = { ...parsed.config, build: readBuildId() };
  let server: RunningServer;
  try {
    server = await startServer(config);
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    console.error(e.code === 'EADDRINUSE' ? `error: port ${config.port} is already in use. Pick another with --port.` : `error: the server could not start: ${e.message}`);
    return 1;
  }
  for (const line of describeServer(server)) console.log(line);
  return new Promise<number>(resolve => {
    let stopping = false;
    const stop = (signal: string): void => {
      if (stopping) return;
      stopping = true;
      console.log(`\n${signal}: shutting down.`);
      // A server that will not stop politely is stopped anyway.
      const force = setTimeout(() => resolve(1), 8000);
      force.unref();
      void server.close().then(() => { clearTimeout(force); resolve(0); }, () => { clearTimeout(force); resolve(1); });
    };
    process.on('SIGINT', () => stop('SIGINT'));
    process.on('SIGTERM', () => stop('SIGTERM'));
  });
}

// Run as a program (`npx tsx server/index.ts`), not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().then(code => process.exit(code), err => {
    console.error(err);
    process.exit(1);
  });
}
