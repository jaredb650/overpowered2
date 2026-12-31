// The Gaff's grapple hook in a real fight: the real game, a bot at the controls through the real input path. It stands where
// one enemy stood, hooks another it can see, holds the trigger until something comes of it, and goes on. Prints what came of
// each throw, and anybody left on the line or out of the fight afterwards.
//
//   GAFF_SECONDS=90 node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&autostart=1&dev=1" --wait 0 --timeout 400 \
//     --script tools/scripts/gaff-live.mjs --out tools/out/<you>/live.png
//   GAFF_TYPES=riot,brute,gunner   men of these kinds sent in beside the waves'
const wait = ms => new Promise(r => setTimeout(r, ms));

export default async function gaffLive(page) {
  const t0 = Date.now();
  while (Date.now() - t0 < 150000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies.alive.length >= 2)) break;
    await wait(1000);
  }
  await page.evaluate(types => {
    const { ctx } = window.__op2;
    const p = ctx.player, en = ctx.enemies, W = ctx.weapons, h = W.harpoon;
    p.maxHealth = p.health = 100;
    p.modifiers.invulnerable = true;
    W.give('gaff'); W.switchTo('gaff'); W.setGaffHook(true);
    const V = p.position.constructor;
    const log = { throws: 0, bites: {}, ends: {}, scenes: {}, killed: 0, bowled: 0, bad: [], longest: 0, worstFrame: 0, aborted: 0 };
    window.__gaff = log;
    ctx.events.on('execution:start', e => { log.scenes[e.kind] = (log.scenes[e.kind] ?? 0) + 1; });
    ctx.events.on('execution:end', e => { if (e.aborted) log.aborted++; });
    ctx.events.on('enemy:killed', () => { log.killed++; });
    const bite = en.hooks.bite.bind(en.hooks), step = en.hooks.step.bind(en.hooks);
    en.hooks.bite = (e, ...a) => { const r = bite(e, ...a); const k = `${e.id}:${r}`; log.bites[k] = (log.bites[k] ?? 0) + 1; held = r === 'haul' ? e : null; return r; };
    en.hooks.step = (...a) => { const r = step(...a); if (r !== 'on') log.ends[r] = (log.ends[r] ?? 0) + 1; return r; };
    let held = null, mode = 'aim', t = 0, target = null, last = performance.now(), sent = 0, parked = 0;
    const hit = { point: new V(), normal: new V(), distance: 0, surface: 'concrete', collider: null };
    const seen = e => {
      const d = e.center.clone().sub(p.eye), l = d.length();
      return l > 2.5 && l < 45 && !ctx.physics.raycastInto(p.eye, d.divideScalar(l), l - 0.4, 1, hit);
    };
    const spots = [];
    const tick = () => {
      if (window.__gaffStop) return;
      requestAnimationFrame(tick);
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
      log.worstFrame = Math.max(log.worstFrame, now - last);
      last = now; t += dt;
      const g = window.__op2.game;
      if (g.state !== 'playing') { if (g.state === 'paused') g.setState('playing'); return; }
      W.ammo('gaff').reserve = 20;
      if (p.parked) { parked += dt; log.longest = Math.max(log.longest, parked); ctx.input.simulate('fire', false); mode = 'aim'; t = 0; return; }
      parked = 0;
      const alive = en.alive.filter(e => e.alive && !e.scriptedNpc);
      if (types.length && en.alive.length < 7 && spots.length && en.outpost) {
        const o = en.outpost, at = spots[sent % spots.length].clone();
        const q = o.muster(1, at.clone());
        o.enlistInto(q, types[sent++ % types.length], at.clone());
      }
      // Left on a line that is not there.
      for (const e of en.alive) {
        if (!e.alive || e === held || !(e.carried && e.pinned && e.scriptedNpc)) { e.__stuck = 0; continue; }
        e.__stuck = (e.__stuck ?? 0) + dt;
        if (e.__stuck > 3.5) { log.bad.push(`stuck ${e.id}`); e.__stuck = -999; }
      }
      if (!Number.isFinite(p.position.x + p.yaw) || p.position.y < -40) log.bad.push('player lost');
      if (W.current !== 'gaff' && !W.holstered) W.switchTo('gaff');
      if (mode === 'aim') {
        if (t < 0.5 || h.ropeOut || W.reloading || W.ammo('gaff').mag === 0) return;
        target = alive.filter(seen).sort(() => Math.random() - 0.5)[0] ?? null;
        if (!target || Math.random() < 0.25) {
          // Somewhere else: where one of them stands, or stood, which is a floor.
          for (const e of alive) if (spots.length < 60 && !e.airborne && !e.downed) spots.push(e.position.clone());
          const s = spots[Math.floor(Math.random() * spots.length)];
          if (s && !target) { p.teleport(s, p.yaw); t = 0; return; }
          if (!target) return;
        }
        mode = 'throw'; t = 0;
      }
      if (mode === 'throw') {
        if (!target.alive) { mode = 'aim'; t = 0; return; }
        const d = target.center.clone().addScaledVector(target.velocity, target.center.distanceTo(p.eye) / 95).sub(p.eye);
        p.yaw = Math.atan2(-d.x, -d.z); p.pitch = Math.atan2(d.y + 0.05, Math.hypot(d.x, d.z));
        if (t > 0.06) { ctx.input.simulate('fire', true); log.throws++; mode = 'reel'; t = 0; if (Math.random() < 0.2) ctx.input.simulate('jump', true); }
        return;
      }
      ctx.input.simulate('jump', false);
      if ((t > 0.3 && !h.ropeOut) || t > 4) {
        ctx.input.simulate('fire', false);
        if (h.ropeOut) { ctx.input.simulate('reload', true); setTimeout(() => ctx.input.simulate('reload', false), 60); log.ends.gaveUp = (log.ends.gaveUp ?? 0) + 1; }
        held = null; mode = 'aim'; t = 0;
      }
    };
    requestAnimationFrame(tick);
  }, (process.env.GAFF_TYPES ?? '').split(',').filter(Boolean));
  await wait(Number(process.env.GAFF_SECONDS ?? 80) * 1000);
  return page.evaluate(() => { window.__gaffStop = true; return window.__gaff; });
}
