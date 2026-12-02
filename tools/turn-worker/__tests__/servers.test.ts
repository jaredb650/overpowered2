/**
 * The Worker's PVP server list (tools/turn-worker/worker.js): a heartbeat puts a server on it, 90 s without one takes it
 * off, a bad heartbeat is refused, a server can take itself off, and the routes that were there before still answer as
 * they did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Worker is plain JS so it can be pasted into Cloudflare's dashboard without a build step.
// @ts-expect-error standalone Worker JavaScript
import worker, { SERVER_TTL_MS, clearServers, handleRequest, serverUrl, validateServer } from '../worker.js';

const ORIGIN = 'https://jaredb650.github.io';
let ip = 0;
/** A request from an address of its own, so the rate limit counts each one alone unless a test names the address. */
function request(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`https://worker.test${path}`, {
    method,
    headers: { 'CF-Connecting-IP': `10.0.${Math.floor(ip / 250)}.${ip++ % 250}`, ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

const server = (over: Record<string, unknown> = {}) => ({
  url: 'wss://pvp.example.net', name: 'Iron Front 24/7', mapId: 'frontline', modeId: 'conquest', players: 18, maxPlayers: 32, tickRate: 30,
  mutators: ['bot_backfill'], version: 'abc1234', ...over,
});

interface Listed { url: string; name: string; players: number; ageSec: number; [key: string]: unknown }
async function list(env: object = {}): Promise<Listed[]> {
  const response = await handleRequest(request('/servers'), env);
  expect(response.status).toBe(200);
  return ((await response.json()) as { servers: Listed[] }).servers;
}
const beat = (body: unknown, env: object = {}, headers: Record<string, string> = {}): Promise<Response> =>
  handleRequest(request('/servers/heartbeat', 'POST', body, headers), env);
const leave = (body: unknown, env: object = {}): Promise<Response> => handleRequest(request('/servers/heartbeat', 'DELETE', body), env);

/** Cloudflare KV, as far as the Worker uses it: put with a TTL and metadata, get as JSON, list by prefix, delete. */
function fakeKv() {
  const data = new Map<string, { value: string; metadata: unknown; ttl: number }>();
  return {
    data,
    put: vi.fn(async (key: string, value: string, options: { expirationTtl: number; metadata: unknown }) => {
      data.set(key, { value, metadata: options.metadata, ttl: options.expirationTtl });
    }),
    get: vi.fn(async (key: string, type: string) => {
      const row = data.get(key);
      return row ? (type === 'json' ? JSON.parse(row.value) : row.value) : null;
    }),
    list: vi.fn(async ({ prefix }: { prefix: string }) => ({
      keys: [...data].filter(([key]) => key.startsWith(prefix)).map(([name, row]) => ({ name, metadata: row.metadata })), list_complete: true,
    })),
    delete: vi.fn(async (key: string) => { data.delete(key); }),
  };
}

beforeEach(() => {
  clearServers();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('POST /servers/heartbeat and GET /servers', () => {
  it('lists a server after its heartbeat, with what it said and nothing else', async () => {
    expect(await list()).toEqual([]);
    const made = await beat(server({ token: 'owner-token-1', passworded: true, vehiclesEnabled: true, bots: 4, secret: 'not kept' }));
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({ ok: true, ttlSec: 90 });
    expect(await list()).toEqual([{
      url: 'wss://pvp.example.net/', name: 'Iron Front 24/7', mapId: 'frontline', modeId: 'conquest', players: 18, maxPlayers: 32, tickRate: 30,
      mutators: ['bot_backfill'], version: 'abc1234', passworded: true, vehiclesEnabled: true, bots: 4, ageSec: 0,
    }]);
  });

  it('a second heartbeat refreshes the same entry with the new numbers', async () => {
    await beat(server());
    vi.advanceTimersByTime(30_000);
    const again = await beat(server({ players: 24, mapId: 'faultline', modeId: 'ctf' }));
    expect(again.status).toBe(200);
    const servers = await list();
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({ players: 24, mapId: 'faultline', modeId: 'ctf', ageSec: 0 });
  });

  it('sorts by players, the fullest first, and says how old each entry is', async () => {
    await beat(server({ url: 'wss://a.example.net', name: 'Quiet', players: 2 }));
    vi.advanceTimersByTime(20_000);
    await beat(server({ url: 'wss://b.example.net', name: 'Busy', players: 30 }));
    await beat(server({ url: 'ws://192.168.1.20:8080', name: 'Middling', players: 9, maxPlayers: 16 }));
    await beat(server({ url: 'wss://c.example.net', name: 'Also middling', players: 9 }));
    const servers = await list();
    expect(servers.map(s => s.name)).toEqual(['Busy', 'Also middling', 'Middling', 'Quiet']);
    expect(servers.map(s => s.ageSec)).toEqual([0, 0, 0, 20]);
    expect(servers[2]!.url).toBe('ws://192.168.1.20:8080/');
  });

  it('drops a server 90 s after its last heartbeat, and keeps one that keeps beating', async () => {
    expect(SERVER_TTL_MS).toBe(90_000);
    await beat(server({ url: 'wss://stays.example.net', name: 'Stays' }));
    await beat(server({ url: 'wss://goes.example.net', name: 'Goes' }));
    vi.advanceTimersByTime(60_000);
    await beat(server({ url: 'wss://stays.example.net', name: 'Stays' }));
    vi.advanceTimersByTime(29_000);
    expect((await list()).map(s => s.name).sort()).toEqual(['Goes', 'Stays']);
    vi.advanceTimersByTime(2000);
    expect((await list()).map(s => s.name)).toEqual(['Stays']);
    vi.advanceTimersByTime(90_000);
    expect(await list()).toEqual([]);
    // Gone is gone: its next heartbeat makes a new entry.
    expect((await beat(server({ url: 'wss://goes.example.net', name: 'Goes' }))).status).toBe(201);
  });

  it('refuses a heartbeat that is not a server', async () => {
    const bad: unknown[] = [
      server({ url: 'https://pvp.example.net' }), server({ url: 'http://pvp.example.net' }), server({ url: 'javascript:alert(1)' }),
      server({ url: 'wss://user:pass@pvp.example.net' }), server({ url: `wss://${'a'.repeat(200)}.example.net` }), server({ url: 'not a url' }), server({ url: 42 }),
      server({ name: '' }), server({ name: 'x'.repeat(49) }), server({ name: 'bell\u0007' }),
      server({ mapId: 'Front Line!' }), server({ mapId: '' }), server({ modeId: 'battle_royale' }),
      server({ players: -1 }), server({ players: 33 }), server({ players: 1.5 }), server({ players: '18' }),
      server({ maxPlayers: 0 }), server({ maxPlayers: 65 }), server({ tickRate: 5 }), server({ tickRate: 1000 }),
      server({ mutators: 'instagib' }), server({ mutators: Array(9).fill('instagib') }), server({ mutators: ['<script>'] }),
      server({ version: 'x'.repeat(41) }), server({ passworded: 'yes' }), server({ bots: 99 }), server({ token: 'short' }),
      null, [], 'text', 7,
    ];
    for (const body of bad) expect((await beat(body)).status, JSON.stringify(body)?.slice(0, 80)).toBe(400);
    expect((await beat('{')).status).toBe(400);
    expect((await beat('x'.repeat(8193))).status).toBe(413);
    expect(await list()).toEqual([]);
    for (const body of bad) expect(validateServer(body)).toBeNull();
    expect(validateServer(server())).toMatchObject({ url: 'wss://pvp.example.net/', mutators: ['bot_backfill'], passworded: false, bots: 0 });
  });

  it('reads a server address strictly: ws or wss, a host, no login, no fragment', () => {
    expect(serverUrl('wss://pvp.example.net')).toBe('wss://pvp.example.net/');
    expect(serverUrl(' ws://127.0.0.1:8080/#frag ')).toBe('ws://127.0.0.1:8080/');
    expect(serverUrl('wss://pvp.example.net/room?x=1')).toBe('wss://pvp.example.net/room?x=1');
    for (const bad of ['https://pvp.example.net', 'wss://', 'wss://u:p@host', 'ftp://host', '', null, undefined, 5]) expect(serverUrl(bad)).toBeNull();
  });

  it('answers only GET on the list and only POST or DELETE on the heartbeat', async () => {
    expect((await handleRequest(request('/servers', 'POST', server()), {})).status).toBe(405);
    expect((await handleRequest(request('/servers', 'DELETE', server()), {})).status).toBe(405);
    expect((await handleRequest(request('/servers/heartbeat'), {})).status).toBe(405);
    expect((await handleRequest(request('/servers/heartbeat', 'PUT', server()), {})).status).toBe(405);
    expect((await handleRequest(request('/servers/other'), {})).status).toBe(404);
  });

  it('limits heartbeats from one address to 30 a minute', async () => {
    const from = { 'CF-Connecting-IP': 'one-busy-host' };
    let last: Response | undefined;
    for (let i = 0; i < 31; i++) last = await beat(server(), {}, from);
    expect(last!.status).toBe(429);
    // Another address is not held up by it.
    expect((await beat(server())).status).toBe(200);
  });

  it('holds at most 200 servers in memory, and makes room as old ones expire', async () => {
    for (let i = 0; i < 200; i++) expect((await beat(server({ url: `wss://s${i}.example.net`, name: `S${i}` }))).status).toBe(201);
    expect((await beat(server({ url: 'wss://late.example.net', name: 'Late' }))).status).toBe(503);
    // One already listed still refreshes.
    expect((await beat(server({ url: 'wss://s7.example.net', name: 'S7' }))).status).toBe(200);
    expect(await list()).toHaveLength(200);
    vi.advanceTimersByTime(91_000);
    expect((await beat(server({ url: 'wss://late.example.net', name: 'Late' }))).status).toBe(201);
    expect((await list()).map(s => s.name)).toEqual(['Late']);
  });
});

describe('DELETE /servers/heartbeat', () => {
  it('takes a server off the list by its address', async () => {
    await beat(server());
    await beat(server({ url: 'wss://other.example.net', name: 'Other' }));
    const gone = await leave({ url: 'wss://pvp.example.net' });
    expect(gone.status).toBe(200);
    expect(await gone.json()).toEqual({ removed: 1 });
    expect((await list()).map(s => s.name)).toEqual(['Other']);
    // Not there: nothing to do, and no error.
    expect(await (await leave({ url: 'wss://pvp.example.net' })).json()).toEqual({ removed: 0 });
    expect((await leave({ url: 'https://pvp.example.net' })).status).toBe(400);
    expect((await leave({})).status).toBe(400);
    expect((await leave('{')).status).toBe(400);
  });

  it('a listing made with a token answers only to that token', async () => {
    expect((await beat(server({ token: 'owner-token-1' }))).status).toBe(201);
    expect((await beat(server({ players: 1, token: 'someone-else-9' }))).status).toBe(403);
    expect((await beat(server({ players: 1 }))).status).toBe(403);
    expect((await leave({ url: 'wss://pvp.example.net' })).status).toBe(403);
    expect((await leave({ url: 'wss://pvp.example.net', token: 'someone-else-9' })).status).toBe(403);
    expect((await list())[0]).toMatchObject({ players: 18 });
    expect(JSON.stringify(await list())).not.toContain('owner-token-1');
    expect((await beat(server({ players: 20, token: 'owner-token-1' }))).status).toBe(200);
    expect(await (await leave({ url: 'wss://pvp.example.net', token: 'owner-token-1' })).json()).toEqual({ removed: 1 });
    expect(await list()).toEqual([]);
  });

  it('a later heartbeat cannot put a token on a listing made without one', async () => {
    await beat(server());
    expect((await beat(server({ token: 'squatter-token' }))).status).toBe(200);
    // The first owner, who has no token, still speaks for it.
    expect((await beat(server({ players: 3 }))).status).toBe(200);
    expect(await (await leave({ url: 'wss://pvp.example.net' })).json()).toEqual({ removed: 1 });
  });
});

describe('with SERVERS_KV bound', () => {
  it('keeps each server under its own key for 90 s, and reads the list from the keys\' metadata', async () => {
    const env = { SERVERS_KV: fakeKv() };
    expect((await beat(server({ token: 'owner-token-1' }), env)).status).toBe(201);
    expect((await beat(server({ url: 'wss://b.example.net', name: 'Busy', players: 30 }), env)).status).toBe(201);
    expect(env.SERVERS_KV.put).toHaveBeenCalledTimes(2);
    const kept = env.SERVERS_KV.data.get('srv:wss://pvp.example.net/')!;
    expect(kept.ttl).toBe(90);
    expect(kept.metadata).toMatchObject({ url: 'wss://pvp.example.net/', players: 18, seenAt: Date.now() });
    expect(JSON.stringify(kept.metadata)).not.toContain('owner-token-1');
    expect(JSON.parse(kept.value).token).toBe('owner-token-1');
    expect((await list(env)).map(s => s.name)).toEqual(['Busy', 'Iron Front 24/7']);
    // Nothing went to the isolate's own list.
    expect(await list()).toEqual([]);
  });

  it('leaves out an entry the KV has not yet expired, and deletes on request', async () => {
    const env = { SERVERS_KV: fakeKv() };
    await beat(server({ token: 'owner-token-1' }), env);
    expect((await beat(server({ token: 'someone-else-9' }), env)).status).toBe(403);
    expect((await leave({ url: 'wss://pvp.example.net', token: 'someone-else-9' }, env)).status).toBe(403);
    vi.advanceTimersByTime(91_000);
    expect(env.SERVERS_KV.data.size).toBe(1);
    expect(await list(env)).toEqual([]);
    await beat(server({ token: 'owner-token-1' }), env);
    expect(await (await leave({ url: 'wss://pvp.example.net', token: 'owner-token-1' }, env)).json()).toEqual({ removed: 1 });
    expect(env.SERVERS_KV.delete).toHaveBeenCalledWith('srv:wss://pvp.example.net/');
    expect(await list(env)).toEqual([]);
  });
});

describe('origins', () => {
  it('lets the game\'s page read the list, and a server with no page at all write to it', async () => {
    await beat(server());
    const fromPage = await handleRequest(request('/servers', 'GET', undefined, { Origin: ORIGIN }), {});
    expect(fromPage.status).toBe(200);
    expect(fromPage.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(fromPage.headers.get('Cache-Control')).toBe('no-store');
    expect((await handleRequest(request('/servers', 'GET', undefined, { Origin: 'http://localhost:5173' }), {})).status).toBe(200);
    expect((await handleRequest(request('/servers', 'GET', undefined, { Origin: 'https://evil.test' }), {})).status).toBe(403);
    expect((await beat(server(), {}, { Origin: 'https://evil.test' })).status).toBe(403);
  });

  it('a preflight on the list\'s paths allows DELETE; on the old paths it says what it always said', async () => {
    for (const path of ['/servers', '/servers/heartbeat']) {
      const preflight = await handleRequest(request(path, 'OPTIONS', undefined, { Origin: ORIGIN }), {});
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, DELETE, OPTIONS');
    }
    for (const path of ['/', '/log', '/logs']) {
      const preflight = await handleRequest(request(path, 'OPTIONS', undefined, { Origin: ORIGIN }), {});
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, OPTIONS');
      expect(preflight.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type, Authorization');
    }
  });
});

describe('the routes that were there before', () => {
  const event = { session: 'test-session', at: 1, build: 'abc1234', mode: 'crucible', role: 'solo', lobby: '', browser: 'Chromium', os: 'Linux', memory: 'unknown', code: 'BOOT_OK', message: 'Game loaded.', stack: '', detail: '' };
  function logEnv() {
    const statements: { sql: string; values: unknown[] }[] = [];
    const db = {
      prepare(sql: string) {
        return { bind(...values: unknown[]) { const stmt = { sql, values, all: async () => ({ results: [] }), run: vi.fn() }; statements.push(stmt); return stmt; } };
      },
      batch: vi.fn(async () => []),
    };
    return { LOG_DB: db, LOG_READ_KEY: 'test-only-read-secret', statements };
  }

  it('POST /log still stores a validated event', async () => {
    const env = logEnv();
    const response = await handleRequest(request('/log', 'POST', { events: [event] }, { Origin: ORIGIN }), env);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: 1 });
    expect(env.LOG_DB.batch).toHaveBeenCalledOnce();
    expect((await handleRequest(request('/log', 'POST', { events: [{ ...event, extra: 1 }] }), env)).status).toBe(400);
    expect((await handleRequest(request('/log'), env)).status).toBe(405);
  });

  it('GET /logs still needs its key', async () => {
    const env = logEnv();
    expect((await handleRequest(request('/logs'), env)).status).toBe(401);
    expect((await handleRequest(request('/logs?limit=2', 'GET', undefined, { Authorization: `Bearer ${env.LOG_READ_KEY}` }), env)).status).toBe(200);
  });

  it('/ still mints TURN credentials, and says so when the key is not set', async () => {
    const unset = await handleRequest(request('/'), {});
    expect(unset.status).toBe(500);
    expect(await unset.json()).toEqual({ error: 'TURN_KEY_ID or TURN_KEY_API_TOKEN is not set' });
    const upstream = vi.fn(async () => new Response('{"iceServers":[{"urls":"stun:stun.example.net"}]}', { status: 200 }));
    vi.stubGlobal('fetch', upstream);
    try {
      const minted = await handleRequest(request('/', 'POST', undefined, { Origin: ORIGIN }), { TURN_KEY_ID: 'key-id', TURN_KEY_API_TOKEN: 'key-token' });
      expect(minted.status).toBe(200);
      expect(await minted.json()).toEqual({ iceServers: [{ urls: 'stun:stun.example.net' }] });
      expect(String((upstream.mock.calls[0] as unknown[])[0])).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers');
    } finally {
      vi.unstubAllGlobals();
    }
    expect((await handleRequest(request('/', 'DELETE'), {})).status).toBe(405);
    expect((await handleRequest(request('/nowhere'), {})).status).toBe(404);
  });

  it('the Worker still exports fetch and the nightly clean-up', async () => {
    expect(worker.fetch).toBe(handleRequest);
    const env = logEnv();
    await worker.scheduled({}, env);
    expect(env.statements.at(-1)!.sql).toContain('DELETE');
  });
});
