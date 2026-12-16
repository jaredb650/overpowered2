// tools/shot.mjs, a fresh browser per run. OPENING_PIXELS=1 is a separate replay
// with a frozen clock. OPENING_PROFILE=1 instruments calls and can change timings.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as steady from './lib/steady.mjs';

const pixels = process.env.OPENING_PIXELS === '1';
const profile = process.env.OPENING_PROFILE === '1';
const quality = Number(process.env.QUALITY ?? 3);

export async function before(page) {
  if (pixels) {
    await steady.install(page, { seed: 19 });
    await page.addInitScript(() => {
      const frame = requestAnimationFrame;
      window.requestAnimationFrame = cb => frame(t => {
        if (window.__op2?.game.state !== 'playing') cb(t);
      });
      window.requestIdleCallback = () => 0;
    });
  }
  await page.addInitScript(quality => {
    // Some systems retain the startup function. Reset the same stream for
    // setup and replay so those draws are included in the comparison too.
    const rng = window.openingRng = { seed: 19, rolls: 0 };
    Math.random = () => {
      rng.rolls++;
      return (rng.seed = Math.imul(rng.seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    };
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality, autoQuality: false }));
  }, quality);
}

async function play({ pixels, profile }) {
  const { game, ctx } = window.__op2, lab = window.__lab;
  const p = ctx.player, r = ctx.render, V = p.eye.constructor;
  const frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
  game.frame = ctx.time.tick = () => {};
  const advance = () => { tick(1 / 60); frame(true); };
  lab.settings.overlay = lab.settings.progression = r.dynamicResolution.enabled = false;
  ctx.time.elapsed = ctx.time.playerElapsed = ctx.time.realElapsed = 1;
  ctx.time.frame = 60;
  if (pixels) ctx.time.displayDt = 1 / 60;
  p.modifiers.invulnerable = true;
  ctx.enemies.reset();
  lab.spawner.clearBodies();
  p.teleport(new V(0, 0.1, 9), 0);
  ctx.weapons.give('harrow');
  ctx.weapons.switchTo('harrow');
  ctx.weapons.refillMagazines();
  for (let i = 0; i < 60; i++) advance();
  const rng = window.openingRng, bootRolls = rng.rolls;
  rng.seed = 521;
  rng.rolls = 0;
  const target = lab.spawner.place('trooper', new V(0, 0, 5.9), 'off');
  target.yaw = 0;
  target.health = target.maxHealth = 2400;
  p.pitch = -0.08;
  for (let i = 0; i < 48; i++) advance();

  const gl = r.renderer.getContext(), pixel = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const renderer = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = renderer && gl.getParameter(renderer.UNMASKED_RENDERER_WEBGL);
  const dims = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const programs = r.renderer.info.programs;
  const resources = () => ({ ...r.renderer.info.memory, programs: programs.length });
  const render = r.render.bind(r);
  let drawAt = 0, hits = 0, n, draws = 0;
  r.render = (...args) => { drawAt = performance.now(); draws++; return render(...args); };
  ctx.events.on('enemy:hit', ({ enemy }) => { if (enemy === target) hits++; });

  const body = target.char, dir = new V();
  const trace = [], timings = [], sounds = [], hashes = [];
  if (profile) {
    for (const [obj, key] of [[ctx.gore, 'raycastCharacter'], [ctx.gore, 'wound'], [body.book, 'add'],
      [ctx.gore.surfaceBlood, 'bleedWound'], [ctx.characters.bloodPool, 'paintSoak'], [gl, 'getProgramInfoLog']]) {
      const call = obj[key].bind(obj);
      obj[key] = (...args) => {
        const begin = performance.now();
        const result = call(...args);
        if (n === 0) {
          const ms = performance.now() - begin;
          const program = obj === gl ? programs.find(p => p.program === args[0])?.cacheKey : undefined;
          timings.push({ key, ms, program });
        }
        return result;
      };
    }
  }
  if (pixels) {
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (...args) => {
      const [clip, opts] = args;
      sounds.push([n, clip, opts?.position?.toArray?.(), opts?.volume, opts?.pitch]);
      return play(...args);
    };
  }
  sync();
  const before = resources();
  const setupRolls = rng.rolls;
  rng.rolls = 0;
  rng.seed = 29771;
  for (n = -24; n < 50; n++) {
    dir.set(0.06, 1.27, 5.9).sub(p.eye);
    p.yaw = Math.atan2(-dir.x, -dir.z);
    p.pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
    const old = hits, begin = performance.now();
    if (n === 0 || n === 28) ctx.input.simulate('fire', n === 0);
    advance();
    const issued = performance.now();
    sync();
    const end = performance.now();
    if (gl.getError() || gl.isContextLost() || drawAt < begin) throw Error('Failed draw at ' + n);
    trace.push({
      n, hit: hits - old, health: target.health, slots: body.book.count, age: body.tissueAge,
      calls: r.drawCalls(), tris: r.lastTriangles, lod: body.lod, rolls: rng.rolls, seed: rng.seed,
      advance: drawAt - begin, submit: issued - begin, draw: issued - drawAt, total: end - begin,
    });
    if (pixels) {
      const bytes = new Uint8Array(dims[0] * dims[1] * 4);
      gl.readPixels(0, 0, ...dims, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      hashes.push(crypto.subtle.digest('SHA-256', bytes).then(b =>
        Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')));
    }
  }
  return {
    url: location.href, build: document.querySelector('script[type=module]').src,
    pixels, profile, gpu, dims, before, after: resources(), bootRolls, setupRolls,
    draws, hits, state: game.state, timings, trace, sounds, hashes: await Promise.all(hashes),
  };
}

export default async function opening(page, { outDir }) {
  if (pixels) await steady.ready(page, { until: "window.__op2?.game.state==='playing'&&!!window.__lab", grace: 10 });
  else await page.waitForFunction(() => window.__op2?.game.state === 'playing' && !!window.__lab, null, { timeout: 120000 });
  const playing = await page.evaluate(() => performance.now());
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  // The Lab starts optional cast loads after entering play. A quiet network
  // can still have pending bitmap decodes. Let frozen replays start together.
  if (pixels) await page.evaluate(async () => {
    await Promise.all(window.__op2.ctx.characters.loading.values());
  });
  const take = await page.evaluate(play, { pixels, profile });
  writeFileSync(join(outDir, 'take.json'), JSON.stringify({ ...take, playing, quality }));
  const first = take.trace[24];
  const checks = [
    { label: 'complete run', ok: take.draws === 74 && take.state === 'playing' },
    { label: 'first contact', ok: first.hit === 1 && first.slots > 0 && take.hits === 3 },
    { label: 'random stream', ok: take.bootRolls > 0 && take.setupRolls > 0 && first.rolls > 0 },
    { label: 'clock', ok: pixels || take.trace.every(t => t.total >= t.submit && t.advance >= 0 && t.draw >= 0) },
    { label: 'colour and audio', ok: !pixels || (take.hashes.length === 74 && take.sounds.length > 0) },
  ];
  return { checks, first: pixels ? undefined : first, programs: take.before.programs };
}
