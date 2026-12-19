import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { it, expect, afterEach, beforeEach, vi } from 'vitest';
import worker from './worker.js';

const origin = 'https://overpowered2.com';
const email = 'player+news@example.com';
const api = 'https://api.resend.com';
let sql, env, send;

beforeEach(() => {
  sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  env = {
    RESEND_API_KEY: 'fake', FROM: 'Overpowered 2 <updates@example.com>', SEGMENT_ID: 'op2',
    REPLY_TO: 'contact@example.com',
    LANDING_URL: origin + '/landing/',
    LIMIT: { limit: async () => ({ success: true }) },
    DB: { prepare: query => ({
      bind: (...args) => ({
        run: async () => sql.prepare(query).run(...args),
        first: async () => sql.prepare(query).get(...args),
      }),
    }) },
  };
  send = vi.fn();
  vi.stubGlobal('fetch', send);
});

afterEach(() => {
  vi.unstubAllGlobals();
  sql.close();
});

async function call(path, data, method = 'POST', site = origin) {
  const body = method === 'POST' ? JSON.stringify(data) : undefined;
  const response = await worker.fetch(new Request('https://newsletter.example.com/' + path, {
    method, body, headers: {
      Origin: site, 'CF-Connecting-IP': '192.0.2.1', 'Content-Type': 'application/json',
      'Content-Length': String(body?.length || 0),
    },
  }), env);
  return response.status;
}

async function signup() {
  send.mockResolvedValueOnce(Response.json({ id: 'email-id' }));
  expect(await call('signup', { email: email.toUpperCase(), reply_to: ['bad@example.com'] })).toBe(202);
  const [url, options] = send.mock.lastCall;
  expect(url).toBe(api + '/emails');
  expect(options.redirect).toBe('manual');
  const mail = JSON.parse(options.body);
  expect(mail.from).toBe(env.FROM);
  expect(mail.reply_to).toEqual([env.REPLY_TO]);
  expect(mail.to).toEqual([email]);
  const link = mail.text.split('\n').find(line => line.startsWith(env.LANDING_URL));
  expect(link).toMatch(/\/landing\/#confirm=[0-9a-f]{64}$/);
  expect(mail.html).toContain(`href="${link}"`);
  expect(mail.html).not.toContain(email);
  return link.split('#confirm=')[1];
}

it('creates a contact only once, after explicit confirmation, and clears pending data', async () => {
  const token = await signup();
  expect(sql.prepare('SELECT token_hash FROM pending').get().token_hash).not.toBe(token);
  expect(await call('signup', { email })).toBe(202);
  expect(await call('confirm', null, 'GET')).toBe(405);
  expect(await call('confirm', { token: '0'.repeat(64) })).toBe(410);
  expect(send).toHaveBeenCalledTimes(1);
  send.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(Response.json({ id: 'player' }));
  const statuses = await Promise.all([call('confirm', { token }), call('confirm', { token })]);
  expect(statuses.sort()).toEqual([204, 410]);
  expect(send.mock.calls[1][0]).toBe(api + '/contacts/' + encodeURIComponent(email));
  expect(JSON.parse(send.mock.calls[2][1].body)).toEqual({ email, segments: [{ id: 'op2' }] });
  expect(await call('confirm', { token })).toBe(410);
  expect(sql.prepare('SELECT * FROM pending').get()).toBeUndefined();
  expect(sql.prepare('SELECT * FROM confirmations').get()).toMatchObject({ contact_id: 'player', consent_version: 'demo-and-release-v1' });
});

it('never reactivates an unsubscribed contact', async () => {
  const token = await signup();
  send.mockResolvedValueOnce(Response.json({ id: 'player', unsubscribed: true }));
  expect(await call('confirm', { token })).toBe(409);
  expect(send).toHaveBeenCalledTimes(2);
  expect(sql.prepare('SELECT * FROM confirmations').get()).toBeUndefined();
});

it.each([true, false])('handles existing contacts with segment membership %s', async member => {
  const token = await signup();
  send.mockResolvedValueOnce(Response.json({ id: 'player', unsubscribed: false }))
    .mockResolvedValueOnce(Response.json({ data: member ? [{ id: 'op2' }] : [] }))
    .mockResolvedValueOnce(Response.json({ id: 'op2' }));
  expect(await call('confirm', { token })).toBe(204);
  expect(send.mock.lastCall[0]).toBe(api + '/contacts/player/segments' + (member ? '' : '/op2'));
  expect(send).toHaveBeenCalledTimes(member ? 3 : 4);
});

it('rejects expired links and purges expired requests', async () => {
  const token = await signup();
  sql.exec('UPDATE pending SET expires_at = 1');
  expect(await call('confirm', { token })).toBe(410);
  await worker.scheduled({}, env);
  expect(sql.prepare('SELECT * FROM pending').get()).toBeUndefined();
  expect(send).toHaveBeenCalledTimes(1);
});

it('allows a retry after a mail or contact API failure', async () => {
  send.mockRejectedValueOnce(Error('offline'));
  expect(await call('signup', { email })).toBe(503);
  const token = await signup();
  send.mockResolvedValueOnce(new Response(null, { status: 429 }));
  expect(await call('confirm', { token })).toBe(503);
  send.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(Response.json({ id: 'player' }));
  expect(await call('confirm', { token })).toBe(204);
});

it('rejects invalid submissions, cross-origin requests and abusive traffic without sending', async () => {
  expect(await call('signup', {}, 'OPTIONS')).toBe(204);
  expect(await call('signup', { email }, 'POST', 'https://example.org')).toBe(403);
  expect(await call('signup', { email: 'invalid' })).toBe(400);
  expect(await call('signup', { email: 'a'.repeat(1100) })).toBe(400);
  expect(await call('confirm', { token: null })).toBe(400);
  env.LIMIT.limit = async () => ({ success: false });
  expect(await call('signup', { email })).toBe(429);
  env.REPLY_TO = '';
  expect(await call('signup', { email })).toBe(503);
  env.REPLY_TO = 'contact@example.com';
  env.RESEND_API_KEY = '';
  expect(await call('signup', { email })).toBe(503);
  expect(send).not.toHaveBeenCalled();
});
