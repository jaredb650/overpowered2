// The Commander's rounds played through in the real game by a standing bot, for errors, frame time and what turned up.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&autostart=1&dev=1&cmd=mortars,jammers,sappers&cmdwave=7" \
//     --script tools/scripts/commander-play.mjs --out tools/out/<you>/play.png --wait 500 --timeout 420
//
// PLAY_SECONDS=90 PLAY_KILL=1.4 (seconds between kills of whoever is in sight, 0 for none) PLAY_AT=x,y,z PLAY_WALK=1 (a loop round the map)
export default async function play(page, h) {
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing'))) await h.sleep(500);
  await page.evaluate(([gap, at, walk]) => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, c = o.commander;
    const log = window.__log = { barks: [], defused: 0, chips: [], pages: [], slow: 0, frames: 0 };
    const on = (e, f) => ctx.events.on(e, f);
    on('commander:bark', b => log.barks.push(b.id)); on('commander:defused', () => log.defused++); on('commander:speaking', s => log.pages.push(s.ids.join(' ')));
    on('commander:status', s => log.chips.push(`${s.flag}:${s.on}`));
    if (at) ctx.player.teleport(ctx.player.position.clone().set(...at), 0);
    const route = [[0, 3], [12, 6], [18, -12], [0, -19], [-18, -10], [-14, 10]];
    let i = 0;
    let killAt = 0;
    const tick = () => {
      ctx.player.maxHealth = ctx.player.health = 1e6;
      const now = ctx.time.elapsed;
      log.frames++; if (ctx.time.realDt > 0.05) log.slow++;
      if (walk) {
        const p = ctx.player.position, [x, z] = route[i], d = Math.hypot(x - p.x, z - p.z);
        if (d < 1) i = (i + 1) % route.length;
        else ctx.player.teleport(p.clone().set(p.x + (x - p.x) / d * 5 * ctx.time.dt, p.y, p.z + (z - p.z) / d * 5 * ctx.time.dt), Math.atan2(-(x - p.x), -(z - p.z)));
      }
      if (gap > 0 && now > killAt) {
        killAt = now + gap;
        const e = ctx.enemies.alive.filter(e => e.hasLos && o.soldierOf(e)?.fighting).sort((a, b) => a.dist - b.dist)[0];
        if (e) ctx.enemies.applyDamage(e, { amount: 9999, type: 'bullet', point: e.center.clone(), dir: e.center.clone().sub(ctx.player.eye).normalize(), force: 60, source: 'smg', region: 'chest' });
        const x = c.person.exo;
        if (x?.alive) x.hitFrom({ zone: 'torso', amount: 110, point: x.position.clone(), heavy: true, explosive: false });
      }
      requestAnimationFrame(tick);
    };
    tick();
  }, [Number(process.env.PLAY_KILL ?? 1.4), process.env.PLAY_AT?.split(',').map(Number) ?? null, process.env.PLAY_WALK === '1']);
  const out = [];
  const seconds = Number(process.env.PLAY_SECONDS ?? 90);
  for (let s = 0; s < seconds; s += 10) {
    await h.sleep(10000);
    out.push(await page.evaluate(() => { const { ctx } = window.__op2, o = ctx.enemies.outpost, d = o.commander.describe(); return JSON.stringify({ t: +ctx.time.elapsed.toFixed(0), wave: d.wave, teams: d.teams, traps: d.traps, units: d.units, mortar: d.mortar, missions: d.missions, jam: d.jammed, hostile: o.hostile, last: o.desperate.stats, exo: o.commander.person.exo?.stage, dead: o.commander.person.dead }); }));
    if (process.env.PLAY_SHOTS) await h.shot(`t${s}`);
  }
  return { out, log: await page.evaluate(() => window.__log) };
}
