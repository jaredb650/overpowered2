import { afterEach, expect, it, vi } from 'vitest';
import worker from './worker.js';
import { analyze, dashboard } from './issues.mjs';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

async function setup(preferences = {}, userAgent = 'Windows Chrome/159.0') {
  vi.useFakeTimers();
  const storage = new Map(Object.entries(preferences));
  const local = { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k) };
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', local);
  vi.stubGlobal('__DEMO__', true);
  vi.stubGlobal('location', {origin:'https://overpowered2.com',search:''});
  vi.stubGlobal('screen', {width:960,height:540});
  vi.stubGlobal('navigator', {userAgent,hardwareConcurrency:8});
  vi.stubGlobal('document', Object.assign(new EventTarget(), {hidden:false}));
  vi.stubGlobal('window', new EventTarget());
  const sent = [];
  vi.stubGlobal('fetch', vi.fn(async (_, options) => {
    sent.push(JSON.parse(options.body));
    return {status:201};
  }));
  const {createDiagnostics} = await import('../../src/core/earlyDiagnostics.ts');
  const log = window.op2Diagnostics;
  return {log, sent, storage, createDiagnostics};
}
async function post(row, country = 'US') {
  const body = JSON.stringify(row);
  const req = new Request('https://worker.test/diagnostics', {method:'POST',body,
    headers:{Origin:location.origin,'Content-Length':String(Buffer.byteLength(body))}});
  req.cf = {country};
  const put = vi.fn();
  const response = await worker.fetch(req, {REPORTS:{put}, WRITES:{limit:async () => ({success:true})}});
  return {status:response.status, put};
}

it('does not report a launch or a stall when a phone is stopped before loading', async () => {
  const {log, sent} = await setup({}, 'iPhone Mobile/15E148');
  vi.advanceTimersByTime(90000);
  expect(log).toBeUndefined();
  expect(sent).toHaveLength(0);
});

it('reports a failed main import once and offers to reload', async () => {
  const {sent} = await setup();
  const append = vi.fn();
  document.body = {append};
  document.createElement = () => ({style:{}});
  const event = Object.assign(new Event('vite:preloadError', {cancelable:true}), {payload:new TypeError('offline')});
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(sent.filter(e => e.kind === 'fatal')).toEqual([expect.objectContaining({code:'CODE_CHUNK_FAILED'})]);
  expect(append).toHaveBeenCalledWith(expect.objectContaining({textContent:expect.stringContaining('Reload')}));
});

it('accepts real startup, play, failure and feedback events with no raw errors, addresses or query strings', async () => {
  const {log, sent} = await setup();
  log.enter(); log.claim(); log.progress('world'); log.ready(); log.progress('playing');
  const err = new TypeError('private message');
  err.stack = 'private message\n at https://example.com/assets/Game-x.js:2:455\n at https://example.com/?key=private';
  log.error('UNCAUGHT_EXCEPTION','global',err);
  log.error('UNCAUGHT_EXCEPTION','global',err);
  log.error('ASSET_404','asset',{ name:'AssetError', url:'./assets/test.bin?key=private' });
  expect(sent.filter(e => e.code === 'UNCAUGHT_EXCEPTION')).toHaveLength(1);
  expect(sent.find(e => e.code === 'UNCAUGHT_EXCEPTION')).toMatchObject({frames:['Game-x.js:2:455'],exception:'TypeError'});
  expect(sent.at(-1).asset).toBe('./assets/test.bin');
  expect(JSON.stringify(sent)).not.toMatch(/private|example.com/);
  await log.feedback('stuck','');
  log.fail('WEBGL_CONTEXT_LOST'); log.fail('WEBGL_CONTEXT_LOST');
  expect(sent.filter(e => e.kind === 'fatal')).toHaveLength(1);
  for (const e of sent) expect((await post(e)).status, e.kind).toBe(201);
  const base = sent[0];
  for (const edit of [{ip:'test'},{note:'private'},{code:'BAD'},{trail:[[0,'private']]},{frames:['https://example.com']},
    {gpu:'driver name'},{stage:'address@email.com'},{quality:null},{kind:'feedback',note:'x',image:'data:text/html,test'}]) {
    expect((await post({...base,...edit})).status).toBe(400);
  }
  expect((await post(base,'PR')).put).toHaveBeenCalledOnce();
  expect((await worker.fetch(new Request('https://worker.test/diagnostics'), {})).status).toBe(401);
});

it('distinguishes stalled, unclean and normal visits, and retries a failed upload with its original id', async () => {
  const {log, createDiagnostics, sent, storage} = await setup();
  log.enter(); log.claim(); log.mark('shaders');
  vi.advanceTimersByTime(100000);
  expect(sent.filter(e => e.kind === 'stall')).toHaveLength(1);
  const next = createDiagnostics();
  next.claim();
  expect(sent.find(e => e.kind === 'interrupted')).toMatchObject({session:log.session});
  fetch.mockRejectedValueOnce(new Error('offline'));
  next.fail('WEBGL_CONTEXT_LOST');
  const pending = JSON.parse(storage.get('op2.diagnostics.pending'));
  const last = createDiagnostics();
  last.claim();
  expect(sent.at(-2).id).toBe(pending.row.id);
  await vi.advanceTimersByTimeAsync(1);
  expect(storage.has('op2.diagnostics.pending')).toBe(false);
  window.dispatchEvent(new Event('pagehide'));
  expect(storage.has('op2.diagnostics.active')).toBe(false);
});

it.each(['op2.reports.disabled','op2.performance.enabled'])('respects %s before any upload and clears local data on opt-out', async key => {
  const {log, sent, storage} = await setup({[key]:key.endsWith('disabled') ? '1' : '0'});
  log.claim(); log.ready(); log.fail('WEBGL_UNAVAILABLE');
  expect(sent).toHaveLength(0);
  log.set(true); log.mark('world');
  expect(storage.has('op2.diagnostics.active')).toBe(true);
  log.set(false); const before = sent.length;
  log.error('UNCAUGHT_EXCEPTION','global');
  expect(await log.feedback('test','')).toBe(false);
  expect(sent).toHaveLength(before);
  expect(storage.has('op2.diagnostics.active')).toBe(false);
});

it('groups duplicate fatal reports, separates interruptions and escapes manual submissions', async () => {
  const {log, sent} = await setup();
  log.ready(); await log.feedback('</pre><script>alert(1)</script>', ''); log.fail('WEBGL_CONTEXT_LOST');
  const result = analyze([...sent,sent.at(-1)].map(e => ({...e,at:Date.now()})));
  expect(result.builds[0]).toMatchObject({launches:1,ready:1,fatal:1,interrupted:0});
  expect(result.sessions.get(log.session)).toHaveLength(sent.length);
  expect(dashboard(result, 24)).not.toContain('<script>alert');
});

it('allows only authorized reads and skips expired and deleted objects', async () => {
  const {sent} = await setup();
  const equal = vi.fn((a,b) => Buffer.from(a).equals(Buffer.from(b)));
  vi.stubGlobal('crypto', {subtle:{timingSafeEqual:equal}});
  const uploaded = new Date();
  const env = { READ_KEY:'test-only', REPORTS:{
    list:vi.fn(async () => ({objects:[{key:'a',uploaded},{key:'b',uploaded},{key:'old',uploaded:new Date(0)}], truncated:true,cursor:'next'})),
    get:vi.fn(async key => key === 'a' ? {json:async () => sent[0]} : null),
  }};
  const read = key => worker.fetch(new Request('https://worker.test/diagnostics?cursor=page',
    {headers:{Authorization:'Bearer '+key}}),env);
  expect((await read('wrong-key')).status).toBe(401);
  expect(env.REPORTS.list).not.toHaveBeenCalled();
  const response = await read('test-only');
  expect(await response.json()).toEqual({rows:[{...sent[0],at:uploaded.getTime()}],cursor:'next'});
  expect(env.REPORTS.get).toHaveBeenCalledTimes(2);
  expect(env.REPORTS.list).toHaveBeenCalledWith({prefix:'diagnostics/',limit:20,cursor:'page'});
});
