// Offline compatibility and frame-time run on an actual Pages build. No network or live telemetry.
import { chromium, firefox, webkit } from 'playwright-core';
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { SCENARIOS } from '../scripts/lib/solo-scenarios.mjs';
import { mulberry32 } from '../scripts/lib/steady.mjs';

const env = process.env;
const site = 'https://op2.test';
const dist = resolve(env.OP2_DIST || 'dist');
const seconds = Number(env.OP2_SECONDS || 20);
const viewport = { width: Number(env.OP2_WIDTH || 1280), height: Number(env.OP2_HEIGHT || 720) };
const scenario = SCENARIOS.crucible;
if (!existsSync(resolve(dist, 'play/index.html'))) throw Error('Build the demo first or point OP2_DIST at the extracted Pages build.');
if (!(seconds >= 3 && seconds <= 180)) throw Error('OP2_SECONDS must be between 3 and 180.');

async function check(name) {
  const engine = { chromium, chrome: chromium, edge: chromium, gx: chromium, firefox, webkit }[name];
  if (!engine) throw Error('Unknown browser ' + name);
  const executablePath = env['OP2_' + name.toUpperCase() + '_BIN'];
  if (['gx', 'chrome', 'edge'].includes(name) && !executablePath) throw Error('Specify a dedicated OP2_' + name.toUpperCase() + '_BIN for testing');
  const gpu = engine === chromium && env.OP2_ANGLE;
  const browser = await engine.launch({
    headless: env.OP2_HEADED !== '1',
    ...(executablePath ? { executablePath } : engine === chromium ? { channel: 'chromium' } : {}),
    args: gpu ? ['--use-gl=angle', '--use-angle=' + gpu, '--enable-gpu', '--ignore-gpu-blocklist',
      ...(gpu === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : [])] : [],
  });
  let deadline;
  try {
    const errors = [];
    const page = await browser.newPage({ viewport, serviceWorkers: 'block' });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && /WebGL|shader|ERROR: 0:/.test(m.text())) errors.push(m.text().slice(0, 400)); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== site) return route.abort();
      const path = resolve(dist, '.' + decodeURIComponent(url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname));
      if (!path.startsWith(dist + sep) || !existsSync(path)) return route.fulfill({ status: 404 });
      return route.fulfill({ path });
    });
    await page.addInitScript('Math.random = (' + mulberry32 + ')(1)');
    await page.addInitScript(quality => {
      localStorage.setItem('op2.played.v1', '1');
      localStorage.setItem('op2.settings.v1', JSON.stringify({ music: 0, quality }));
    }, env.OP2_QUALITY === undefined ? undefined : Number(env.OP2_QUALITY));
    const start = Date.now();
    await page.goto(site + '/play' + scenario.url + '&drs=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__op2?.game?.state === 'playing' || document.querySelector('.op2-error'), null, { timeout: 120000 });
    const bootMs = Date.now() - start;
    const failure = await page.evaluate(() => document.querySelector('.op2-error')?.textContent);
    if (failure) throw Error(failure.slice(0, 350));
    const result = await Promise.race([
      page.evaluate(async ({ source, duration }) => {
        const { ctx, game } = window.__op2;
        const bot = (0, eval)('(' + source + ')');
        const memo = {}, samples = [];
        ctx.player.modifiers.invulnerable = true;
        const gl = ctx.render.renderer.getContext();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
        const frame = () => new Promise(requestAnimationFrame);
        const first = await frame();
        let last = first, peak = 0, minScale = 1, draws = 0;
        while (last - first < duration) {
          bot(ctx, game, samples.length, memo);
          const now = await frame();
          samples.push(now - last);
          last = now;
          const stats = game.stats();
          draws += stats.drawCalls;
          peak = Math.max(peak, stats.enemies);
          minScale = Math.min(minScale, ctx.render.renderSize().scale);
          if (gl.isContextLost()) throw Error('WebGL context lost');
        }
        if (!draws || game.state !== 'playing') throw Error('No playable frames');
        samples.sort((a,b) => a-b);
        const slow = samples.slice(-Math.ceil(samples.length / 100));
        const round = x => Math.round(10 * x) / 10;
        return { renderer, quality: ctx.render.qualityLevel, ...ctx.render.renderSize(), minScale,
          peakEnemies: peak, frames: samples.length, fps: round(1000 * samples.length / (last - first)),
          low: round(1000 * slow.length / slow.reduce((a,b) => a+b)), worstMs: round(samples.at(-1)),
          spikes: samples.filter(x => x >= 50).length };
      }, { source: String(scenario.bot), duration: seconds * 1000 }),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(Error('Frame loop stalled')), (seconds + 45) * 1000); }),
    ]);
    if (errors.length) throw Error(errors.slice(0, 3).join('\n'));
    if (env.OP2_MIN_FPS && result.fps < Number(env.OP2_MIN_FPS)) throw Error('Below FPS budget: ' + JSON.stringify(result));
    return { name, version: browser.version(), bootMs, ...result };
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

const browsers = process.argv.slice(2);
for (const name of browsers.length ? browsers : ['chromium', 'firefox', 'webkit']) {
  try { console.log(JSON.stringify(await check(name))); }
  catch (error) { console.error(name, error.message); process.exitCode = 1; }
}
