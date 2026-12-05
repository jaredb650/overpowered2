// A trigger for tools/clip.mjs (main checkout) on the killhouse: soldier pain grunts in each man's own voice (docs/notes/audio.md,
// "Soldier pain grunts"). Setup puts the player (invulnerable) 5 m from a soldier, facing him. Recorded: that soldier starts a
// radio line and is shot 0.6 s into it (the line is cut, his cut-off cry plays), then light rounds into a second man (grunt or
// oof), a 40% hit into a third (yelp) and a blast into a fourth (oof). The log of every grunt played is returned.
//
//   node /home/jared/jared/overpowered2/tools/clip.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" \
//     --script tools/scripts/pain-clip.mjs --seconds 5 --w 1440 --h 900 --dpr 2 --out tools/out/review/pain-grunts/clip.mp4
export default async function setup(page, h) {
  const started = Date.now();
  while (Date.now() - started < 100000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && (window.__op2.ctx.enemies.outpost?.soldiers.length ?? 0) >= 4)) break;
    await h.sleep(1000);
  }
  await h.sleep(2500);
  return page.evaluate(async () => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    P.maxHealth = P.health = 1e6;
    ctx.audio.setVolumes?.(0.8, 1, 0);
    const { soldierOf } = await import('/src/enemies/outpost/soldier.ts');
    const men = ctx.enemies.outpost.soldiers.filter(s => s.e.alive && !s.silent).map(s => s.e);
    const a = men[0];
    const V = P.eye.constructor;
    const dx = 0, dz = 5;
    P.teleport(new V(a.center.x + dx, a.position.y + 0.1, a.center.z + dz), Math.atan2(dx, dz));
    P.velocity.set(0, 0, 0);
    P.pitch = 0;
    const log = [];
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (id, o) => {
      if (id.startsWith('pain_') || id === 'vox_hit_human' || id === 'vox_pain') log.push({ t: +ctx.time.realElapsed.toFixed(3), id, dist: o?.position ? +P.position.distanceTo(o.position).toFixed(1) : null });
      return play(id, o);
    };
    ctx.events.on('comms:cut', c => log.push({ t: +ctx.time.realElapsed.toFixed(3), cut: c.enemy?.uid ?? -1, at: c.at }));
    ctx.events.on('comms:line', l => log.push({ t: +ctx.time.realElapsed.toFixed(3), line: l.enemy?.uid ?? -1, text: l.text }));
    window.__pc = { ctx, soldierOf, log, men: men.slice(0, 6).map(e => e.uid) };
    return { men: window.__pc.men, voices: men.slice(0, 4).map(e => soldierOf(e)?.voice ?? -1) };
  });
}

export async function during(page) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const hit = (i, over = {}) => page.evaluate(([i, over]) => {
    const { ctx, men } = window.__pc;
    const e = ctx.enemies.alive.find(x => x.uid === men[i]);
    if (!e) return null;
    const amount = over.share ? e.maxHealth * over.share : (over.amount ?? 6);
    const r = ctx.enemies.applyDamage(e, { amount, source: 'smg', type: over.type ?? 'bullet', region: over.region ?? 'legL', point: e.center.clone(), dir: e.center.clone().set(0, 0, 1) });
    window.__pc.log.push({ t: +ctx.time.realElapsed.toFixed(3), hit: e.uid, dealt: r ? +r.dealt.toFixed(1) : null, blocked: r?.blocked ?? null, dist: +ctx.player.position.distanceTo(e.center).toFixed(1) });
    return r?.dealt ?? null;
  }, [i, over]);
  // The nearest man who will talk says a line (forced past the comms' gaps); he is target 0.
  await page.evaluate(() => {
    const { ctx, soldierOf, men, log } = window.__pc;
    for (const kind of ['contact', 'reloading', 'moving', 'flanking', 'covering']) for (let i = 0; i < men.length; i++) {
      const s = soldierOf(ctx.enemies.alive.find(x => x.uid === men[i]));
      if (!s) continue;
      const n = log.length;
      ctx.enemies.outpost.comms.say(kind, s, null, { force: true });
      if (log.slice(n).some(l => l.line === men[i])) { men.unshift(...men.splice(i, 1)); return; }
    }
  });
  await sleep(600);
  await hit(0, { region: 'shinL' });
  await sleep(1100);
  for (let k = 0; k < 4; k++) { await hit(1, { amount: 3 }); await sleep(90); }
  await sleep(900);
  await hit(2, { share: 0.4 });
  await sleep(1000);
  await hit(3, { type: 'explosive', amount: 8, region: 'shinR' });
  await sleep(600);
  return page.evaluate(() => window.__pc.log);
}
