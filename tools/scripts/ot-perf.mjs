// Overtime's heaviest stage-1 moment: a forced round 26 with the crowd up and transports roping in, measured with the processor
// throttled. Piece 1B's finish line: median frame 16.7 ms or better at 2x throttle, under 500 draw calls, under 1.5 M triangles.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=26&ot=1&autostart=1" \
//     --w 1440 --h 900 --dpr 2 --wait 2000 --timeout 400 --script tools/scripts/ot-perf.mjs --out tools/out/<you>/perf.png
//
// Settings (environment): OTP_THROTTLE (default 2), OTP_SECONDS to sample (default 10), OTP_MEN to wait for (default 24),
// OTP_HELIS transports with men aboard or on the ropes to wait for (default 2; gives up waiting after 150 s and says so).
// OTP_FORCE=1 (default): once OTP_MEN are fighting, the transports fly in over two hover marks carrying exactly the men that
// bring the field to OTP_PEAK (default 34, round 26's "at once"), so the sample is taken at the table's peak with both transports
// on the ropes (the round itself puts two up together only now and then). The round's own squads still arrive as usual.
// The player cannot be hurt and looks at the yard from the middle. Returns the figures; the screenshot is the last frame.
export default async function (page, { sleep }) {
  const throttle = Number(process.env.OTP_THROTTLE ?? 2);
  const seconds = Number(process.env.OTP_SECONDS ?? 10);
  const men = Number(process.env.OTP_MEN ?? 24);
  const helis = Number(process.env.OTP_HELIS ?? 2);
  const peak = Number(process.env.OTP_PEAK ?? 34);
  await page.waitForFunction(w => window.__op2?.game?.state === 'playing' && window.__op2.ctx.waves?.wave >= w, Number(process.env.OTP_WAVE ?? 1), { timeout: 150000 });
  await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
  const read = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const live = ctx.enemies.vehicles?.live ?? [];
    let ropes = 0;
    for (const v of live) if (v.alive && !v.retired && v.hasActivePayload) ropes++;
    let present = 0;
    for (const v of live) if (v.alive && !v.retired && v.onboardCount !== undefined) present++;
    const o = ctx.enemies.outpost;
    return { wave: ctx.waves.wave, alive: ctx.enemies.alive.length, fighting: o ? o.hostile : ctx.enemies.alive.length, transports: ropes, present };
  });
  const t0 = Date.now();
  let at = await read();
  let gaveUp = false;
  const force = process.env.OTP_FORCE !== '0';
  while (!(at.fighting >= men && (force || at.transports >= helis))) {
    if (Date.now() - t0 > 150000) { gaveUp = true; break; }
    await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
    await sleep(250);
    at = await read();
  }
  let forced = false;
  if (force && at.transports < helis) {
    forced = true;
    const crew = Math.max(1, Math.ceil((peak - at.fighting) / helis));
    await page.evaluate(([n, k]) => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      // Two of the Kill House's hover marks (overtime/marks.ts), north and south yard, coming in from the east and west.
      const marks = [[-6.5, 0, -30.75], [6.5, 0, 30.75]];
      for (let i = 0; i < n; i++) {
        const [x, y, z] = marks[i % marks.length];
        const ids = Array.from({ length: k }, (_, j) => (j % 3 === 2 ? 'gunner' : 'trooper'));
        ctx.enemies.vehicles.spawnTransport(new V(x + (i ? -125 : 125), 30, z), new V(x, y, z), y + 14, ids, null);
      }
    }, [helis, crew]);
    const t1 = Date.now();
    do { await sleep(250); at = await read(); } while (at.transports < helis && Date.now() - t1 < 20000);
    // Into the hover with the ropes out: the first men are on the ropes.
    const t2 = Date.now();
    do { await sleep(200); at = await read(); } while (at.fighting < peak - 2 && Date.now() - t2 < 15000);
    at = await read();
  }
  const cdp = await page.context().newCDPSession(page);
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.evaluate(() => {
    const { ctx, game } = window.__op2;
    const renderer = ctx.render.renderer;
    const perf = window.__otp = { frames: [], on: true };
    let last = performance.now();
    const tick = now => {
      if (!perf.on) return;
      requestAnimationFrame(tick);
      let ropes = 0;
      // Transports in the sky (roping, or leaving after): what is drawn and flown.
      for (const v of ctx.enemies.vehicles?.live ?? []) if (v.alive && !v.retired && v.onboardCount !== undefined) ropes++;
      const fighting = ctx.enemies.outpost ? ctx.enemies.outpost.hostile : ctx.enemies.alive.length;
      perf.frames.push([now - last, game.cpuMs ?? 0, renderer.info.render.calls, renderer.info.render.triangles, fighting, ropes]);
      last = now;
    };
    requestAnimationFrame(tick);
  });
  await sleep(seconds * 1000);
  const frames = await page.evaluate(() => { window.__otp.on = false; return window.__otp.frames.slice(2); });
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const q = (list, f) => list.length ? list[Math.min(list.length - 1, Math.floor(list.length * f))] : 0;
  const r2 = v => Math.round(v * 100) / 100;
  const sorted = i => frames.map(f => f[i]).sort((a, b) => a - b);
  const interval = sorted(0), work = sorted(1);
  return {
    throttle, seconds, waitedFor: { men, transports: helis, gaveUp, forced, at },
    frames: frames.length,
    intervalMs: { median: r2(q(interval, 0.5)), p95: r2(q(interval, 0.95)), worst: r2(interval.at(-1) ?? 0) },
    workMs: { median: r2(q(work, 0.5)), p95: r2(q(work, 0.95)), worst: r2(work.at(-1) ?? 0) },
    drawCalls: { median: q(sorted(2), 0.5), worst: Math.max(...frames.map(f => f[2])) },
    triangles: { median: q(sorted(3), 0.5), worst: Math.max(...frames.map(f => f[3])) },
    fighting: { min: Math.min(...frames.map(f => f[4])), max: Math.max(...frames.map(f => f[4])), framesAtPeak: frames.filter(f => f[4] >= peak).length },
    transports: { max: Math.max(...frames.map(f => f[5])), framesWithBoth: frames.filter(f => f[5] >= helis).length },
    framesAtPeakWithBoth: frames.filter(f => f[4] >= peak && f[5] >= helis).length,
  };
}
