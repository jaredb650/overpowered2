// Animation Studio range trigger. Add &liquid6=0 for the preceding path.
// OP2_FLUID_LOG=/absolute/file.jsonl records transitions on the blood clock.
// The "play" probe runs through tools/shot.mjs and uses actual input.
import { appendFileSync } from 'node:fs';
import * as steady from './lib/steady.mjs';

export async function before(page) {
  if (process.env.OP2_FLUID === 'play') {
    await steady.install(page, { seed: 19 });
    // The frozen page gets no real idle gaps. Give the sound bank time
    // to load before measuring random calls, including sample choices.
    await page.addInitScript(() => {
      window.requestIdleCallback = cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 12 }), 2);
      window.cancelIdleCallback = clearTimeout;
    });
  }
  await page.addInitScript(() => {
    let seed = 19;
    Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 3, autoQuality: false }));
  });
}

export default async function fluid(page, { sleep }) {
  const mode = process.env.OP2_FLUID ?? 'sheet';
  if (mode === 'play') return play(page);
  if (mode === 'profile') return profile(page);
  if (process.env.OP2_FLUID_LOG) await page.exposeFunction('logFluid', row => {
    appendFileSync(process.env.OP2_FLUID_LOG, JSON.stringify(row) + '\n');
  });
  for (let i = 0; i < 320 && !await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing'); ++i) {
    await page.waitForTimeout(50);
    await sleep(64);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2, { player, render: r, physics } = ctx;
    const code = await (await fetch('/src/fx/liquid.ts')).text();
    const T = await import(code.match(/from "([^"]*\/three\.js[^"]*)"/)[1]);
    const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
    r.dynamicResolution.enabled = false;
    r.viewScene.visible = false;
    window.__lab.settings.overlay = false;
    const canvas = r.renderer.domElement;
    for (const el of document.body.children) if (!el.contains(canvas)) el.style.visibility = 'hidden';
    for (const el of canvas.parentElement.children) if (el !== canvas) el.style.visibility = 'hidden';
    ctx.enemies.reset();
    player.teleport(v(0.70, 0.1, 8.57), 0.620);
    player.pitch = -0.585;
    ctx.camera.setBaseFov(62);
    function panel(p, h, q, color) {
      const mesh = new T.Mesh(new T.BoxGeometry(2 * h.x, 2 * h.y, 2 * h.z),
        new T.MeshStandardMaterial({ color, roughness: 0.70, emissive: 0x55585a }));
      mesh.position.copy(p);
      mesh.quaternion.copy(q);
      r.scene.add(mesh);
      return { mesh, c: physics.addStaticBox(p, h, q, 'concrete') };
    }
    panel(v(0, 1.1, 7.25), v(0.83, 0.42, 0.05), new T.Quaternion(), 0xadadab);
    const q = new T.Quaternion().setFromAxisAngle(v(1), 0.43);
    const n = v(0, 1).applyQuaternion(q), along = v(0, 0, 1).applyQuaternion(q);
    const first = v(0, 1.015, 7.398).addScaledVector(n, -0.027);
    panel(first, v(0.8, 0.027, 0.11), q, 0xbdbcb1);
    panel(first.clone().addScaledVector(along, 0.20), v(0.8, 0.027, 0.09), q, 0x8a9da0);
    const deck = panel(v(-1.65, 0.505, 7.70), v(0.86, 0.04, 0.26), new T.Quaternion(), 0xc1b8ab);
    window.fluidFixture = { v, deck };
  });
  await sleep(400);
  return page.evaluate(mode => {
    const { ctx } = window.__op2, { fx } = ctx, { core } = fx, { deck, v } = window.fluidFixture;
    fx.clear();
    const start = core.bloodNow, l = core.liquid, sync = l.sync;
    let disturbed = false, last;
    l.sync = function(now) {
      const seconds = now - start;
      const ease = t => (t = Math.max(0, Math.min(1, t)), t * t * (3 - 2 * t));
      const x = -1.65 + 1.65 * ease((seconds - 1.1) / 0.37) + 0.22 * ease((seconds - 2.1) / 0.38);
      if (x !== deck.mesh.position.x) {
        deck.mesh.position.x = x;
        deck.c.setTranslation(deck.mesh.position);
      }
      if (!disturbed && seconds >= 2.97) {
        this.pressure(v(-0.02, 0.71, 7.72), v(1, 0.18, 0), 1.08, 3.9);
        disturbed = true;
      }
      sync.call(this, now);
      const w = this.runoff;
      const state = { sheet: this.stats.live, wall: { ...w.stats }, flow: { ...w.flow.stats },
        flights: { ...w.flights.stats }, pools: { ...w.pools.stats }, inlets: { ...w.inlets } };
      const key = JSON.stringify(state);
      if (key !== last) window.logFluid?.({ ms: Math.round(seconds * 1000), ...state, balance: this.balance() });
      last = key;
    };
    const p = v(0, 1.24, 7.462), dir = v(0, 0, 1);
    if (mode === 'puff') fx.bloodPuff(p, dir, 0.94, 1.1, 'shotgun');
    else l.launch(p, dir, 0.91, 0.48, 'bullet');
    return { mode, eye: ctx.player.eye.toArray(), quality: ctx.render.qualityLevel, start, input: l.balance() };
  }, mode);
}

async function play(page) {
  await steady.ready(page, { until: "!!window.__lab && window.__op2?.game.state === 'playing'" });
  await steady.ready(page, { until: 'window.__op2.ctx.audio.loaded', grace: 2, patience: 10000, timeout: 60000 });
  await steady.frames(page, 150);
  if (!await page.evaluate(() => window.__lab && window.__op2?.game.state === 'playing')) throw Error('Range not ready');
  return page.evaluate(({ weapon, trace }) => {
    const { game, ctx } = window.__op2, { player: p, render: r, fx } = ctx, lab = window.__lab;
    const V = p.eye.constructor, frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const run = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = false;
    p.modifiers.invulnerable = true;
    r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    p.teleport(new V(0, 0.1, 9), 0);
    ctx.weapons.give(weapon);
    ctx.weapons.switchTo(weapon);
    ctx.weapons.refillMagazines();
    for (let i = 0; i < 59; ++i) run();
    let seed = 33;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    fx.clear();
    const e = lab.spawner.place('trooper', new V(0, 0, 5.9), 'off');
    e.yaw = 0;
    // Even an idle range actor otherwise schedules a random AI tick.
    e.thinkAt = e.barkAt = Infinity;
    e.health = e.maxHealth = 2400;
    for (let i = 0; i < 30; ++i) run();
    const l = fx.core.liquid, w = l.runoff, hits = [], frames = [];
    const counts = [];
    let rolls = 0;
    seed = 33;
    const random = Math.random;
    const sites = new Map(), order = [];
    Math.random = () => {
      rolls++;
      if (trace) {
        const call = new Error().stack.split('\n').slice(2, 6).map(line => line.trim()
          .replace(location.origin + '/', '').replace(/@fs\/.*?\/deps\//, 'deps/').replace(/\?.*?:/, ':')).join(' → ');
        if (!sites.has(call)) sites.set(call, sites.size);
        order.push(sites.get(call));
      }
      return random();
    };
    let i, maxError = 0, maxAir = 0, maxPairs = 0;
    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (enemy === e) hits.push({ frame: i, region: damage?.region, health: e.health });
    });
    for (i = -8; i < 195; ++i) {
      const dir = new V(0.06, 1.27, 5.9).sub(p.eye);
      if (i < 62) {
        p.yaw = Math.atan2(-dir.x, -dir.z);
        p.pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
      } else p.pitch = Math.max(-0.61, p.pitch - 0.018);
      if (i === 0 || i === 48) ctx.input.simulate('fire', i === 0);
      run();
      counts.push(rolls);
      const b = l.balance();
      maxError = Math.max(maxError, Math.abs(b.error));
      maxAir = Math.max(maxAir, w.flights.stats.live);
      maxPairs = Math.max(maxPairs, fx.core.bloodHose.mesh.geometry.drawRange.count);
      if (i >= 0 && i % 15 === 0) frames.push({ frame: i, balance: b });
    }
    const gl = r.renderer.getContext();
    return { query: location.search, weapon, rolls, counts, trace: trace && { sites: [...sites.keys()], order },
      audioLoaded: ctx.audio.loaded, quality: r.qualityLevel, hits, frames, maxError, maxAir, maxPairs,
      sheet: l.stats, wall: w.stats, flow: w.flow.stats, flights: w.flights.stats, pools: w.pools.stats, inlets: w.inlets,
      gl: gl.getError(), lost: gl.isContextLost() };
  }, { weapon: process.env.OP2_FLUID_WEAPON ?? 'smg', trace: process.env.OP2_FLUID_TRACE === '1' });
}

// Sustained local load with a GPU fence. These are controlled source
// calls in the range, independent of combat damage or network timing.
async function profile(page) {
  await page.waitForFunction(() => window.__lab && window.__op2?.game.state === 'playing', null, { timeout: 125000 });
  return page.evaluate(() => {
    const { game, ctx } = window.__op2, { player: p, render: r, fx } = ctx, lab = window.__lab;
    const V = p.eye.constructor, frame = game.frame.bind(game), tick = ctx.time.tick.bind(ctx.time);
    game.frame = ctx.time.tick = () => {};
    const gl = r.renderer.getContext(), px = new Uint8Array(4);
    const fence = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const run = () => { tick(1 / 60); frame(true); };
    lab.settings.overlay = lab.settings.progression = false;
    p.modifiers.invulnerable = true;
    r.dynamicResolution.enabled = false;
    ctx.enemies.reset();
    p.teleport(new V(0, 0.1, 9), 0);
    p.pitch = -0.21;
    for (let i = 0; i < 40; ++i) run();
    for (let i = 0; i < 8; ++i) {
      const e = lab.spawner.place('trooper', new V((i - 3.5) * 0.97, 0, 4.6 - i % 2), 'off');
      e.yaw = 0;
      e.thinkAt = e.barkAt = Infinity;
    }
    for (let i = 0; i < 40; ++i) run();
    let seed = 123;
    Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    fx.clear();
    r.decals.clear();
    const l = fx.core.liquid, w = l.runoff;
    const source = new V(), dir = new V(0, -0.2, -1).normalize();
    const phases = [];
    const sync = l.sync.bind(l);
    let cpu = 0;
    l.sync = now => {
      const start = performance.now();
      sync(now);
      cpu += performance.now() - start;
    };
    function summary(samples) {
      const sorted = samples.slice().sort((a, b) => a - b);
      return { median: sorted[sorted.length >> 1], p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
        peak: sorted.at(-1), mean: samples.reduce((a, b) => a + b, 0) / sorted.length };
    }
    function sample(label, n, busy) {
      const total = [], simulation = [], queries = [], calls = [], triangles = [];
      const peak = { flights: 0, flow: 0, pools: 0, error: 0 };
      fence();
      for (let i = 0; i < n; ++i) {
        const before = l.stats.probes;
        cpu = 0;
        const t = performance.now();
        if (busy && i % 6 === 0) {
          source.set(0.92 * Math.sin(i * 0.29), 0.95 + 0.27 * Math.cos(i * 0.07), 6.32 + 0.42 * Math.cos(i * 0.24));
          fx.bloodPuff(source, dir, 0.84, 1.07, 'bullet');
          fx.bloodHit(source, dir, 0.82);
        }
        run();
        fence();
        total.push(performance.now() - t);
        simulation.push(cpu);
        queries.push(l.stats.probes - before);
        calls.push(r.renderer.info.render.calls);
        triangles.push(r.renderer.info.render.triangles);
        peak.flights = Math.max(peak.flights, w.flights.stats.live);
        peak.flow = Math.max(peak.flow, w.flow.stats.live);
        peak.pools = Math.max(peak.pools, w.pools.stats.live);
        peak.error = Math.max(peak.error, Math.abs(l.balance().error));
      }
      phases.push({ label, n, peak, total: summary(total), sync: summary(simulation),
        probes: summary(queries), calls: summary(calls), triangles: summary(triangles) });
    }
    sample('warm', 60, true);
    sample('burst', 240, true);
    sample('settled', 240, false);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { query: location.search, quality: r.qualityLevel, width: gl.drawingBufferWidth, height: gl.drawingBufferHeight,
      gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), phases,
      final: { sheet: l.stats, flights: w.flights.stats, pools: w.pools.stats, flow: w.flow.stats, inlets: w.inlets, balance: l.balance() },
      gl: gl.getError(), lost: gl.isContextLost() };
  });
}
