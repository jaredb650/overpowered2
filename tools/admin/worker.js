import { createRemoteJWKSet, jwtVerify } from 'jose';
import { reports } from './reports.js';

const google = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const day = 86400;
const now = () => Math.floor(Date.now() / 1000);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const problem = (status, message) => Object.assign(new Error(message), { status, publicMessage: message });

// The Google credential is a short-lived bearer token. Validate it on every private operation.
export async function authorize(header, env, keys = google) {
  if (!env.GOOGLE_CLIENT_ID || !env.ADMIN_EMAIL || !header?.startsWith('Bearer ')) return false;
  try {
    const { payload } = await jwtVerify(header.slice(7), keys, {
      algorithms: ['RS256'], audience: env.GOOGLE_CLIENT_ID,
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      requiredClaims: ['exp', 'iat', 'sub', 'email', 'email_verified'], maxTokenAge: '1h',
    });
    return !!payload.sub && payload.email_verified === true &&
      payload.aud === env.GOOGLE_CLIENT_ID && (!payload.azp || payload.azp === env.GOOGLE_CLIENT_ID) &&
      typeof payload.email === 'string' && payload.email.toLowerCase() === env.ADMIN_EMAIL;
  } catch { return false; }
}

async function api(url, key, method = 'GET', body) {
  const r = await fetch(url, {
    method, redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + key, 'User-Agent': 'OP2-Admin/1.0',
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 429) throw problem(429, 'The provider is busy. Wait a minute before trying again.');
  if (!r.ok) throw problem(502, 'The provider could not complete this request.');
  return r.status === 204 ? null : r.json();
}
const resend = (env, path, method, body) => api('https://api.resend.com' + path, env.RESEND_API_KEY, method, body);
const contactsPath = env => '/segments/' + env.SEGMENT_ID + '/contacts';

async function audience(env) {
  const contacts = [];
  let more = false;
  for (let i = 0; i < 20; i++) {
    if (i) await new Promise(r => setTimeout(r, 550));
    const after = i ? '&after=' + encodeURIComponent(contacts.at(-1).id) : '';
    const page = await resend(env, contactsPath(env) + '?limit=100' + after);
    for (const c of page.data) contacts.push({ id: c.id, email: c.email, joined: c.created_at, optedOut: c.unsubscribed !== false });
    more = !!page.has_more;
    if (!more || !page.data.length) break;
  }
  const pending = await env.DB.prepare('SELECT COUNT(*) AS n FROM pending WHERE expires_at > ?').bind(now()).first();
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM confirmations WHERE confirmed_at > ?').bind(now() - 30 * day).first();
  return { contacts, more, pending: pending.n, confirmed: recent.n };
}

// Fetch only this demo's live payments. No emails, billing addresses or card details reach the UI.
export async function tips(env) {
  if (!env.STRIPE_READ_KEY || !env.TIP_LINK_ID) return { configured: false };
  const params = new URLSearchParams({ payment_link: env.TIP_LINK_ID, status: 'complete', limit: '100' });
  params.set('expand[]', 'data.payment_intent.latest_charge');
  const rows = [];
  let more = false;
  for (let i = 0; i < 20; i++) {
    const page = await api('https://api.stripe.com/v1/checkout/sessions?' + params, env.STRIPE_READ_KEY);
    for (const s of page.data) {
      if (!s.livemode || s.payment_link !== env.TIP_LINK_ID || s.payment_status !== 'paid') continue;
      const charge = s.payment_intent?.latest_charge;
      if (!charge || typeof charge.amount_refunded !== 'number') throw problem(502, 'Check Stripe read access for charges and payment intents.');
      rows.push({ time: s.created, currency: s.currency, amount: s.amount_total, refunded: charge.amount_refunded, disputed: !!charge.disputed });
    }
    more = !!page.has_more;
    if (!more || !page.data.length) break;
    params.set('starting_after', page.data.at(-1).id);
  }
  return { configured: true, rows, more };
}

const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const lines = s => esc(s).replace(/\r?\n/g, '<br>');
function broadcast(env, draft) {
  return {
    segment_id: env.SEGMENT_ID, from: env.FROM, subject: draft.subject,
    html: '<main style="max-width:560px;margin:auto;padding:24px;font:16px/1.55 Arial,sans-serif">' +
      '<h1>OVERPOWERED <span style="color:#ed5415">2</span></h1><p>' + lines(draft.body) +
      '</p><p><a href="https://overpowered2.com/play/">Play the browser demo</a></p><hr>' +
      '<p style="font-size:13px">You signed up for Overpowered 2 updates. ' +
      '<a href="{{{RESEND_UNSUBSCRIBE_URL}}}">Unsubscribe</a><br>' + esc(draft.sender) + '<br>' + lines(draft.address) + '</p></main>',
  };
}

async function saveDraft(env, input) {
  const fields = ['subject', 'body', 'sender', 'address'];
  const values = fields.map(k => typeof input[k] === 'string' ? input[k].trim() : '');
  if (!values[0] || !values[1] || values.some((v, i) => v.length > [140, 12000, 120, 360][i] || v.includes('{{{')) ||
    /[\r\n]/.test(values[0] + values[2])) throw problem(400, 'Check the subject, message and sender fields.');
  const id = input.id || crypto.randomUUID();
  if (!uuid(id) || (input.id && !Number.isInteger(input.revision))) throw problem(400, 'Invalid draft.');
  const row = await env.DB.prepare(input.id
    ? "UPDATE newsletter_drafts SET subject=?,body=?,sender=?,address=?,updated=?,revision=revision+1 WHERE id=? AND revision=? AND state='draft' RETURNING *"
    : "INSERT INTO newsletter_drafts (subject,body,sender,address,updated,id) VALUES (?,?,?,?,?,?) RETURNING *")
    .bind(...values, now(), id, ...(input.id ? [input.revision] : [])).first();
  if (!row) throw problem(409, 'Draft changed. Refresh and review the latest version.');
  return row;
}

async function send(env, input) {
  if (input.confirm !== 'SEND' || !uuid(input.id) || !Number.isInteger(input.revision)) throw problem(400, 'Confirmation required.');
  // Only the exact revision reviewed can be sent, and only once, including concurrent clicks.
  const row = await env.DB.prepare(`UPDATE newsletter_drafts SET state='sending',updated=?
    WHERE id=? AND revision=? AND state='draft' AND sender<>'' AND address<>'' RETURNING *`)
    .bind(now(), input.id, input.revision).first();
  if (!row) throw problem(409, 'Check the sender address, draft status and revision before sending.');
  const update = (state, id = null) => env.DB.prepare('UPDATE newsletter_drafts SET state=?,broadcast=?,updated=? WHERE id=?')
    .bind(state, id, now(), row.id).run();
  let created;
  try {
    // A failed create can only leave a draft at Resend. It cannot send an email.
    created = await resend(env, '/broadcasts', 'POST', broadcast(env, row));
    if (!uuid(created.id)) throw Error('Missing draft ID');
  } catch {
    await update('draft');
    throw problem(502, 'Could not create the broadcast. Your draft is saved.');
  }
  await update('sending', created.id);
  try {
    await resend(env, '/broadcasts/' + created.id + '/send', 'POST', {});
    await update('submitted', created.id);
  } catch {
    // An upstream timeout may follow a successful send. Never retry it automatically.
    await update('check Resend', created.id);
    throw problem(502, 'Delivery status uncertain. Check Resend before sending anything else.');
  }
  return { submitted: true };
}

async function handle(path, env, input) {
  switch (path) {
    case '/records':
    case '/screenshot':
    case '/triage':
    case '/delete-record': return reports(path, env, input);
    case '/audience': return audience(env);
    case '/tips': return tips(env);
    case '/drafts': return (await env.DB.prepare('SELECT * FROM newsletter_drafts ORDER BY updated DESC LIMIT 100').all()).results;
    case '/save': return saveDraft(env, input);
    case '/send': return send(env, input);
    case '/remove':
      if (!uuid(input.id) || input.confirm !== 'REMOVE') throw problem(400, 'Confirmation required.');
      await resend(env, '/contacts/' + input.id + '/segments/' + env.SEGMENT_ID, 'DELETE');
      return { removed: true };
    default: throw problem(404, 'Not found.');
  }
}

export function makeAdmin(keys = google) {
  return {
    async fetch(req, env) {
      const origin = 'https://overpowered2.com';
      if (req.headers.get('Origin') !== origin) return new Response(null, { status: 403 });
      const headers = {
        'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Cache-Control': 'private, no-store',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'X-Content-Type-Options': 'nosniff',
      };
      const reply = (data, status = 200) => Response.json(data, { status, headers });
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      const path = new URL(req.url).pathname;
      if (path === '/config' && req.method === 'GET') return reply({ clientId: env.GOOGLE_CLIENT_ID || '' });
      if (!(await env.LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'unknown' })).success) return reply({ error: 'Try again in one minute.' }, 429);
      if (!await authorize(req.headers.get('Authorization'), env, keys)) return reply({ error: 'Owner sign-in required.' }, 401);
      const post = ['/save', '/send', '/remove', '/records', '/screenshot', '/triage', '/delete-record'].includes(path);
      if (req.method !== (post ? 'POST' : 'GET')) return reply({error:'Method not allowed.'}, 405);
      let input;
      if (post) {
        if (req.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || Number(req.headers.get('Content-Length')) > 65536) return reply({error:'Invalid payload.'}, 400);
        input = await req.json().catch(() => null);
        if (!input || typeof input !== 'object') return reply({error:'Invalid payload.'}, 400);
      }
      try { return reply(await handle(path, env, input)); }
      catch (error) { return reply({ error: error.publicMessage || 'Could not load data. Please retry.' }, error.publicMessage ? error.status : 502); }
    },
  };
}

export default makeAdmin();
