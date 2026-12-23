// Offline Pages regression. All requests, including the production hostname, terminate here.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import assert from 'node:assert/strict';
import worker from './worker.js';
import { translate } from './issues.mjs';

const site = 'https://overpowered2.com';
const root = resolve(process.env.OP2_DIST || 'dist');
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
try {
  const events = [], samples = [], errors = [];
  async function received(check) {
    for (let i=0; i<100 && !events.some(check); i++) await new Promise(r => setTimeout(r, 50));
    assert(events.some(check), JSON.stringify({errors, kinds:events.map(e => e.kind)}));
  }
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: {width: 960, height: 540} });
  const shots = process.env.OP2_RECOVERY_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  page.setDefaultTimeout(150000);
  page.on('console', msg => {
    if (/Shader failure|Invalid value used as weak map key|INVALID_OPERATION|without sky reflections|GL_INVALID/i.test(msg.text())) {
      errors.push(msg.text().slice(0, 200));
    }
  });
  let blockEntry = true;
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'op2-performance.jaredb650.workers.dev') {
      const body = request.postData() || '';
      const req = new Request(url, { method: 'POST', body, headers: { Origin: site, 'Content-Length': String(Buffer.byteLength(body)) } });
      req.cf = { country: 'PR' };
      const response = await worker.fetch(req, { WRITES: { limit: async () => ({success:true}) },
        REPORTS: { put: async (key, data, opts) => {
          if (key.startsWith('diagnostics/')) events.push(JSON.parse(data));
          else samples.push(JSON.parse(opts.customMetadata.row));
        } } });
      if (!response.ok) errors.push(url.pathname + ' ' + response.status + ' ' + body.slice(0, 700));
      return route.fulfill({status: response.status, headers: Object.fromEntries(response.headers)});
    }
    if (url.origin !== site || (blockEntry && url.pathname.endsWith('.js'))) return route.abort();
    const path = resolve(root, '.' + (url.pathname.endsWith('/') ? url.pathname + 'index.html' : decodeURIComponent(url.pathname)));
    if (!path.startsWith(root + sep) || !existsSync(path)) return route.fulfill({status:404});
    return route.fulfill({path});
  });
  await page.goto(site + '/play/');
  await page.getByText('Game failed to start', {exact:false}).waitFor();
  await received(e => e.kind === 'fatal' && e.code === 'CODE_CHUNK_FAILED');
  blockEntry = false;
  await page.evaluate(() => localStorage.setItem('op2.settings.v1', JSON.stringify({quality:3, music:0})));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__op2?.game.state === 'menu' || document.querySelector('.op2-error'));
  assert.equal(await page.locator('.op2-error').count(), 0);
  const verifySky = async safe => {
    const state = await page.evaluate(() => {
      const render = window.__op2.ctx.render;
      const map = render.scene.environment;
      return {
        pmrem: map?.isPMREMTexture, same: map === render.viewScene.environment,
        faces: map?.image.length, mips: map?.image[0].mipmaps.length,
        safe: window.op2Diagnostics.info.safe, width: render.decalSheetWidth,
        staticDecals: !!render.decalAtlas.albedo.isDataTexture,
        error: render.renderer.getContext().getError(),
      };
    });
    assert.deepEqual(state, { pmrem: true, same: true, faces: 6, mips: 6, safe, width: safe ? 1024 : 2048, staticDecals: safe, error: 0 });
  };
  await verifySky(false);
  await page.keyboard.press('F8');
  const dialog = page.locator('#op2-feedback');
  await dialog.locator('textarea').fill('Synthetic test');
  await dialog.locator('input').check();
  await dialog.locator('img').waitFor();
  await dialog.getByText('Send report').click();
  await dialog.getByText('Report sent', {exact:false}).waitFor();
  await dialog.getByText('Close').click();
  assert(events.some(e => e.kind === 'feedback' && e.image.startsWith('data:image/jpeg')));
  await page.evaluate(() => window.__op2.game.newRun());
  for (let i=0; i<600 && !samples.some(s => s.kind === 'play'); i++) await new Promise(r => setTimeout(r, 100));
  const play = samples.find(s => s.kind === 'play');
  assert(play && play.p99Ms >= play.p50Ms && play.triangles > 0, JSON.stringify({samples, errors}));
  await page.evaluate(() => window.__op2.ctx.render.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await page.locator('#op2-fatal-error').waitFor();
  await received(e => e.kind === 'fatal' && e.code === 'WEBGL_CONTEXT_LOST');
  const lost = events.find(e => e.kind === 'fatal' && e.code === 'WEBGL_CONTEXT_LOST');
  assert(lost && samples.some(s => s.session === lost.session));
  assert(events.some(e => e.kind === 'ready'));
  if (shots) await page.screenshot({path:resolve(shots, 'lost.png')});
  console.log('Passed blocked entry, normal sky, gameplay, F8, context loss and shared ID.');

  // Lose the real WebGL context on the first fence after the sheet, before sky/world setup.
  // Restore it immediately afterwards to catch a stale continuation from the original boot.
  await page.addInitScript(() => {
    if (!location.search.includes('lossTest') || location.search.includes('safe=1')) return;
    const proto = WebGL2RenderingContext.prototype;
    const original = proto.fenceSync;
    proto.fenceSync = function (...args) {
      if (this.canvas.id !== 'game') return original.apply(this, args);
      proto.fenceSync = original;
      const loss = this.getExtension('WEBGL_lose_context');
      window.lossProgress = document.querySelector('.ld-pct')?.textContent;
      this.canvas.addEventListener('webglcontextlost', () => setTimeout(() => loss.restoreContext(), 50), {once:true});
      this.canvas.addEventListener('webglcontextrestored', () => { window.restored = true; }, {once:true});
      loss.loseContext();
      return null;
    };
  });
  await page.goto(site + '/play/?lossTest=1', {waitUntil:'domcontentloaded'});
  await page.locator('#op2-fatal-error').waitFor();
  await page.waitForFunction(() => window.restored);
  const bootId = await page.evaluate(() => window.op2Diagnostics.session);
  await received(e => e.session === bootId && e.kind === 'fatal' && e.code === 'WEBGL_CONTEXT_LOST');
  const atFence = e => e.session === bootId && e.trail.at(-1)?.[1] === 'gpu-fence';
  await received(e => atFence(e) && e.kind === 'checkpoint');
  assert(events.some(e => atFence(e) && e.kind === 'fatal'));
  assert.equal(await page.evaluate(() => window.lossProgress), '6%');
  assert.equal(await page.evaluate(() => !!window.__op2), false);
  if (shots) await page.screenshot({path:resolve(shots, 'boot-loss.png')});
  await page.getByRole('button', {name:'Retry with safe graphics'}).click();
  await page.waitForURL('**/play/?lossTest=1&safe=1');
  await page.waitForFunction(() => window.__op2?.game.state === 'menu' || document.querySelector('.op2-error'));
  assert.equal(await page.locator('.op2-error').count(), 0);
  await verifySky(true);
  await received(e => e.kind === 'ready' && e.safe);
  await page.evaluate(() => window.__op2.game.newRun());
  await page.waitForFunction(() => window.__op2.game.state === 'playing');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await verifySky(true);
  assert(!events.some(e => e.session === bootId && (e.kind === 'ready' || e.code === 'SHADER_COMPILE')));
  if (shots) await page.screenshot({path:resolve(shots, 'safe-play.png')});
  assert.deepEqual(errors, []);
  console.log('Passed forced loss and restoration at 6%, stopped boot and safe retry.');
  // Exercise the real Three callback and intake with a broken GLSL program.
  // No reload, player action, copied console text or next-visit recovery.
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const source = proto.shaderSource;
    proto.shaderSource = function (shader, text) {
      if (this.canvas.id === 'game' && text.includes('surface_decals(vUv)')) {
        proto.shaderSource = source;
        text += '\nvoid op2Fault() { op2MissingSymbol(); }';
      }
      return source.call(this, shader, text);
    };
  });
  await page.goto(site + '/play/', {waitUntil:'domcontentloaded'});
  const broken = await page.evaluate(() => window.op2Diagnostics.session);
  await received(e => e.session === broken && e.shader);
  const failure = events.find(e => e.session === broken && e.shader);
  assert.equal(failure.stage, 'fragment');
  assert.equal(failure.shader.fragmentOK, false);
  assert.equal(failure.shader.lost, false);
  assert.match(failure.shader.fragment, /op2MissingSymbol/);
  assert(failure.trail.some(([, stage]) => stage === 'materials'));
  assert(failure.frames.length > 6);
  const frames = failure.frames.map(f => translate(f, resolve(root, 'assets')));
  if (existsSync(resolve(root, 'assets', failure.frames[0].split(':')[0] + '.map'))) {
    assert(frames.some(f => f.includes('TextureBaker.ts')), frames.join('\n'));
  }
  console.log('Captured first-load shader failure in the same visit.', failure.shader, frames);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
