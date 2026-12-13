import { gpuModel } from '../../src/core/perfDevice.ts';

const origins = new Set(['https://overpowered2.com', 'https://www.overpowered2.com']);
const common = {
  session: /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  build: /^[a-f0-9]{7}$/, browser: /^(Edge|Opera|Firefox|Samsung|Chrome|Safari|Other)$/,
  os: /^(Android|iOS|ChromeOS|Windows|macOS|Linux|Other)$/, major: 1000,
  cores: 256, ram: 1024, gpu: /^[a-zA-Z0-9 -]{1,48}$/,
  screenW: 65536, screenH: 65536, width: 65536, height: 65536, quality: 3,
  role: /^(solo|host|guest|pvp)$/, kind: /^(ready|play)$/,
  map: /^(crucible|killhouse|outpost|fort|holdfast|office|range|annex|rooftop|chancery|bank|desert|badlands|endless_war|dogfight|airbase|strait|halcyon|openmind|sump_rim|sump_works|sump_deep|sump_kettle|proving_ground|sandglass|abattoir|spindle|skyline_pvp|faultline|frontline)$/,
  contract: /^(campaign|foreclosure|quiet_title|bank_run|desert_raid|crossfire|crossfire_strait|crossfire_halcyon|crossfire_return|deprecation|sump|sump_works|sump_deep|sump_kettle|crucible|outpost|rooftop|badlands|endless_war|dogfight|defense|proving_ground|retraining)$/,
};
const play = { ...common, frames: 16384, durationMs: 3600000, fps: 2000, low: 2000, worstMs: 3600000,
  spikes: 16384, cpuMs: 3600000, draws: 1000000, enemies: 100000, ping: 60000 };

export function valid(row) {
  if (!row || typeof row !== 'object') return false;
  const schema = row.kind === 'play' ? play : common;
  if (Object.keys(row).length !== Object.keys(schema).length) return false;
  for (const [k, rule] of Object.entries(schema)) {
    const value = row[k];
    if (rule instanceof RegExp) {
      if (typeof value !== 'string' || !rule.test(value)) return false;
    } else if (!Number.isFinite(value) || value < (k === 'ping' ? -1 : 0) || value > rule) return false;
  }
  if (gpuModel(row.gpu) !== row.gpu || !Number.isInteger(row.quality)) return false;
  return row.kind === 'ready' || (row.frames >= 1 && row.durationMs >= 1999 && row.spikes <= row.frames
    && row.low <= row.fps + 0.1 && Math.abs(row.fps - row.frames * 1000 / row.durationMs) < 1);
}

const headers = { 'Cache-Control': 'private, no-store' };
const reply = status => new Response(null, { status, headers });
const bytes = text => new TextEncoder().encode(text);
const retention = 30 * 86400000;

async function reports(request, env, url) {
  const key = env.READ_KEY;
  const auth = bytes(request.headers.get('Authorization') || '');
  const expected = bytes('Bearer ' + key);
  if (!key || auth.length !== expected.length || !crypto.subtle.timingSafeEqual(auth, expected)) return reply(401);
  // Newest first. Keep the entire validated sample in metadata so a single R2 list reads a page.
  const page = await env.REPORTS.list({ prefix: 'v1/', include: ['customMetadata'], limit: 250,
    cursor: url.searchParams.get('cursor') || undefined });
  const rows = [];
  for (const object of page.objects) {
    const at = object.uploaded.getTime();
    if (at > Date.now() - retention) rows.push({ at, ...JSON.parse(object.customMetadata.row) });
  }
  return Response.json({ rows, cursor: page.truncated ? page.cursor : null }, { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/reports' && request.method === 'GET') return reports(request, env, url);
    if (url.pathname !== '/sample' || request.method !== 'POST') return reply(404);
    const origin = request.headers.get('Origin');
    if (!origins.has(origin)) return reply(403);
    const ok = () => new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Origin': origin } });
    // Only Cloudflare's edge can set request.cf. Drop unknown locations as well as Puerto Rico.
    const country = request.cf?.country;
    if (!country || country === 'PR' || country === 'XX' || country === 'T1') return ok();
    if (!/^text\/plain(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return reply(415);
    const length = Number(request.headers.get('Content-Length'));
    if (!(length > 0 && length <= 1024)) return reply(413);
    // Minute-scoped digest for the edge limiter only. No headers, addresses or country in R2.
    const digest = await crypto.subtle.digest('SHA-256', bytes(Math.floor(Date.now() / 60000) + '/' + request.headers.get('CF-Connecting-IP')));
    if (!(await env.WRITES.limit({ key: Array.from(new Uint8Array(digest)).join('-') })).success) return reply(429);
    let row;
    try { row = await request.json(); } catch { return reply(400); }
    if (!valid(row)) return reply(400);
    const key = 'v1/' + (9999999999999 - Date.now()) + '/' + crypto.randomUUID();
    await env.REPORTS.put(key, '', { customMetadata: { row: JSON.stringify(row) } });
    return ok();
  },
};
