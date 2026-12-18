// Offline Pages regression. All requests, including the production hostname, terminate here.
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import assert from 'node:assert/strict';
import worker from './worker.js';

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
  page.setDefaultTimeout(90000);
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
  assert.deepEqual(errors, []);
  console.log('Passed blocked entry, PR gameplay metrics, F8 with image, context loss, shared ID and crash overlay.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
