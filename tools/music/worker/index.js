// Private R2 binding. The origin check deters browser hotlinking. Anyone who can play the game can request a session.
const encode = value => new TextEncoder().encode(value);
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!origin || !env.GAME_ORIGINS.split(',').includes(origin)) return new Response(null, { status: 403 });
    const headers = new Headers({
      'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': 'Range',
      'Cache-Control': 'private, no-store',
    });
    const reply = (status, body = null) => new Response(body, { status, headers });
    if (request.method === 'OPTIONS') return reply(204);
    if (request.method !== 'GET' && request.method !== 'HEAD') return reply(405);
    if (!env.SIGNING_KEY) return reply(503);
    const path = new URL(request.url).pathname;
    const key = await crypto.subtle.importKey('raw', encode(env.SIGNING_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    const message = expires => encode(origin + '\n' + expires);

    if (path === '/manifest.json') {
      const manifest = await env.MUSIC.get('manifest.json');
      if (!manifest) return reply(404);
      const expires = Date.now() + 60 * 60_000;
      const signature = hex(await crypto.subtle.sign('HMAC', key, message(expires)));
      const { outpost, commander } = await manifest.json();
      return Response.json({ outpost, commander, prefix: `stream/${expires}/${signature}/` }, { headers });
    }

    // Only published, content-addressed MP3 keys can be streamed. Never expose a general bucket reader.
    const match = /^\/stream\/(\d{13})\/([a-f0-9]{64})\/([a-f0-9]{64}\.mp3)$/.exec(path);
    if (!match) return reply(404);
    const [, expires, signature, file] = match;
    const bytes = Uint8Array.from(signature.match(/../g), pair => parseInt(pair, 16));
    if (Number(expires) <= Date.now() || !await crypto.subtle.verify('HMAC', key, bytes, message(expires))) return reply(403);

    const object = 'tracks/' + file;
    const head = request.method === 'HEAD';
    let track;
    try {
      track = head ? await env.MUSIC.head(object) : await env.MUSIC.get(object, { range: request.headers });
    } catch (error) {
      if (!error.message?.endsWith('(10039)')) throw error;
      const metadata = await env.MUSIC.head(object);
      if (metadata) headers.set('Content-Range', 'bytes */' + metadata.size);
      return reply(416);
    }
    if (!track) return reply(404);
    headers.set('Content-Type', 'audio/mpeg');
    headers.set('Accept-Ranges', 'bytes');
    if (track.range && request.headers.has('Range')) {
      const { offset, length } = track.range;
      headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${track.size}`);
      headers.set('Content-Length', String(length));
      return reply(206, track.body);
    }
    headers.set('Content-Length', String(track.size));
    return reply(200, head ? null : track.body);
  },
};
