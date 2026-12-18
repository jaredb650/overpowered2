import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPair, SignJWT } from 'jose';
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

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  db.exec('CREATE TABLE pending (expires_at INTEGER); CREATE TABLE confirmations (confirmed_at INTEGER)');
  const env = {
    ADMIN_EMAIL: claims.email, GOOGLE_CLIENT_ID: claims.aud, TIP_LINK_ID: 'link', STRIPE_READ_KEY: 'read',
    SEGMENT_ID: 'updates', FROM: 'OP2 <sender@example.com>', RESEND_API_KEY: 'key',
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
  for (const path of ['audience', 'tips', 'drafts', 'save', 'send', 'remove']) {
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
test('two simultaneous sends submit one escaped broadcast with an unsubscribe link', async () => {
  const call = fixture();
  const row = await (await call('save', draft)).json();
  const id = crypto.randomUUID();
  const requests = [];
  global.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return Response.json({ id });
  };
  const attempts = await Promise.all([1, 2].map(() => call('send', { ...row, confirm: 'SEND' })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].body.segment_id, 'updates');
  assert.ok(requests[0].body.html.includes('href="https://overpowered2.com/play/"'));
  assert.match(requests[0].body.html, /&lt;img src=x&gt;<br>Hello &amp; welcome/);
  assert.match(requests[0].body.html, /{{{RESEND_UNSUBSCRIBE_URL}}}/);
  assert.equal(requests[1].url, 'https://api.resend.com/broadcasts/' + id + '/send');
  assert.equal((await (await call('drafts')).json())[0].state, 'submitted');
});
test('an ambiguous delivery result locks the draft against resubmission', async () => {
  const call = fixture();
  global.fetch = async url => url.endsWith('/send') ? Response.error() : Response.json({ id: crypto.randomUUID() });
  const row = await (await call('save', draft)).json();
  assert.equal((await call('send', { ...row, confirm: 'SEND' })).status, 502);
  assert.equal((await call('send', { ...row, confirm: 'SEND' })).status, 409);
  assert.equal((await (await call('drafts')).json())[0].state, 'check Resend');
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
