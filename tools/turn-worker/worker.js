// One Worker for TURN credentials, anonymous diagnostics and the PVP server list. See docs/notes/coop.md.
// Secrets: TURN_KEY_ID, TURN_KEY_API_TOKEN, LOG_READ_KEY. D1 binding: LOG_DB.
// ALLOWED_ORIGINS defaults to the GitHub Pages origin; localhost is also allowed.
// Optional KV binding: SERVERS_KV, the PVP server list (docs/proposals/pvp.md 8.2). Without it the list is kept in this
// isolate's memory, which is enough for local dev and tests and forgets on a restart.
const MAX_BYTES = 8192;
const RETENTION_MS = 30 * 86400000;
const counters = new Map(); // short-lived SHA-256 IP digests only, never persisted
const fields = { session: 64, build: 40, mode: 32, role: 5, lobby: 64, browser: 16, os: 16, memory: 8, code: 64, message: 240, stack: 800, detail: 300 };
export function validateEvent(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return false;
  if (Object.keys(event).some(k => k !== 'at' && !Object.hasOwn(fields, k))) return false;
  if (!Number.isSafeInteger(event.at) || event.at < 0) return false;
  if (!Object.entries(fields).every(([key, max]) => typeof event[key] === 'string' && event[key].length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(event[key]))) return false;
  return /^[a-zA-Z0-9-]{8,64}$/.test(event.session) && /^[A-Z][A-Z0-9_]{1,63}$/.test(event.code)
    && ['solo', 'host', 'guest'].includes(event.role) && /^(?:[a-f0-9]{64})?$/.test(event.lobby)
    && ['Firefox', 'Edge', 'Chromium', 'Safari', 'Other'].includes(event.browser)
    && ['Android', 'iOS', 'Windows', 'macOS', 'Linux', 'Other'].includes(event.os)
    && ['low', 'medium', 'high', 'unknown'].includes(event.memory);
}
async function limitedBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) throw new RangeError('size');
  const reader = request.body?.getReader();
  if (!reader) return '';
  let size = 0;
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new RangeError('size'); }
    chunks.push(value);
  }
  const all = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder().decode(all);
}
function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(a), bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}
async function rateLimited(request, bucket = 'log', maxPerMin = 30) {
  const now = Date.now();
  for (const [key, value] of counters) if (now >= value.until) counters.delete(key);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${bucket}:${Math.floor(now / 60000)}:${request.headers.get('CF-Connecting-IP') || 'unknown'}`));
  const key = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  // Bound isolate memory via FIFO eviction rather than locking out all legitimate players globally.
  while (counters.size >= 4096 && !counters.has(key)) counters.delete(counters.keys().next().value);
  const value = counters.get(key) || { n: 0, until: now + 60000 };
  value.n++; counters.set(key, value); return value.n > maxPerMin;
}
// ---- The PVP server list: dedicated servers say they are up every few seconds, the game's browser asks who is. ----
export const SERVER_TTL_MS = 90000;
const SERVER_MAX = 200;
const SERVER_MODES = ['tdm', 'ffa', 'cp5', 'attack_defend', 'conquest', 'koth', 'ctf', 'demolish'];
const KV_PREFIX = 'srv:';
const servers = new Map(); // url -> { entry, token }, used when no SERVERS_KV is bound
const plainText = (v, max) => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(v);
const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
/** A server's own address as the list keeps it, or null: ws:// or wss://, a host, no login, no fragment, at most 160 long. */
export function serverUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 160) return null;
  let url;
  try { url = new URL(raw.trim()); } catch { return null; }
  if ((url.protocol !== 'ws:' && url.protocol !== 'wss:') || !url.hostname || url.username || url.password) return null;
  url.hash = '';
  const text = url.toString();
  return text.length <= 160 ? text : null;
}
/**
 * A heartbeat's body made into a list entry, or null if any of it is out of bounds. Fields it does not know are dropped,
 * so a newer server can say more without being refused.
 */
export function validateServer(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const url = serverUrl(body.url);
  const name = plainText(body.name, 48) ? body.name.trim() : '';
  if (!url || !name) return null;
  if (typeof body.mapId !== 'string' || !/^[a-z0-9_]{1,32}$/.test(body.mapId) || !SERVER_MODES.includes(body.modeId)) return null;
  if (!whole(body.maxPlayers, 1, 64) || !whole(body.players, 0, body.maxPlayers) || !whole(body.tickRate, 10, 128)) return null;
  const mutators = body.mutators ?? [];
  if (!Array.isArray(mutators) || mutators.length > 8 || !mutators.every(m => typeof m === 'string' && /^[a-z0-9_]{1,20}$/.test(m))) return null;
  const version = body.version ?? '';
  if (!plainText(version, 40)) return null;
  for (const flag of ['passworded', 'vehiclesEnabled']) if (body[flag] !== undefined && typeof body[flag] !== 'boolean') return null;
  if (body.bots !== undefined && !whole(body.bots, 0, 64)) return null;
  if (body.token !== undefined && !(typeof body.token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.token))) return null;
  return {
    url, name, mapId: body.mapId, modeId: body.modeId, players: body.players, maxPlayers: body.maxPlayers, tickRate: body.tickRate,
    mutators: [...new Set(mutators)], version, passworded: body.passworded === true, vehiclesEnabled: body.vehiclesEnabled === true, bots: body.bots ?? 0,
  };
}
/** Forgets every server kept in memory. For tests and local dev: a bound KV is not touched. */
export function clearServers() { servers.clear(); }
const fresh = (record, now) => !!record && Number.isFinite(record.entry?.seenAt) && now - record.entry.seenAt <= SERVER_TTL_MS && now >= record.entry.seenAt - 60000;
async function readServer(env, url, now) {
  if (!env.SERVERS_KV) {
    const record = servers.get(url);
    if (record && !fresh(record, now)) servers.delete(url);
    return fresh(record, now) ? record : null;
  }
  const record = await env.SERVERS_KV.get(KV_PREFIX + url, 'json');
  return fresh(record, now) ? record : null;
}
async function listServers(env, now) {
  const found = [];
  if (!env.SERVERS_KV) {
    for (const [url, record] of servers) {
      if (fresh(record, now)) found.push(record.entry);
      else servers.delete(url);
    }
    return found;
  }
  // The entry rides in each key's metadata, so one list call reads the whole directory. KV drops a key some time after its
  // 90 s are up, not on the second: `fresh` is what keeps a stale one off the list.
  let cursor;
  do {
    const page = await env.SERVERS_KV.list({ prefix: KV_PREFIX, cursor });
    for (const key of page.keys) if (fresh({ entry: key.metadata }, now)) found.push(key.metadata);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && found.length < SERVER_MAX);
  return found;
}
async function writeServer(env, record) {
  if (!env.SERVERS_KV) { servers.set(record.entry.url, record); return; }
  await env.SERVERS_KV.put(KV_PREFIX + record.entry.url, JSON.stringify(record), { expirationTtl: Math.ceil(SERVER_TTL_MS / 1000), metadata: record.entry });
}
async function dropServer(env, url) {
  if (!env.SERVERS_KV) { servers.delete(url); return; }
  await env.SERVERS_KV.delete(KV_PREFIX + url);
}
/** May this request speak for the listing? One made with a token answers only to that token; one made without, to anyone. */
const ownsServer = (record, token) => !record.token || (typeof token === 'string' && timingSafeEqualStr(record.token, token));
async function handleServers(request, env, url, respond) {
  const now = Date.now();
  if (url.pathname === '/servers') {
    if (request.method !== 'GET') return respond({ error: 'Method' }, 405);
    if (await rateLimited(request, 'servers', 60)) return respond({ error: 'Rate limit' }, 429);
    const list = (await listServers(env, now)).slice(0, SERVER_MAX)
      .map(({ seenAt, ...entry }) => ({ ...entry, ageSec: Math.max(0, Math.round((now - seenAt) / 1000)) }))
      .sort((a, b) => b.players - a.players || a.name.localeCompare(b.name) || a.url.localeCompare(b.url));
    return respond({ servers: list, ttlSec: SERVER_TTL_MS / 1000 });
  }
  if (request.method !== 'POST' && request.method !== 'DELETE') return respond({ error: 'Method' }, 405);
  if (await rateLimited(request, 'beat', 30)) return respond({ error: 'Rate limit' }, 429);
  let body;
  try { body = JSON.parse(await limitedBody(request)); }
  catch (error) { return respond({ error: error instanceof RangeError ? 'Request too large' : 'Invalid JSON' }, error instanceof RangeError ? 413 : 400); }
  if (request.method === 'DELETE') {
    const address = serverUrl(body?.url);
    if (!address) return respond({ error: 'Invalid server' }, 400);
    const record = await readServer(env, address, now);
    if (!record) return respond({ removed: 0 });
    if (!ownsServer(record, body.token)) return respond({ error: 'Forbidden' }, 403);
    await dropServer(env, address);
    return respond({ removed: 1 });
  }
  const entry = validateServer(body);
  if (!entry) return respond({ error: 'Invalid server' }, 400);
  const record = await readServer(env, entry.url, now);
  if (record && !ownsServer(record, body.token)) return respond({ error: 'Forbidden' }, 403);
  // The memory list is bounded; a KV's is bounded by what a read of it will list.
  if (!record && !env.SERVERS_KV && servers.size >= SERVER_MAX && (await listServers(env, now)).length >= SERVER_MAX) return respond({ error: 'Directory full' }, 503);
  // The token is the one the listing was made with: a later heartbeat cannot add one and lock the first owner out.
  await writeServer(env, { entry: { ...entry, seenAt: now }, token: record ? record.token : body.token ?? '' });
  return respond({ ok: true, ttlSec: SERVER_TTL_MS / 1000 }, record ? 200 : 201);
}
export async function handleRequest(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || 'https://jaredb650.github.io').split(',').map(s => s.trim());
  const ok = !origin || allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const url = new URL(request.url);
  // The server list's two paths also take DELETE (a server going down). Every other path answers as it always has.
  const directory = url.pathname === '/servers' || url.pathname === '/servers/heartbeat';
  const cors = { 'Access-Control-Allow-Origin': ok ? origin || '*' : 'null', 'Access-Control-Allow-Methods': directory ? 'GET, POST, DELETE, OPTIONS' : 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization', Vary: 'Origin', 'Cache-Control': 'no-store' };
  const respond = (body, status = 200) => json(body, status, cors);
  if (!ok) return respond({ error: 'Forbidden' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    if (directory) return await handleServers(request, env, url, respond);
    if (url.pathname === '/logs') {
      if (request.method !== 'GET') return respond({ error: 'Method' }, 405);
      const auth = request.headers.get('Authorization') || '';
      if (!env.LOG_READ_KEY || !timingSafeEqualStr(auth, `Bearer ${env.LOG_READ_KEY}`)) return respond({ error: 'Unauthorized' }, 401);
      if (!env.LOG_DB) return respond({ error: 'LOG_DB is not bound' }, 503);
      const since = url.searchParams.get('since');
      const time = since ? (/^\d+$/.test(since) ? Number(since) : Date.parse(since)) : Date.now() - 86400000;
      const limit = Number(url.searchParams.get('limit') || 200);
      if (!Number.isFinite(time) || !Number.isInteger(limit) || limit < 1 || limit > 1000) return respond({ error: 'Invalid since or limit' }, 400);
      const result = await env.LOG_DB.prepare('SELECT id, received_at, event FROM events WHERE received_at >= ? AND received_at >= ? ORDER BY received_at DESC, id DESC LIMIT ?')
        .bind(time, Date.now() - RETENTION_MS, limit).all();
      return respond({ events: result.results.map(row => ({ id: row.id, receivedAt: row.received_at, ...JSON.parse(row.event) })), limit });
    }
    if (url.pathname === '/log') {
      if (request.method !== 'POST') return respond({ error: 'Method' }, 405);
      if (await rateLimited(request, 'log', 30)) return respond({ error: 'Rate limit' }, 429);
      let body;
      try { body = JSON.parse(await limitedBody(request)); }
      catch (error) { return respond({ error: error instanceof RangeError ? 'Request too large' : 'Invalid JSON' }, error instanceof RangeError ? 413 : 400); }
      if (!body || Object.keys(body).some(k => k !== 'events') || !Array.isArray(body.events) || !body.events.length || body.events.length > 5 || !body.events.every(validateEvent)) return respond({ error: 'Invalid events' }, 400);
      if (!env.LOG_DB) return respond({ error: 'LOG_DB is not bound' }, 503);
      const now = Date.now();
      await env.LOG_DB.batch([
        env.LOG_DB.prepare('DELETE FROM events WHERE received_at < ?').bind(now - RETENTION_MS),
        ...body.events.map(event => env.LOG_DB.prepare('INSERT INTO events (received_at, event) VALUES (?, ?)').bind(now, JSON.stringify(event))),
      ]);
      return respond({ accepted: body.events.length }, 202);
    }
    if (url.pathname !== '/') return respond({ error: 'Not found' }, 404);
    if (!['GET', 'POST'].includes(request.method)) return respond({ error: 'Method' }, 405);
    if (await rateLimited(request, 'turn', 20)) return respond({ error: 'Rate limit' }, 429);
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return json({ error: 'TURN_KEY_ID or TURN_KEY_API_TOKEN is not set' }, 500, cors);
    const answer = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      // A day: longer than any session. The game asks again after an hour anyway.
      body: JSON.stringify({ ttl: 86400 }),
    });
    if (!answer.ok) return json({ error: `Cloudflare TURN answered ${answer.status}` }, 502, cors);
    return new Response(await answer.text(), { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch { return respond({ error: 'Service unavailable' }, 503); }
}
export default {
  fetch: handleRequest,
  async scheduled(_controller, env) {
    if (env.LOG_DB) await env.LOG_DB.prepare('DELETE FROM events WHERE received_at < ?').bind(Date.now() - RETENTION_MS).run();
  },
};

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}
