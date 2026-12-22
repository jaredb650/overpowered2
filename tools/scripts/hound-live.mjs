// The Graft-Hound's executions in the real first Sump level: the mission's own pack attacks at the spoil heaps, and F is
// pressed on the real keyboard when the prompt comes up. Each kind once; logs the prompt, health, the kill, the gun coming back.
//   node tools/shot.mjs --port <yours> --wait 0 --timeout 280 --script tools/scripts/hound-live.mjs --out tools/out/<you>/live.png \
//     --url "/?contract=sump&map=sump_rim&mission=sump_rim&beat=spoil&custom=1&autostart=1&dev=1&unlock=1"
const wait = ms => new Promise(r => setTimeout(r, ms));

export default async function (page, { outDir }) {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.stack ?? e).slice(0, 400)));
  await page.waitForFunction(() => {
    const o = window.__op2;
    if (o?.game?.state === 'paused') o.game.setState('playing');
    return o?.game?.state === 'playing' && !!o.ctx.enemies?.houndExecutions && !o.ctx.campaign?.inCutscene;
  }, undefined, { timeout: 150000, polling: 500 });
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, ex = ctx.enemies.houndExecutions;
    const V = p.position.constructor;
    // The most open ground between the spoil heaps, and the way it is most open: a fight in a wreck's cab proves nothing.
    const hit = { point: new V(), normal: new V(), distance: 0, surface: 'concrete', collider: null }, dir = new V(), from = new V();
    const far = (x, y, z, a, reach) => ctx.physics.raycastInto(from.set(x, y, z), dir.set(Math.sin(a), 0, Math.cos(a)), reach, 1, hit) ? hit.distance : reach;
    let home = null, ahead = 0, best = -1;
    for (let x = -50; x <= 18; x += 4) for (let z = 20; z <= 54; z += 4) {
      const y = ctx.world.nav.groundHeight(x, 3, z);
      if (!Number.isFinite(y) || Math.abs(y) > 1.2) continue;
      let near = 12, long = 0, way = 0;
      for (let i = 0; i < 16; i++) {
        const d = Math.min(far(x, y + 0.5, z, i * Math.PI / 8, 12), far(x, y + 1.4, z, i * Math.PI / 8, 12));
        near = Math.min(near, d);
        if (d > long) { long = d; way = i * Math.PI / 8; }
      }
      if (near + long * 0.1 > best) { best = near + long * 0.1; home = new V(x, y, z); ahead = way; }
    }
    p.teleport(home, ahead + Math.PI);
    const live = window.__live = { want: null, down: false, prompt: null, events: [], low: Infinity, fps: 0, begin: 0, home: home.toArray(), open: +best.toFixed(1) };
    live.bring = () => {
      const e = ctx.enemies.spawn('hound', home.clone().add(new V(Math.sin(ahead) * 7, 0, Math.cos(ahead) * 7)));
      if (e) { e.entrance = 'none'; e.yaw = ahead + Math.PI; }
    };
    // What the press costs: the torn body is built in it.
    const hold = ctx.weapons.meleeHold, begin = hold.begin.bind(hold);
    hold.begin = () => { const t = performance.now(), r = begin(); if (ex.scene) live.begin = +(performance.now() - t).toFixed(1); return r; };
    for (const name of ['execution:start', 'execution:kill', 'execution:end']) ctx.events.on(name, x => {
      live.events.push({ name, kind: x.kind, health: +p.health.toFixed(1), aborted: x.aborted, t: +ctx.time.playerElapsed.toFixed(3) });
      if (name === 'execution:start') live.low = Infinity;
    });
    ctx.events.on('enemy:killed', x => { if (x.enemy?.id === 'hound') live.events.push({ name: 'killed', source: (x.damage ?? x.kill?.damage)?.source }); });
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      live.fps += (1000 / Math.max(1, now - last) - live.fps) * 0.05;
      last = now;
      if (ex.scene) live.low = Math.min(live.low, p.health);
      else if (p.alive) {
        p.health = Math.min(p.health, p.maxHealth) < 40 ? 40 : Math.min(p.health, 40);
        const dogs = ctx.enemies.alive.filter(e => e.id === 'hound' && e.alive).sort((a, b) => a.position.distanceTo(p.position) - b.position.distanceTo(p.position));
        // The squad would shoot it first.
        for (const e of dogs) e.health = 5000;
        // On the floor one dog at a time: the rest are called off, or their leaps would be countered first.
        if (live.down && !dogs.includes(live.mine)) live.mine = dogs.find(d => !d.nonHostile) ?? null;
        if (live.down) for (const d of dogs) d.nonHostile = d !== live.mine;
        const e = live.down ? live.mine : dogs.find(d => d.attack) ?? dogs[0];
        if (e && live.want) {
          const at = e.char.bones[live.down ? 3 : 2].getWorldPosition(new V());
          p.yaw = Math.atan2(-(at.x - p.eye.x), -(at.z - p.eye.z));
          p.pitch = Math.atan2(at.y - p.eye.y, Math.hypot(at.x - p.eye.x, at.z - p.eye.z));
          // Knocked flat by the game's own knockdown once it is close, then walked up to where it landed.
          if (live.down && !e.downed && e.rising <= 0 && e.position.distanceTo(p.position) < 3.5) ctx.enemies.knockdown(e, new V(0.5, 0, 0.5), 2);
          if (live.down && ctx.gore.downed(e.char)?.landed && Math.hypot(at.x - p.position.x, at.z - p.position.z) > 1.5) {
            p.teleport(new V(at.x + 0.3, p.position.y, at.z + 1.2), Math.atan2(0.3, 1.2));
          }
        }
      }
      const el = [...document.querySelectorAll('#ui *')].find(n => !n.children.length && /^\[F\] (Counter|Execute)$/.test(n.textContent.trim()) && n.checkVisibility?.({ checkOpacity: true }));
      live.prompt = el ? el.textContent.trim() : null;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const results = [];
  for (const kind of (process.env.HOUND_KINDS ?? 'houndJawRip,houndSlam,houndStomp,houndWrench').split(',')) {
    await page.evaluate(k => {
      const { ctx } = window.__op2;
      Object.assign(window.__live, { want: k, down: k === 'houndStomp' || k === 'houndWrench', events: [] });
      ctx.enemies.houndExecutions.force = k;
    }, kind);
    const r = { kind, presses: 0, prompt: null };
    for (const until = Date.now() + 30000; Date.now() < until;) {
      const got = await page.waitForFunction(() => { const l = window.__live; return (!l.down || l.prompt?.endsWith('Execute')) && l.prompt; }, undefined, { timeout: 5000, polling: 'raf' }).then(h => h.jsonValue(), () => null);
      if (!got) {
        await page.evaluate(() => { const { ctx } = window.__op2; if (!ctx.enemies.alive.some(e => e.id === 'hound' && !e.nonHostile && e.position.distanceTo(ctx.player.position) < 12)) window.__live.bring(); });
        continue;
      }
      r.prompt = got;
      if (!r.presses) await page.screenshot({ path: `${outDir}/live-${kind}-prompt.jpg`, type: 'jpeg', quality: 85 });
      r.presses++;
      await page.keyboard.press('KeyF', { delay: 60 });
      await wait(120);
      if (await page.evaluate(() => window.__live.events.some(e => e.name === 'execution:start'))) break;
    }
    await page.waitForFunction(at => window.__op2.ctx.enemies.houndExecutions.scene?.t > at || window.__live.events.some(e => e.name === 'execution:end'), { houndSlam: 1.05, houndStomp: 0.6, houndWrench: 1.2 }[kind] ?? 1.35, { timeout: 20000 }).catch(() => {});
    await page.screenshot({ path: `${outDir}/live-${kind}-mid.jpg`, type: 'jpeg', quality: 85 });
    await page.waitForFunction(() => window.__live.events.some(e => e.name === 'execution:end'), undefined, { timeout: 20000 }).catch(() => {});
    await wait(900);
    Object.assign(r, await page.evaluate(() => {
      const { ctx } = window.__op2, l = window.__live;
      l.want = null;
      return { events: l.events, low: l.low, beginMs: l.begin, fps: Math.round(l.fps), slot: ctx.gore.downed && l.mine ? [l.mine.downed, l.mine.alive, l.mine.position.distanceTo(ctx.player.position)] : null, parked: ctx.player.parked, alive: ctx.player.alive, holstered: ctx.weapons.holstered ?? null, hands: ctx.viewmodel.execHands.active ?? null, wrecks: ctx.enemies.alive.filter(e => e.id === 'hound').length };
    }));
    await page.screenshot({ path: `${outDir}/live-${kind}-after.jpg`, type: 'jpeg', quality: 85 });
    results.push(r);
  }
  return { results, errors, ...(await page.evaluate(() => ({ home: window.__live.home, open: window.__live.open }))) };
}
