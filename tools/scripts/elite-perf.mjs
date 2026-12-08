// What Elite Troops cost a frame: the same crowd on the same spots, once with 18 Elites (Phalanx, Hammer and Anvil,
// Breach and Flush) among 14 Garrison men and once with 32 Garrison men. The waves are held, the player cannot be hurt,
// stands still and looks at them while they fight. Run it on a quiet machine, once each way.
//
//   PERF_MODE=elite node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&autostart=1" \
//     --w 1440 --h 900 --dpr 2 --timeout 600 --script tools/scripts/elite-perf.mjs --out tools/out/<you>/perf-elite.png
//
// PERF_MODE elite | plain, PERF_THROTTLE (2: processor slowed, about the owner's M1), PERF_SECONDS (20),
// PERF_PROFILE=1 also samples the processor and lists the functions with the most self time.
export default async function (page, { sleep, shot }) {
  const mode = process.env.PERF_MODE ?? 'elite';
  const throttle = Number(process.env.PERF_THROTTLE ?? 2);
  const seconds = Number(process.env.PERF_SECONDS ?? 20);
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost, null, { timeout: 240000 });
  const setup = await page.evaluate(async mode => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const waves = o.waves;
    waves.nextWaveIn = 1e9;
    ctx.enemies.killAll('lab');
    ctx.player.modifiers.invulnerable = true;
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    // The yard: stand the player at one end and the crowd 9 to 24 m ahead of him.
    const p0 = ctx.player.position.clone();
    let yaw = 0, best = -1;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      let open = 0;
      for (let d = 3; d <= 26; d += 1.5) {
        const x = p0.x - Math.sin(a) * d, z = p0.z - Math.cos(a) * d;
        const g = nav.groundHeight(x, p0.y + 1, z);
        if (!Number.isNaN(g) && Math.abs(g - p0.y) < 0.3) open++;
      }
      if (open > best) { best = open; yaw = a; }
    }
    ctx.player.yaw = yaw;
    ctx.player.pitch = -0.05;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const spots = [];
    for (let d = 9; d <= 30 && spots.length < 32; d += 2.1) {
      for (let s = -5.6; s <= 5.61 && spots.length < 32; s += 1.6) {
        const q = new V(p0.x + fx * d + fz * s, p0.y, p0.z + fz * d - fx * s);
        const out = new V();
        if (!nav.nearest(q, 2.5, out)) continue;
        if (spots.some(o2 => o2.distanceTo(out) < 1.1)) continue;
        spots.push(out.clone());
      }
    }
    const teams = ['phalanx', 'hammer', 'breach'];
    let at = 0;
    const garrison = ['trooper', 'trooper', 'gunner', 'brute', 'sniper', 'rocketeer', 'trooper', 'riot', 'warden', 'trooper', 'gunner'];
    const put = (n, ids) => {
      for (let i = 0; i < n; i += 6) {
        const size = Math.min(6, n - i);
        const q = o.muster(size, spots[at % spots.length]);
        for (let j = 0; j < size; j++, at++) o.enlistInto(q, ids[at % ids.length], spots[at % spots.length]);
      }
    };
    if (mode === 'elite') {
      for (const t of teams) {
        const places = Array.from({ length: 6 }, () => spots[at++ % spots.length]);
        o.elite.deploy(t, places);
      }
      put(Math.max(0, spots.length - 18), garrison);
    } else put(spots.length, garrison);
    return { spots: spots.length, alive: ctx.enemies.alive.length, elites: o.elite.soldiers.length, open: best };
  }, mode);
  // Let the models, shaders and first orders settle.
  await sleep(6000);
  await page.evaluate(() => { const { ctx } = window.__op2; ctx.player.modifiers.invulnerable = true; ctx.waves.nextWaveIn = 1e9; });
  await shot('start');
  const cdp = await page.context().newCDPSession(page);
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await sleep(1000);
  if (process.env.PERF_PROFILE === '1') {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
    await cdp.send('Profiler.start');
  }
  await page.evaluate(() => {
    const { ctx, game } = window.__op2;
    const r = ctx.render.renderer;
    const perf = window.__perf = { frames: [], on: true };
    let last = performance.now();
    const tick = now => {
      if (!perf.on) return;
      requestAnimationFrame(tick);
      perf.frames.push([now - last, game.cpuMs ?? 0, r.info.render.calls, r.info.render.triangles, ctx.enemies.alive.length]);
      last = now;
      ctx.player.modifiers.invulnerable = true;
      ctx.waves.nextWaveIn = 1e9;
    };
    requestAnimationFrame(tick);
  });
  await sleep(seconds * 1000);
  const frames = await page.evaluate(() => { window.__perf.on = false; return window.__perf.frames.slice(2); });
  let top = null;
  if (process.env.PERF_PROFILE === '1') {
    const { profile } = await cdp.send('Profiler.stop');
    const self = new Map();
    const byId = new Map(profile.nodes.map(n => [n.id, n]));
    const dt = profile.timeDeltas;
    for (let i = 0; i < profile.samples.length; i++) {
      const n = byId.get(profile.samples[i]);
      const f = n.callFrame;
      const key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/src\//, '').replace(/\?.*$/, '')}:${f.lineNumber + 1}`;
      self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0));
    }
    const total = dt.reduce((a, b) => a + b, 0);
    const list = [...self.entries()].sort((a, b) => b[1] - a[1]);
    top = {
      all: list.slice(0, 30).map(([k, v]) => `${(v / 1000 / frames.length).toFixed(3)} ms/frame ${k}`),
      elite: list.filter(([k]) => /elite|shield|cape|specialist/i.test(k)).slice(0, 20).map(([k, v]) => `${(v / 1000 / frames.length).toFixed(3)} ms/frame ${k}`),
      eliteTotal: +(list.filter(([k]) => /\/elite|characters\/elite|enemies\/outpost\/elite/.test(k)).reduce((a, [, v]) => a + v, 0) / 1000 / frames.length).toFixed(3),
      totalMs: +(total / 1000).toFixed(0),
    };
  }
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await shot('end');
  const q = (list, f) => list.length ? list[Math.min(list.length - 1, Math.floor(list.length * f))] : 0;
  const r2 = v => Math.round(v * 100) / 100;
  const col = i => frames.map(f => f[i]).sort((a, b) => a - b);
  const gap = col(0), work = col(1);
  return {
    mode, throttle, seconds, setup, frames: frames.length,
    frameMs: { median: r2(q(gap, 0.5)), p95: r2(q(gap, 0.95)), p99: r2(q(gap, 0.99)), worst: r2(gap.at(-1)) },
    cpuMs: { median: r2(q(work, 0.5)), p95: r2(q(work, 0.95)), p99: r2(q(work, 0.99)), worst: r2(work.at(-1)) },
    drawCalls: q(col(2), 0.5), triangles: q(col(3), 0.5), alive: { first: frames[0]?.[4], last: frames.at(-1)?.[4] }, top,
  };
}
