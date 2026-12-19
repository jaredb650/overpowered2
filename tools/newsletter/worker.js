// The public endpoints accept addresses and tokens only in POST bodies.
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const now = () => Math.floor(Date.now() / 1000);
const consent = 'demo-and-release-v1';

async function hash(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return hex(new Uint8Array(digest));
}

function resend(env, path, body) {
  return fetch('https://api.resend.com' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json',
      'User-Agent': 'Overpowered2-Newsletter/1.0',
    },
    body: JSON.stringify(body),
    // This Worker's compatibility date requires "manual" to reject redirects without forwarding the key.
    redirect: 'manual', signal: AbortSignal.timeout(6000),
  });
}

async function signup(env, input) {
  const email = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) return 400;

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await hash(token);
  const time = now();
  // One outstanding link per address. Simultaneous and repeated requests don't queue more mail.
  const row = await env.DB.prepare(`
    INSERT INTO pending (email, token_hash, requested_at, expires_at, consent_version)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET
      token_hash = excluded.token_hash, requested_at = excluded.requested_at,
      expires_at = excluded.expires_at, consent_version = excluded.consent_version
    WHERE pending.requested_at <= ? AND pending.claimed_until <= ?
    RETURNING email`).bind(email, digest, time, time + 86400, consent, time - 900, time).first();
  if (!row) return 202;

  // The fragment stays in the browser until the player presses the confirmation button.
  const link = env.LANDING_URL + '#confirm=' + token;
  try {
    const result = await resend(env, '/emails', {
      from: env.FROM, reply_to: [env.REPLY_TO], to: [email], subject: 'Confirm Overpowered 2 updates',
      text: [
        'Want occasional Overpowered 2 demo and launch news?',
        'Open this link and press “Confirm email” within 24 hours.',
        link,
        'If you didn’t request updates, ignore this email. You won’t be signed up.',
      ].join('\n\n'),
      html: `<main style="max-width:500px;margin:24px auto;padding:28px;background:#101215;color:#f8f5ee;font:16px/1.5 Arial,sans-serif">
        <h1 style="margin:0;font-size:27px">OVERPOWERED <span style="color:#ff7738">2</span></h1>
        <p>Want occasional updates about new demo builds and the game’s release?</p>
        <p>Open the link below, then select <strong>Confirm email</strong> on the game site.</p>
        <p style="margin:28px 0"><a href="${link}" style="background:#ff722f;color:#101215;font-weight:bold;padding:14px 18px;text-decoration:none">Confirm on overpowered2.com →</a></p>
        <p style="color:#c5c8cc;font-size:14px">This link expires in 24 hours. If you didn’t request updates, ignore this email. You won’t be signed up.</p>
      </main>`,
    });
    if (result.ok) return 202;
  } catch { /* Let the player retry if the provider is unavailable. */ }
  await env.DB.prepare('DELETE FROM pending WHERE token_hash = ?').bind(digest).run();
  return 503;
}

// Never set unsubscribed=false on an existing contact. Resend owns opt-outs and broadcast delivery.
async function subscribe(env, email) {
  const existing = await resend(env, '/contacts/' + encodeURIComponent(email));
  if (existing.status === 404) {
    const created = await resend(env, '/contacts', { email, segments: [{ id: env.SEGMENT_ID }] });
    if (!created.ok) throw Error('Contact creation failed');
    return (await created.json()).id;
  }
  if (!existing.ok) throw Error('Contact lookup failed');
  const contact = await existing.json();
  if (contact.unsubscribed === true) return null;
  if (!contact.id || contact.unsubscribed !== false) throw Error('Unknown subscription status');

  // Also handles a retry after a successful creation whose response was lost.
  const path = '/contacts/' + encodeURIComponent(contact.id) + '/segments';
  const segments = await resend(env, path);
  if (!segments.ok) throw Error('Segment lookup failed');
  if (!(await segments.json()).data.some(segment => segment.id === env.SEGMENT_ID)) {
    const added = await resend(env, path + '/' + encodeURIComponent(env.SEGMENT_ID), {});
    if (!added.ok) throw Error('Segment update failed');
  }
  return contact.id;
}

async function confirm(env, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return 400;
  const digest = await hash(token);
  const time = now();
  // Claim atomically. A crashed request releases its claim after one minute.
  const pending = await env.DB.prepare(`
    UPDATE pending SET claimed_until = ?
    WHERE token_hash = ? AND expires_at > ? AND claimed_until <= ?
    RETURNING email, consent_version`).bind(time + 60, digest, time, time).first();
  if (!pending) return 410;
  try {
    const id = await subscribe(env, pending.email);
    if (id !== null) {
      if (!id) throw Error('Missing contact id');
      await env.DB.prepare(`
        INSERT INTO confirmations (contact_id, confirmed_at, consent_version) VALUES (?, ?, ?)
        ON CONFLICT(contact_id) DO NOTHING`).bind(id, time, pending.consent_version).run();
    }
    await env.DB.prepare('DELETE FROM pending WHERE token_hash = ?').bind(digest).run();
    return id === null ? 409 : 204;
  } catch {
    await env.DB.prepare('UPDATE pending SET claimed_until = 0 WHERE token_hash = ?').bind(digest).run();
    return 503;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (origin !== new URL(env.LANDING_URL).origin) return new Response(null, { status: 403 });
    const reply = status => new Response(null, { status, headers: {
      'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
    } });
    const path = new URL(request.url).pathname;
    if (path !== '/signup' && path !== '/confirm') return reply(404);
    if (request.method === 'OPTIONS') return reply(204);
    if (request.method !== 'POST') return reply(405);
    if (!env.FROM || !env.SEGMENT_ID || !env.RESEND_API_KEY || (path === '/signup' && !env.REPLY_TO)) return reply(503);
    const length = Number(request.headers.get('Content-Length'));
    if (!Number.isInteger(length) || length <= 0 || length > 1024 ||
        request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(400);
    try {
      const key = request.headers.get('CF-Connecting-IP');
      if (!key || !(await env.LIMIT.limit({ key })).success) return reply(429);
      const body = await request.json().catch(() => null);
      const status = path === '/signup' ? await signup(env, body?.email) : await confirm(env, body?.token);
      return reply(status);
    } catch {
      return reply(503);
    }
  },

  async scheduled(_event, env) {
    await env.DB.prepare('DELETE FROM pending WHERE expires_at <= ?').bind(now()).run();
  },
};
