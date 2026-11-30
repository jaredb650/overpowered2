/**
 * Running a server while it is up (docs/proposals/pvp.md section 8.2): the same handful of commands from two doors.
 *
 *   chat   `/login <password>` once, then `/map sandglass`, `/mode cp5`, `/kick 3`, `/bots 8` and the rest. Only a player
 *          who has logged in with the server's admin password may use them; `/help` and `/status` are for anyone.
 *   HTTP   `POST /admin` with `Authorization: Bearer <token>` and the command as the body (plain text, or JSON
 *          `{ "command": "map sandglass tdm" }`). The door exists only when the server was started with `--rcon-token`;
 *          without one every request is refused.
 *
 *   map <id> [mode]      load a map (and a mode) and start a match on it
 *   mode <id>            another mode on this map
 *   kick <slot|name>     remove a player
 *   bots <n>             bots keep the server at least this full (0: none)
 *   restart              start the match again
 *   scramble             deal the teams again, and restart
 *   mutator <id> on|off  instagib, no_streaks, pure_killstreaks ... from the next match
 *   say <text>           a line from the server to everyone
 *   status               the map, the mode and who is on
 */
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MUTATOR_IDS, normalizeMapId, normalizeModeId, normalizeMutator } from './config';
import { PVP_MODE_IDS } from './modes';
import { LOADABLE_MAP_IDS } from './mapLoader';
import type { PvpServerWorld, ServerPlayer } from './sim/world';

export interface AdminResult { ok: boolean; message: string }

export const ADMIN_HELP = 'map <id> [mode] · mode <id> · kick <slot|name> · bots <n> · restart · scramble · mutator <id> on|off · say <text> · status';
/** What a player who is not an admin may ask. */
const OPEN_COMMANDS = new Set(['help', 'status', 'login']);
const MAX_BODY_BYTES = 4096;

const no = (message: string): AdminResult => ({ ok: false, message });
const yes = (message: string): AdminResult => ({ ok: true, message });

function findPlayer(world: PvpServerWorld, who: string): ServerPlayer | null {
  if (/^\d+$/.test(who)) return world.players[Number(who)] ?? null;
  const name = who.toLowerCase();
  const all = world.everyone();
  return all.find(p => p.name.toLowerCase() === name) ?? all.find(p => p.name.toLowerCase().startsWith(name)) ?? null;
}

const onOff = (word: string | undefined): boolean | null => {
  const w = (word ?? 'on').toLowerCase();
  return ['on', '1', 'true', 'yes'].includes(w) ? true : ['off', '0', 'false', 'no'].includes(w) ? false : null;
};

/** Runs one command, with or without its leading slash. Never throws. */
export async function runAdminCommand(world: PvpServerWorld, line: string): Promise<AdminResult> {
  const words = line.trim().replace(/^\//, '').split(/\s+/).filter(Boolean);
  const command = (words[0] ?? '').toLowerCase();
  const args = words.slice(1);
  try {
    switch (command) {
      case '':
      case 'help':
        return yes(ADMIN_HELP);
      case 'status': {
        const info = world.getServerInfo();
        const names = world.everyone().map(p => `${p.slot}:${p.name}${p.bot ? '*' : ''}`).join(' ');
        return yes(`${info.name}: ${info.mode} on ${info.mapId}, ${info.players}/${info.maxPlayers} (${info.bots} bots), ${world.mode.phase}. ${names}`);
      }
      case 'map': {
        const mapId = normalizeMapId(args[0]);
        if (!mapId) return no(`No such map. The maps are ${LOADABLE_MAP_IDS.join(', ')}.`);
        const modeId = args[1] ? normalizeModeId(args[1]) : world.config.modeId;
        if (!modeId) return no(`No such mode. The modes are ${PVP_MODE_IDS.join(', ')}.`);
        return (await world.changeMap(mapId, modeId)) ? yes(`Loading ${mapId} (${modeId}).`) : no(`${mapId} could not be loaded.`);
      }
      case 'mode': {
        const modeId = normalizeModeId(args[0]);
        if (!modeId) return no(`No such mode. The modes are ${PVP_MODE_IDS.join(', ')}.`);
        return (await world.changeMap(world.config.mapId, modeId)) ? yes(`Mode is now ${modeId}.`) : no('The mode could not be changed.');
      }
      case 'kick': {
        if (!args[0]) return no('kick <slot|name>');
        const p = findPlayer(world, args[0]);
        if (!p) return no(`Nobody is called ${args[0]}.`);
        const name = p.name;
        world.kick(p.slot, 'kicked', args.slice(1).join(' ') || 'Removed by an admin.');
        return yes(`${name} was removed.`);
      }
      case 'bots': {
        const n = Number(args[0]);
        if (!Number.isInteger(n) || n < 0 || n > 64) return no('bots <0..64>');
        world.setBots(n);
        return yes(`Bots keep the server at least ${world.botFloor} full. ${world.botCount} are in now.`);
      }
      case 'restart':
        world.restart();
        return yes('The match starts again.');
      case 'scramble':
        world.scramble();
        return yes('Teams dealt again.');
      case 'say': {
        const text = args.join(' ');
        if (!text) return no('say <text>');
        world.announce(text);
        return yes('Said.');
      }
      case 'mutator':
      case 'instagib': {
        // `/instagib on` is `/mutator instagib on`.
        const id = normalizeMutator(command === 'instagib' ? 'instagib' : args[0]);
        const on = onOff(command === 'instagib' ? args[0] : args[1]);
        if (!id || on === null) return no(`mutator <${MUTATOR_IDS.join('|')}> on|off`);
        world.setMutator(id, on);
        if (id === 'bot_backfill') world.setBots(on ? world.botFloor || 8 : 0);
        return yes(`${id} is ${on ? 'on' : 'off'} from the next match.`);
      }
      default:
        return no(`'${command}' is not a command. ${ADMIN_HELP}`);
    }
  } catch (err) {
    return no(`The command failed: ${(err as Error).message}`);
  }
}

/** Compares two secrets in the same time whether or not they match. */
export function sameSecret(given: string, wanted: string): boolean {
  const a = Buffer.from(given, 'utf8'), b = Buffer.from(wanted, 'utf8');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/**
 * A chat line that starts with a slash. `/login <password>` makes the player an admin for as long as they are connected;
 * everything but `/help` and `/status` then needs that. The answer goes to that player alone. Always true: a line that
 * starts with a slash is never shown to the room, so a mistyped password is not either.
 */
export function handleChatCommand(world: PvpServerWorld, player: ServerPlayer, text: string): boolean {
  const words = text.trim().replace(/^\//, '').split(/\s+/);
  const command = (words[0] ?? '').toLowerCase();
  if (command === 'login') {
    const password = world.config.adminPassword;
    if (!password) world.notify(player.slot, 'This server has no admin password set.');
    else if (sameSecret(words.slice(1).join(' '), password)) {
      player.admin = true;
      world.notify(player.slot, 'Logged in. /help lists the commands.');
    } else world.notify(player.slot, 'Wrong password.');
    return true;
  }
  if (!OPEN_COMMANDS.has(command) && !player.admin) {
    world.notify(player.slot, 'That needs an admin. /login <password> first.');
    return true;
  }
  void runAdminCommand(world, text).then(result => world.notify(player.slot, result.message));
  return true;
}

function reply(res: ServerResponse, status: number, body: AdminResult, extra: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*', ...extra,
  });
  res.end(text);
}

/**
 * The `/admin` route, for `WsServerOptions.onRequest`. Answers true for a request it has taken (any to `/admin`), false
 * for everything else, which the WebSocket server then handles as usual. `world` is asked for each time, so a handler
 * made before the world exists still works.
 */
export function createAdminHandler(world: () => PvpServerWorld | null, token: string): (req: IncomingMessage, res: ServerResponse) => boolean {
  return (req, res) => {
    if ((req.url ?? '/').split('?')[0] !== '/admin') return false;
    if (!token) { reply(res, 403, no('The admin door is shut: the server was started without --rcon-token.')); return true; }
    const auth = req.headers.authorization ?? '';
    const given = /^Bearer\s+(.+)$/i.exec(Array.isArray(auth) ? auth[0] ?? '' : auth)?.[1]?.trim() ?? '';
    if (!sameSecret(given, token)) { reply(res, 401, no('A Bearer token is needed.'), { 'WWW-Authenticate': 'Bearer' }); return true; }
    if (req.method !== 'POST') { reply(res, 405, no('POST the command.'), { Allow: 'POST' }); return true; }
    const chunks: Buffer[] = [];
    let size = 0, over = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { over = true; return; }
      chunks.push(chunk);
    });
    req.on('error', () => { if (!res.headersSent) reply(res, 400, no('The request broke off.')); });
    req.on('end', () => {
      if (over) return reply(res, 413, no('The command is too long.'));
      const text = Buffer.concat(chunks).toString('utf8').trim();
      let command = text;
      if (text.startsWith('{')) {
        try {
          const json = JSON.parse(text) as { command?: unknown };
          command = typeof json.command === 'string' ? json.command : '';
        } catch {
          return reply(res, 400, no('The body is not JSON.'));
        }
      }
      const target = world();
      if (!target) return reply(res, 503, no('The server is still starting.'));
      void runAdminCommand(target, command).then(result => reply(res, result.ok ? 200 : 400, result));
    });
    return true;
  };
}
