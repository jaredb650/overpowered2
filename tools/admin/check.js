import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPair, SignJWT } from 'jose';
import { contactDays } from '../../admin/overview.js';
import { renderNewsletter } from '../../admin/newsletter.js';
import { makeAdmin } from './worker.js';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const origin = 'https://overpowered2.com';
const server = makeAdmin(publicKey);
const time = Math.floor(Date.now() / 1000);
const claims = { sub: '1', email_verified: true, email: 'owner@example.com', iat: time, exp: time + 3600,
  aud: 'app', iss: 'https://accounts.google.com' };
const sign = (overrides = {}, key = privateKey) =>
  new SignJWT({ ...claims, ...overrides }).setProtectedHeader({ alg: 'RS256' }).sign(key);
const valid = await sign();
const original = global.fetch;
afterEach(() => { global.fetch = original; });

function fixture(reports) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  db.exec('CREATE TABLE pending (expires_at INTEGER); CREATE TABLE confirmations (confirmed_at INTEGER)');
  const env = {
    REPORTS: reports,
    ADMIN_EMAIL: claims.email, GOOGLE_CLIENT_ID: claims.aud, TIP_LINK_ID: 'link', STRIPE_READ_KEY: 'read',
    SEGMENT_ID: 'updates', FROM: 'OP2 <sender@example.com>', REPLY_TO: 'contact@example.com', RESEND_API_KEY: 'key',
    LIMIT: { limit: () => ({ success: true }) },
    DB: { prepare(sql) {
      const statement = db.prepare(sql);
      const bind = (...params) => ({
        first: () => statement.get(...params), all: () => ({ results: statement.all(...params) }),
        run: () => statement.run(...params),
      });
      return { ...bind(), bind };
    } },
  };
  return (route, body, token = valid, site = origin) => server.fetch(new Request('https://example.com/' + route, {
    headers: { Origin: site, 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  }), env);
}

const draft = { subject: 'New demo', body: '<img src=x>\nHello & welcome', sender: 'OP2', address: 'Example address' };
test('only the public client ID is exposed. Every private route requires authentication', async () => {
  const call = fixture();
  assert.deepEqual(await (await call('config', undefined, '')).json(), { clientId: 'app' });
  for (const path of ['audience', 'tips', 'drafts', 'mail-settings', 'save', 'send', 'review', 'test', 'delete-draft', 'history', 'delivery', 'remove', 'records', 'screenshot', 'triage', 'delete-record']) {
    const r = await call(path, undefined, '');
    assert.equal(r.status, 401);
    assert.match(r.headers.get('Cache-Control'), /no-store/);
  }
  assert.equal((await call('drafts', undefined, valid, 'https://elsewhere.example')).status, 403);
  assert.equal((await call('drafts', {})).status, 405);
  assert.equal((await call('drafts')).status, 200);
});
test('rejects a different account, unsigned, forged, stale or misdirected Google credentials', async () => {
  const call = fixture();
  for (const change of [{ sub: '' }, { email: 'other@example.com' }, { email_verified: false },
    { email_verified: 'true' }, { iss: 'other' }, { aud: 'elsewhere' }, { azp: 'other' },
    { exp: time - 100 }, { iat: time - 3700 }, { iat: time + 500 }]) {
    assert.equal((await call('drafts', undefined, await sign(change))).status, 401);
  }
  const other = await generateKeyPair('RS256');
  for (const token of ['invalid', await sign({}, other.privateKey)]) {
    assert.equal((await call('drafts', undefined, token)).status, 401);
  }
});
test('draft changes require a current revision and sending requires explicit confirmation and footer', async () => {
  const call = fixture();
  assert.equal((await call('save', { ...draft, body: '{{{replace}}}' })).status, 400);
  const row = await (await call('save', { ...draft, address: '' })).json();
  assert.equal((await call('send', row)).status, 400);
  assert.equal((await call('send', { ...row, confirm: 'SEND' })).status, 409);
  assert.equal((await call('save', { ...row, ...draft })).status, 200);
  assert.equal((await call('save', row)).status, 409);
  assert.equal((await call('send', { ...row, confirm: 'SEND' })).status, 409);
});
const optedIn = { id: 'active', email: 'player@example.com', unsubscribed: false };
function campaignsMock(options = {}) {
  const requests = [];
  const id = crypto.randomUUID();
  const contacts = [optedIn, { id: 'former', unsubscribed: true }, { id: 'unknown' }];
  global.fetch = async (url, init) => {
    if (url.startsWith('https://api.resend.com/segments/updates/contacts?')) return Response.json({ data: contacts });
    if (init.method === 'GET' && url.endsWith('/broadcasts/' + id)) return Response.json({ status: 'sent' });
    if (init.method === 'GET' && url.includes('/recipients?type=bounced')) return Response.json({ data: [{ email: 'bounced@example.com', bounce_type: 'permanent' }] });
    requests.push({ url, body: JSON.parse(init.body) });
    return options.fail && url.endsWith('/send') ? Response.error() : Response.json({ id });
  };
  return { requests, id, contacts };
}
test('the rendered draft, final review, broadcast and history agree, even on duplicate sends', async () => {
  const call = fixture();
  const row = await (await call('save', { ...draft, name: 'Internal note', preheader: 'Patch time', headline: 'Hot off the press', cover: 'mech' })).json();
  const { requests, id } = campaignsMock();
  const review = await (await call('review', row)).json();
  assert.equal(review.count, 1);
  assert.deepEqual(review.reply_to, ['contact@example.com']);
  assert.deepEqual((await (await call('mail-settings')).json()).reply_to, review.reply_to);
  assert.equal(review.html, renderNewsletter(row).html);
  assert.equal(requests.length, 0);
  const attempts = await Promise.all([1, 2].map(() => call('send', { ...row, confirm: 'SEND', tag: review.tag })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  assert.equal(requests.length, 2);
  const out = requests[0].body;
  assert.equal(out.segment_id, 'updates');
  assert.equal(out.name, 'Internal note');
  assert.deepEqual(out.reply_to, review.reply_to);
  for (const field of ['html', 'subject', 'text', 'from']) assert.equal(out[field], review[field]);
  assert.ok(out.html.includes('href="https://overpowered2.com/play/"'));
  assert.match(out.html, /&lt;img src=x&gt;<br>Hello &amp; welcome/);
  assert.match(out.html, /newsletter\/wordmark.png/);
  assert.match(out.html, /newsletter\/mech.jpg/);
  assert.match(out.html, /Hot off the press/);
  assert.match(out.html, /Patch time/);
  assert.doesNotMatch(out.html, /Internal note/);
  for (const part of [out.html, out.text]) {
    assert.match(part, /{{{RESEND_UNSUBSCRIBE_URL}}}/);
    assert.match(part, /Example address/);
  }
  assert.equal(requests[1].url, 'https://api.resend.com/broadcasts/' + id + '/send');
  const sent = (await (await call('drafts')).json())[0];
  assert.equal(sent.state, 'submitted');
  assert.equal(sent.snapshot, undefined);
  assert.deepEqual(await (await call('history', row)).json(), review);
  assert.equal((await (await call('delivery', row)).json()).bounced[0].type, 'permanent');
  assert.equal((await call('delete-draft', { ...row, confirm: 'DELETE' })).status, 409);
});
test('an ambiguous delivery result locks the draft against resubmission', async () => {
  const call = fixture();
  const row = await (await call('save', draft)).json();
  campaignsMock({ fail: true });
  const { tag } = await (await call('review', row)).json();
  assert.equal((await call('send', { ...row, tag, confirm: 'SEND' })).status, 502);
  assert.equal((await call('send', { ...row, tag, confirm: 'SEND' })).status, 409);
  assert.equal((await (await call('drafts')).json())[0].state, 'check Resend');
});
test('formatting escapes HTML, blocks injected attributes and leaves unsupported links inert', async () => {
  const call = fixture();
  for (const patch of [{ category: '<img>' }, { cover: '__proto__' }, { cover: ['none'] }, { action: 'constructor' },
    { name: 'Bad\nheader' }, { headline: '{{{contact.first_name}}}' }, { preheader: 'x'.repeat(151) }]) {
    assert.equal((await call('save', { ...draft, ...patch })).status, 400);
  }
  const { html, text } = renderNewsletter({ ...draft, cover: 'none', action: 'none',
    body: '## **Update**\n- Better [demo](https://example.com/?a=1&b=2)\n- [x](javascript:alert)\n\n<img onerror="bad">',
    preheader: '"><script>bad</script>', address: 'A & B\nNext line' });
  assert.match(html, /<h2 .*<strong>Update<\/strong>/);
  assert.match(html, /<li /);
  assert.match(html, /href="https:\/\/example.com\/\?a=1&amp;b=2"/);
  assert.doesNotMatch(html, /href="javascript|<script>|<img onerror|\.jpg|\/play\//);
  assert.match(text, /- Better demo \(https:\/\/example.com\/\?a=1&b=2\)/);
  assert.match(html, /A &amp; B<br>Next line/);
});
test('the test path sends one owner copy with inert unsubscribe, even with a forged destination', async () => {
  const call = fixture();
  const { requests } = campaignsMock();
  const row = await (await call('save', { ...draft, address: '' })).json();
  assert.equal((await call('review', row)).status, 409);
  assert.equal((await call('test', row)).status, 400);
  const input = { ...row, to: ['other@example.com'], from: 'intruder@example.com', reply_to: ['intruder@example.com'], confirm: 'TEST' };
  assert.equal((await call('test', input, await sign({ email: 'other@example.com' }))).status, 401);
  assert.equal((await call('test', input)).status, 200);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.resend.com/emails');
  const { subject, html, text, to } = requests[0].body;
  assert.equal(requests[0].body.from, 'OP2 <sender@example.com>');
  assert.deepEqual(requests[0].body.reply_to, ['contact@example.com']);
  assert.deepEqual(to, [claims.email]);
  assert.equal(subject, '[Test] ' + draft.subject);
  assert.doesNotMatch(html + text, /RESEND_UNSUBSCRIBE_URL/);
  assert.equal(html, renderNewsletter(row, true).html);
  assert.ok((await (await call('drafts')).json())[0].tested);
  assert.equal((await (await call('save', row)).json()).tested, null);
  assert.equal((await call('test', input)).status, 409);
});
test('changed recipients, no eligible recipients and drafts changed after review block sending', async () => {
  const call = fixture();
  const { requests, contacts } = campaignsMock();
  const row = await (await call('save', draft)).json();
  const { tag } = await (await call('review', row)).json();
  contacts[0] = { ...optedIn, email: 'someone-else@example.com' };
  assert.equal((await call('send', { ...row, tag, confirm: 'SEND' })).status, 409);
  contacts.shift();
  const empty = await (await call('review', row)).json();
  assert.equal(empty.count, 0);
  assert.equal((await call('send', { ...row, tag: empty.tag, confirm: 'SEND' })).status, 409);
  contacts.unshift(optedIn);
  const changed = await (await call('save', { ...row, cover: 'melee' })).json();
  assert.equal((await call('send', { ...row, tag, confirm: 'SEND' })).status, 409);
  assert.equal((await call('send', { ...changed, tag, confirm: 'SEND' })).status, 409);
  assert.equal(requests.length, 0);
});
test('a draft can be deleted only after confirmation for the current revision', async () => {
  const call = fixture();
  const row = await (await call('save', draft)).json();
  assert.equal((await (await call('mail-settings')).json()).address, draft.address);
  const updated = await (await call('save', row)).json();
  assert.equal((await call('delete-draft', updated)).status, 400);
  assert.equal((await call('delete-draft', { ...row, confirm: 'DELETE' })).status, 409);
  assert.equal((await call('delete-draft', { ...updated, confirm: 'DELETE' })).status, 200);
  assert.deepEqual(await (await call('drafts')).json(), []);
});
test('Stripe returns only paid live tips from this link and no donor data', async () => {
  const call = fixture();
  const good = { created: 100, amount_total: 500, currency: 'usd', livemode: true, payment_link: 'link',
    payment_status: 'paid', customer_email: 'irrelevant@example.com', payment_intent: { latest_charge: { amount_refunded: 100 } } };
  let route;
  global.fetch = async url => {
    route = new URL(url);
    return Response.json({ data: [good, { ...good, payment_status: 'unpaid' }, { ...good, payment_link: 'other' }, { ...good, livemode: false }] });
  };
  const result = await (await call('tips')).json();
  assert.equal(route.searchParams.get('payment_link'), 'link');
  assert.deepEqual(result.rows, [{ time: 100, currency: 'usd', amount: 500, refunded: 100, disputed: false }]);
});
test('audience membership and removal stay scoped to the game segment', async () => {
  const call = fixture();
  const id = crypto.randomUUID();
  const seen = [];
  global.fetch = async (url, init) => {
    seen.push([url, init.method]);
    return Response.json({ data: [{ id, email: 'player@example.com', unsubscribed: true }] });
  };
  assert.equal((await (await call('audience')).json()).contacts[0].optedOut, true);
  assert.equal((await call('remove', { id })).status, 400);
  assert.equal((await call('remove', { id, confirm: 'REMOVE' })).status, 200);
  assert.deepEqual(seen, [['https://api.resend.com/segments/updates/contacts?limit=100', 'GET'],
    ['https://api.resend.com/contacts/' + id + '/segments/updates', 'DELETE']]);
});

function playtest() {
  const objects = new Map();
  const deleted = [];
  const reads = [];
  const add = (prefix, row, hours = 0) => {
    const uploaded = new Date(Date.now() - hours * 3600000);
    const key = prefix + '/' + (9999999999999 - uploaded.getTime()) + '/' + crypto.randomUUID();
    objects.set(key, { key, uploaded, json: async () => structuredClone(row),
      customMetadata: prefix === 'v1' ? { row: JSON.stringify(row) } : {} });
    return key;
  };
  const call = fixture({
    list({ prefix, limit, include, cursor }) {
      const start = Number(cursor || 0);
      const page = [...objects.values()].filter(o => o.key.startsWith(prefix));
      if (prefix === 'v1/') assert.deepEqual(include, ['customMetadata']);
      return { objects: page.slice(start, start + limit), cursor: String(start + limit), truncated: start + limit < page.length };
    },
    get(key) { reads.push(key); return objects.get(key); },
    head: key => objects.get(key),
    delete(key) { deleted.push(key); objects.delete(key); },
  });
  const session = crypto.randomUUID();
  const feedback = { session, id: crypto.randomUUID(), kind: 'feedback', note: '<b>Issue</b>', image: 'data:image/jpeg;base64,/9j/AAAA' };
  const key = add('diagnostics', feedback);
  const launch = add('diagnostics', { session, id: crypto.randomUUID(), kind: 'launch' });
  const play = add('v1', { session, kind: 'play', frames: 600, durationMs: 10000 });
  const list = async (stream = 'diagnostics', cursor) => (await call('records', { stream, cursor, hours: 24 })).json();
  return { call, add, key, launch, play, feedback, list, reads, deleted };
}

test('limits both streams to recent data, reads metadata and keeps screenshots behind a separate owner request', async () => {
  const { call, add, key, launch, play, feedback, list, reads } = playtest();
  const expired = add('diagnostics', feedback, 721);
  add('v1', { kind: 'ready' }, 25);
  const data = await list();
  assert.equal(data.rows.length, 2);
  assert.equal(data.rows[0].note, feedback.note);
  assert.equal(data.rows[0].state, 'Open');
  assert.equal(data.rows[0].hasImage, true);
  assert.ok(!JSON.stringify(data).includes('base64'));
  assert.ok(!('image' in data.rows[0]));
  assert.equal(data.rows[1].state, undefined);
  assert.deepEqual((await list('performance')).rows.map(r => r.key), [play]);
  assert.deepEqual(reads, [key, launch]);
  assert.equal((await call('screenshot', { key }, await sign({ email: 'other@example.com' }))).status, 401);
  assert.equal((await call('screenshot', { key: launch })).status, 404);
  assert.equal((await call('screenshot', { key: expired })).status, 404);
  assert.equal((await call('screenshot', { key: play })).status, 400);
  assert.deepEqual(await (await call('screenshot', { key })).json(), { image: feedback.image });
  const bad = add('diagnostics', { ...feedback, image: 'data:image/svg+xml,<svg/>' });
  assert.equal((await call('screenshot', { key: bad })).status, 404);
});

test('triage follows retries of an incident and supports reopening without changing stored events', async () => {
  const { call, key, add, launch, feedback, list } = playtest();
  add('diagnostics', feedback);
  add('diagnostics', { ...feedback, session: crypto.randomUUID() });
  for (const state of ['Investigating', 'Resolved', 'Dismissed', 'Open']) {
    assert.equal((await call('triage', { key, state })).status, 200);
    assert.deepEqual((await list()).rows.map(r => r.state), [state, undefined, state, 'Open']);
  }
  assert.equal((await call('triage', { key: launch, state: 'Resolved' })).status, 400);
  assert.equal((await call('triage', { key, state: 'Other' })).status, 400);
  assert.equal((await call('triage', { key, state: 'Resolved' }, '')).status, 401);
  assert.equal((await list()).rows[0].state, 'Open');
});

test('rejects malformed list queries and continues a truncated page without overlap', async () => {
  const { call, add, feedback, list } = playtest();
  for (const query of [{ hours: 721 }, { cursor: {} }, { stream: 'other' }, { hours: -1 }]) {
    assert.equal((await call('records', { hours: 24, stream: 'diagnostics', ...query })).status, 400);
  }
  assert.equal((await call('records')).status, 405);
  for (let i = 0; i < 38; i++) add('diagnostics', { ...feedback, id: crypto.randomUUID() });
  const first = await list();
  assert.ok(first.cursor);
  const last = await list('diagnostics', first.cursor);
  assert.equal(last.cursor, null);
  assert.equal(new Set(first.rows.concat(last.rows).map(r => r.key)).size, 40);
});

test('deletion requires the exact allowed object, owner, origin and confirmation', async () => {
  const { call, add, feedback, deleted, key, play, list } = playtest();
  const input = { key, confirm: 'DELETE' };
  assert.equal((await call('delete-record', input, '')).status, 401);
  assert.equal((await call('delete-record', input, valid, 'https://elsewhere.example')).status, 403);
  assert.equal((await call('delete-record', { key })).status, 400);
  for (const path of ['diagnostics/', '../' + key, key + '/other', 'private/' + key, [key]]) {
    assert.equal((await call('delete-record', { ...input, key: path })).status, 400);
  }
  const expired = add('diagnostics', feedback, 721);
  assert.equal((await call('delete-record', { ...input, key: expired })).status, 404);
  assert.deepEqual(deleted, []);
  assert.equal((await call('delete-record', input)).status, 200);
  assert.equal((await call('delete-record', input)).status, 404);
  assert.equal((await call('delete-record', { ...input, key: play })).status, 200);
  assert.deepEqual(deleted, [key, play]);
  assert.equal((await list()).rows.length, 1);
  assert.equal((await list('performance')).rows.length, 0);
});

test('playtest summaries weight FPS by time, keep visit counts distinct and separate inbox retries', async () => {
  const { stats, incidents, matches, breakdown } = await import('../../admin/report-data.js');
  const first = { session: 'first', id: 'one', kind: 'feedback', state: 'Open', note: 'Missing wall', build: 'a' };
  const rows = [
    first, { ...first, key: 'retry' }, { ...first, session: 'second' },
    { session: 'first', kind: 'ready', build: 'a' },
    { session: 'first', kind: 'play', frames: 900, durationMs: 10000, spikes: 3, low: 21, build: 'a' },
    { session: 'second', kind: 'play', frames: 900, durationMs: 30000, spikes: 5, low: 15, build: 'b' },
  ];
  assert.equal(incidents(rows).length, 2);
  assert.equal(matches(first, 'missing wall'), true);
  assert.equal(matches(first, 'other'), false);
  assert.deepEqual(stats(rows), { visits: 2, windows: 2, ms: 40000, fps: 45, low: 15, hitches: 12 });
  assert.equal(stats([first]).fps, null);
  assert.deepEqual(breakdown(rows, 'build').map(s => [s.name, s.visits, s.fps]), [['b', 1, 30], ['a', 2, 90]]);
});

test('overview counts contact creations by local calendar day, including opt-outs and empty days', () => {
  const contacts = [
    { joined: new Date(2026, 11, 29, 23, 59).toISOString() },
    { joined: new Date(2026, 11, 30, 0, 0).toISOString(), optedOut: true },
    { joined: new Date(2027, 0, 1, 0, 0).toISOString() },
    { joined: new Date(2027, 0, 1, 14, 15).toISOString() },
  ];
  const days = contactDays(contacts, 3, new Date(2027, 0, 1, 18));
  assert.deepEqual(days.map(p => [p.day.getDate(), p.value]), [[30, 1], [31, 0], [1, 2]]);
  assert.equal(contactDays([], 90).length, 90);
});
