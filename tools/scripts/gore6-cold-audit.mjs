// Lossless first-person comparison using the existing execution traces.
// Run via tools/shot.mjs for each side, then pass the two shot directories here.
import { ok, deepEqual } from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import * as steady from './lib/steady.mjs';
import bayonet from './furrow-bayonet.mjs';
import record, { compare } from './gore6-executions.mjs';

export async function before(page) {
  await steady.install(page, { seed: 723 });
  await page.addInitScript(({ quality, picks }) => {
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality, autoQuality: false }));
    // Fixed idle work keeps background setup from interleaving with the
    // standing pose on a different tick from one fresh page to the next.
    window.requestIdleCallback = cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 12 }), 2);
    window.cancelIdleCallback = clearTimeout;
    // Keep the game on its first tick while the audio bank prepares. Its
    // completion otherwise changes how many playback variations are drawn.
    const raf = window.requestAnimationFrame, pending = [];
    window.requestAnimationFrame = cb => raf(t => {
      if (window.__op2?.game.state === 'playing' && !window.coldStarted) pending.push(cb);
      else cb(t);
    });
    window.coldPlay = () => {
      window.coldStarted = true;
      window.requestAnimationFrame = raf;
      for (const cb of pending) raf(cb);
    };
    const read = WebGL2RenderingContext.prototype.readPixels;
    const hashes = window.coldHashes = [], stills = window.coldStills = {};
    // The execution recorder reads one pixel after each real render. At that
    // same point, check the entire colour buffer, before JPEG encoding.
    WebGL2RenderingContext.prototype.readPixels = function (...args) {
      read.apply(this, args);
      if ((!window.execAudit && !window.__fb?.recording) || this.canvas.id !== 'game' || args[2] !== 1 || args[3] !== 1) return;
      const w = this.drawingBufferWidth, h = this.drawingBufferHeight;
      const pixels = new Uint8Array(w * h * 4);
      read.call(this, 0, 0, w, h, this.RGBA, this.UNSIGNED_BYTE, pixels);
      if (picks.includes(hashes.length)) stills[hashes.length] = this.canvas.toDataURL().split(',')[1];
      hashes.push(crypto.subtle.digest('SHA-256', pixels).then(bytes => new Uint8Array(bytes).toHex()));
    };
  }, { quality: Number(process.env.COLD_Q ?? 3), picks: (process.env.COLD_PNG ?? '').split(',').filter(Boolean).map(Number) });
}

// The Test Range path uses the existing live tap. This is the other place
// the game draws only a body between the world and the first-person rig.
async function stab(page, helpers) {
  await page.evaluate(() => {
    const { game, ctx } = window.__op2;
    const { render: r, time } = ctx, gl = r.renderer.getContext();
    const run = game.frame.bind(game), tick = time.tick.bind(time), split = time.split.bind(time);
    time.tick = () => tick(1 / 60);
    time.split = (_, ms) => split(1 / 60, ms);
    r.dynamicResolution.enabled = false;
    const frames = window.stabFrames = [], pixel = new Uint8Array(4);
    game.frame = draw => {
      run(draw);
      if (!window.__fb?.recording) return;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (!draw || gl.getError()) throw Error('Missing stab draw');
      const { state, health, tip, chest, pos } = window.__fb.samples.at(-1);
      frames.push({ state, health, tip, chest, pos, active: !!r.stabRoot });
      if (r.stabRoot && !window.stabImage) window.stabImage = gl.canvas.toDataURL().split(',')[1];
    };
  });
  await bayonet(page, steady.helpers(page, helpers));
  await steady.frames(page, 76);
  const { image, frames, query } = await page.evaluate(() => ({
    frames: window.stabFrames, image: window.stabImage, query: location.search,
  }));
  ok(image, 'The stab did not mask the body');
  ok(frames.some(f => f.health < frames[0].health), 'Stab did not damage the target');
  ok(!frames.at(-1).active, 'The mask was left active');
  writeFileSync(join(helpers.outDir, 'overlap.png'), Buffer.from(image, 'base64'));
  writeFileSync(join(helpers.outDir, 'trace.json.gz'), gzipSync(JSON.stringify({ kind: 'stab', query, frames })));
  return { frames: frames.length, occluded: frames.filter(f => f.active).length };
}

export default async function audit(page, helpers) {
  const range = process.env.FB_DO === 'stab';
  // The sandbox drops the actor's weapon before exposing __exec. Seed at
  // newRun, before placement, to match the initial position and spin.
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/Game.ts');
    const start = Game.prototype.newRun;
    Game.prototype.newRun = function () {
      let seed = 723;
      Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
      window.coldSeeded = true;
      return start.call(this);
    };
  });
  const until = range ? 'window.__lab && window.__op2?.game.state === "playing"' : '!!window.__exec';
  await steady.ready(page, { until, grace: 9 });
  ok(await page.evaluate(() => window.coldSeeded));
  await steady.ready(page, { until: 'window.__op2.ctx.audio.loaded', grace: 2, patience: 10000 });
  // The Range can enter play with optional characters still decoding.
  // Let their construction finish before seeding the replay and spawning
  // the actor, or a late constructor can change the opening idle pose.
  if (range) await page.evaluate(async () => {
    await Promise.all(window.__op2.ctx.characters.loading.values());
  });
  await page.evaluate(() => {
    window.coldPlay();
    let seed = 723;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  });
  const quality = await page.evaluate(() => window.__op2.ctx.render.qualityLevel);
  ok(quality === Number(process.env.COLD_Q ?? 3));
  const run = await (range ? stab : record)(page, helpers);
  const hash = await page.evaluate(() => Promise.all(window.coldHashes));
  const stills = await page.evaluate(() => window.coldStills);
  for (const [i, data] of Object.entries(stills)) writeFileSync(join(helpers.outDir, i + '.png'), Buffer.from(data, 'base64'));
  ok(hash.length === run.frames);
  writeFileSync(join(helpers.outDir, 'hash.json'), JSON.stringify(hash));
  return { ...run, quality };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a, b] = process.argv.slice(2);
  const hashes = dir => JSON.parse(readFileSync(join(dir, 'hash.json')));
  const trace = dir => JSON.parse(gunzipSync(readFileSync(join(dir, 'trace.json.gz'))));
  const left = trace(a), right = trace(b), before = hashes(a), after = hashes(b);
  const query = new URLSearchParams(left.query);
  for (const name of ['occlusion6', 'warm6']) {
    ok(query.get(name) === '0');
    query.delete(name);
  }
  left.query = '?' + query;
  if (left.kind === 'stab') deepEqual(left, right);
  const diff = left.kind === 'stab' ? { kind: left.kind, samples: left.frames.length } : compare(left, right);
  const changed = after.flatMap((h, i) => h !== before[i] ? [i] : []);
  const pixelCounts = changed.map(i => {
    const files = [a, b].map(dir => join(dir, i + '.png'));
    if (!files.every(path => existsSync(path))) return { i };
    const [u, v] = files.map(path => PNG.sync.read(readFileSync(path)));
    ok(u.width === v.width && u.height === v.height);
    let count = 0, max = 0;
    for (let p = 0; p < u.data.length; p += 4) {
      let d = 0;
      for (let k = p; k < p + 4; k++) d = Math.max(d, Math.abs(u.data[k] - v.data[k]));
      if (d) count++;
      max = Math.max(max, d);
    }
    return { i, count, max };
  });
  console.log(JSON.stringify({ ...diff, changedPixelsAt: changed, pixelCounts }, null, 2));
  if (left.kind !== 'stab') ok(diff.eventsMatch && diff.recovered && !Object.keys(diff.changed).length);
  ok(after.length === before.length && after.length === diff.samples);
  ok(changed.length === 0, changed.length + ' image hashes differ, inspect paired frames');
}
