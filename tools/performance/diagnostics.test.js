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
async function post(row, country = 'US', limit = async () => ({success:true})) {
  const body = JSON.stringify(row);
  const req = new Request('https://worker.test/diagnostics', {method:'POST',body,
    headers:{Origin:location.origin,'Content-Length':String(Buffer.byteLength(body))}});
  req.cf = {country};
  const put = vi.fn();
  const response = await worker.fetch(req, {REPORTS:{put}, WRITES:{limit}});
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
  expect(sent.filter(e => e.id === pending.row.id)).toHaveLength(1);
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

it('keeps the failing operation, driver evidence and deep game frames without arbitrary console or source text', async () => {
  const {log, sent} = await setup();
  const {reportShaderFailure} = await import('../../src/render/shaderDiagnostics.ts');
  const vertex = {}, fragment = {};
  const gl = {
    getProgramInfoLog: () => 'Link failed\nuser@example.org\nhttps://example.org?token=private',
    getShaderInfoLog: s => s === vertex ? null : "ERROR: 0:18: 'vUv' : undeclared identifier\n192.0.2.1\npassword=private",
    getShaderSource: () => '#define SHADER_TYPE RawShaderMaterial\nvoid privateSource() {}',
    getProgramParameter: () => false, getShaderParameter: s => s === vertex, isContextLost: () => false,
  };
  const originalDepth = Error.stackTraceLimit;
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    log.enter(); log.claim();
    for (const stage of ['webgl','targets','materials','gpu-fence','sky','armoury','world','environment','light-bake','shaders','first-draw','menu-warm']) log.progress(stage);
    for (let i = 0; i < 10; i++) log.error('ASSET_FETCH_FAILED', 'asset-' + i);
    log.warn('chunk-retry');
    reportShaderFailure(gl, {}, vertex, fragment, 'fragment');
    reportShaderFailure(gl, {}, vertex, fragment, 'fragment');
    gl.getShaderSource = () => 'variant2';
    reportShaderFailure(gl, {}, vertex, fragment, 'fragment');
  } finally { consoleError.mockRestore(); }
  expect(Error.stackTraceLimit).toBe(originalDepth);
  const failures = sent.filter(e => e.shader);
  expect(failures).toHaveLength(2);
  expect(failures[0].shader.id).not.toBe(failures[1].shader.id);
  expect(failures[0].shader).toEqual({ id: expect.stringMatching(/^RawShaderMaterial-[a-f0-9]{8}$/),
    vertexOK:true, fragmentOK:false, linked:false, lost:false, vertex:'', program:'Link failed',
    fragment:"ERROR: 0:18: 'vUv' : undeclared identifier" });
  const trace = Array.from({length:42}, (_,i) => 'at https://overpowered2.com/assets/Game-a.js:2:' + (i+1)).join('\n');
  log.fail('WEBGL_CONTEXT_LOST', { stack: trace });
  const fatal = sent.at(-1);
  expect(fatal.frames).toHaveLength(32);
  expect(fatal.frames[31]).toBe('Game-a.js:2:32');
  expect(fatal.trail.map(t => t[1])).toEqual(expect.arrayContaining(['menu-warm','warn:chunk-retry','error:SHADER_COMPILE']));
  expect(JSON.stringify(sent)).not.toMatch(/private|example.org|192\.0\.2|overpowered2.com/);
  for (const event of sent) expect((await post(event)).status, event.kind).toBe(201);
  const e = failures[0];
  for (const extra of [{fragment:'a'.repeat(1537)}, {vertex:'user@example.org'}, {program:'https://example.org'},
    {id:'arbitrary'}, {linked:0}, {extra:'private'}]) {
    expect((await post({...e, shader:{...e.shader,...extra}})).status).toBe(400);
  }
  expect((await post({...fatal, shader:e.shader})).status).toBe(400);
  expect((await post({...fatal, frames:[...fatal.frames, fatal.frames[0]]})).status).toBe(400);
});

it('retries in the same visit, retains the first shader alongside a fatal, and clears both on opt-out', async () => {
  const {log, sent, storage, createDiagnostics} = await setup();
  log.claim();
  const shader = { id:'GLSL-00000000', program:'', vertex:'', fragment:'compile failed', vertexOK:true, fragmentOK:false, linked:false, lost:false };
  fetch.mockImplementation(async (_, options) => { sent.push(JSON.parse(options.body)); return {status:503}; });
  log.error('SHADER_COMPILE', 'fragment', new Error(), shader);
  log.fail('WEBGL_CONTEXT_LOST');
  const ids = sent.slice(-2).map(e => e.id);
  await vi.advanceTimersByTimeAsync(5001);
  expect(sent.slice(-2).map(e => e.id)).toEqual(ids);
  const next = createDiagnostics();
  expect(sent.slice(-2).map(e => e.id).sort()).toEqual(ids.sort());
  next.set(false);
  expect([...storage.keys()].filter(k => k.startsWith('op2.diagnostics.'))).toEqual([]);
  const before = sent.length;
  await vi.advanceTimersByTimeAsync(6000);
  expect(sent).toHaveLength(before);
});

it('bounds warnings and detects a visible stall even if warnings keep arriving', async () => {
  const {log, sent} = await setup();
  log.claim(); log.progress('materials');
  for (let i = 0; i < 115; i++) { log.warn('asset-retry'); vi.advanceTimersByTime(700); }
  const stall = sent.find(e => e.kind === 'stall');
  expect(stall.trail).toHaveLength(100);
  expect(stall.trail.map(t => t[1])).toContain('materials');
  expect((await post(stall)).status).toBe(201);
  expect((await post({...stall, trail:[...stall.trail,[1,'html']]})).status).toBe(400);
});

it('captures rejected imports before main takes over without exposing exception text or duplicating later failures', async () => {
  const {log, sent} = await setup();
  const reject = () => window.dispatchEvent(Object.assign(new Event('unhandledrejection'), {reason:new TypeError('private')}));
  reject();
  log.enter();
  reject();
  expect(sent.filter(e => e.stage === 'early-promise')).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toContain('private');
  expect((await post(sent.find(e => e.stage === 'early-promise'))).status).toBe(201);
});

it('keeps checkpoints from consuming the ordinary incident allowance on rapid restarts', async () => {
  const {log, sent} = await setup();
  log.claim(); log.progress('webgl'); log.fail('WEBGL_UNAVAILABLE');
  const seen = new Set();
  const limit = async ({key}) => {
    const success = !seen.has(key);
    seen.add(key);
    return {success};
  };
  const statuses = [];
  for (const event of sent.slice(1)) statuses.push((await post(event, 'US', limit)).status);
  expect(statuses).toEqual([201,429,201]);
});
