// The fast rifle round and bullet impacts in the real game (Test Range sandbox, live): the Gimlet with its long barrel fired
// down the range, first person, and a full-auto magazine into a wall with the frame time measured while it runs.
// Waits are in game time; each screenshot freezes the world clock for its frame.
//
//   node tools/shot.mjs --port <yours> --url "/?sandbox=range&live=1&load=trooper" --script tools/scripts/fx-impacts-live.mjs \
//     --dpr 2 --w 1440 --h 900 --wait 2000 --timeout 300 --out tools/out/fx-impacts/live/live.png
// Env: FX_LIVE_MODS (default gimletLong; '' for none), FX_LIVE_WEAPON (default gimlet).
export default async function fxImpactsLive(page, h) {
  await page.waitForFunction(() => window.__range, null, { timeout: 120000 });
  const ev = (js, arg) => page.evaluate(js, arg);
  const weapon = process.env.FX_LIVE_WEAPON ?? 'gimlet';
  const mods = (process.env.FX_LIVE_MODS ?? 'gimletLong').split(',').filter(Boolean);
  await ev(([weapon, mods]) => {
    const { ctx } = window.__range;
    const w = ctx.weapons;
    ctx.player.modifiers.invulnerable = true;
    w.give(weapon);
    w.switchTo(weapon);
    for (const id of [...w.fitted]) w.fitMod(id, false);
    for (const id of mods) { w.grantMod(id); w.fitMod(id, true); }
    w.refillMagazines();
  }, [weapon, mods]);
  const now = () => ev(() => window.__range.ctx.time.elapsed);
  const until = async t => { while (await now() < t) await h.sleep(20); };
  const after = async s => until(await now() + s);
  const snap = async name => {
    await ev(() => { window.__range.ctx.time.paused = true; });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await h.shot(name);
    await ev(() => { window.__range.ctx.time.paused = false; });
  };
  const fire = ms => ev(ms => {
    const { ctx } = window.__range;
    ctx.input.simulate('fire', true);
    setTimeout(() => ctx.input.simulate('fire', false), ms);
    return ctx.time.elapsed;
  }, ms);
  await after(1.5);

  // The longest clear line from the eye, a little below level, so the round flies far and lands on something.
  const far = await ev(() => {
    const { ctx } = window.__range;
    const p = ctx.player;
    const V = p.eye.constructor;
    let best = { d: 0, yaw: p.yaw };
    for (let i = 0; i < 72; i++) {
      const yaw = (i / 72) * Math.PI * 2;
      const dir = new V(-Math.sin(yaw), -0.03, -Math.cos(yaw)).normalize();
      const hit = ctx.physics.raycast(p.eye.clone(), dir, 200);
      const d = hit ? hit.distance : 0;
      if (d > best.d && d < 150) best = { d, yaw };
    }
    p.yaw = best.yaw;
    p.pitch = -0.03;
    return best;
  });
  await after(0.4);
  let t = await fire(30);
  for (const [dt, name] of [[0.017, 'fp-f1'], [0.034, 'fp-f2'], [0.05, 'fp-f3'], [0.12, 'fp-120ms'], [0.35, 'fp-350ms'], [0.8, 'fp-800ms']]) {
    await until(t + dt);
    await snap(name);
  }
  await after(1);

  // A wall about 6 m away, a little to one side, so the dust is seen from an angle.
  const near = await ev(() => {
    const { ctx } = window.__range;
    const p = ctx.player;
    const V = p.eye.constructor;
    for (let i = 0; i < 144; i++) {
      const yaw = (i / 144) * Math.PI * 2;
      const dir = new V(-Math.sin(yaw), -0.08, -Math.cos(yaw)).normalize();
      const hit = ctx.physics.raycast(p.eye.clone(), dir, 30);
      if (hit && hit.distance > 5 && hit.distance < 9 && Math.abs(hit.normal.y) < 0.3 && Math.abs(hit.normal.dot(dir)) < 0.85) {
        p.yaw = yaw;
        p.pitch = -0.08;
        return { d: hit.distance, surface: hit.surface };
      }
    }
    return null;
  });
  await after(0.4);
  t = await fire(30);
  for (const [dt, name] of [[0.017, 'wall-f1'], [0.05, 'wall-f3'], [0.2, 'wall-200ms'], [0.6, 'wall-600ms'], [1.4, 'wall-1400ms']]) {
    await until(t + dt);
    await snap(name);
  }
  await after(2);

  // Perf: a full-auto magazine into the same wall, frame intervals measured in the page over 3 s.
  const perf = await ev(() => new Promise(resolve => {
    const { ctx } = window.__range;
    const w = ctx.weapons;
    w.refillMagazines();
    const frames = [];
    let last = performance.now();
    const start = last;
    ctx.input.simulate('fire', true);
    const loop = now => {
      frames.push(now - last);
      last = now;
      if (now - start < 3000) { requestAnimationFrame(loop); return; }
      ctx.input.simulate('fire', false);
      frames.sort((a, b) => a - b);
      const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
      resolve({ frames: frames.length, avg: +avg.toFixed(2), p95: +frames[Math.floor(frames.length * 0.95)].toFixed(2), worst: +frames[frames.length - 1].toFixed(2), fx: ctx.fx.stats?.() });
    };
    requestAnimationFrame(loop);
  }));
  await snap('auto-end');
  return { far, near, perf };
}
