// The Elite tactics inside a real Overtime round (garrison, platoon and all), in the browser: errors, the phases the teams
// went through, shotguns behind living shields beyond 10 m, and the tactics counters.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&dev=1&cmdwave=15&ot=1&autostart=1" --timeout 500 \
//     --script tools/scripts/elite-tactics-live.mjs --out <png>
// LIVE_SECONDS (90): how long to watch after the first team is in. The player is untouchable and walks the map.
export default async function (page, { sleep, shot }) {
  const seconds = Number(process.env.LIVE_SECONDS ?? 90);
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost, null, { timeout: 200000 });
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    const mod = await import('/src/enemies/outpost/elite/tactics.ts');
    window.__live = { debug: mod.tacticsOf(ctx.enemies.outpost.elite), phases: {}, samples: 0, good: 0, teams: [], said: {}, maxElites: 0, stuck: 0, seen: new Map(), adapt: [] };
    ctx.events.on('elite:team', t => window.__live.teams.push(t.team));
    ctx.events.on('elite:adapt', a => window.__live.adapt.push(`${a.what}:${a.on}`));
    ctx.events.on('comms:line', l => { if (l.enemy?.id?.startsWith('elite_')) window.__live.said[l.concept ?? 'line'] = (window.__live.said[l.concept ?? 'line'] ?? 0) + 1; });
  });
  const sample = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const L = window.__live;
    ctx.player.modifiers.invulnerable = true;
    L.maxElites = Math.max(L.maxElites, o.elite.soldiers.length);
    const p = ctx.player.position;
    for (const team of o.elite.teams) {
      const b = L.debug.tac.brains.get(team.serial);
      if (!b?.anchor) continue;
      L.phases[b.phase] = (L.phases[b.phase] ?? 0) + 1;
      const bearer = team.members.find(s => s.elite.id === 'elite_riot' && s.fighting && s.e.shield);
      if (bearer && b.phase !== 'fan' && b.phase !== 'vip' && b.phase !== 'scatter') {
        const bp = bearer.e.position;
        const d = Math.hypot(p.x - bp.x, p.z - bp.z);
        if (d > 10) {
          for (const g of team.members.filter(s => s.elite.id === 'elite_gunner' && s.fighting)) {
            L.samples++;
            if (Math.hypot(g.e.position.x - bp.x, g.e.position.z - bp.z) <= 2.6) L.good++;
          }
        }
      }
    }
    return { elites: o.elite.soldiers.length, teams: o.elite.teams.length };
  });
  // Walk the player about so there is something to pursue.
  let at = await sample();
  const t0 = Date.now();
  while (at.teams === 0 && Date.now() - t0 < 150000) { await sleep(500); at = await sample(); }
  const start = Date.now();
  let shots = 0;
  while (Date.now() - start < seconds * 1000) {
    await sleep(250);
    await sample();
    const phase = Math.floor((Date.now() - start) / 6000) % 4;
    await page.evaluate(k => {
      const { ctx } = window.__op2;
      const nav = ctx.world.nav;
      const o = ctx.enemies.outpost;
      const p = ctx.player.position;
      const V = p.constructor;
      window.__walk ??= { route: null, until: 0 };
      const now = ctx.time.elapsed;
      if (!window.__walk.target || now > window.__walk.until) {
        const i = Math.floor(Math.random() * nav.nodeCount);
        const n = new V(nav.px[i], nav.py[i], nav.pz[i]);
        if (Math.abs(n.y) < 0.3 && n.distanceTo(p) < 25) { window.__walk.target = n; window.__walk.until = now + 7; }
      }
      const t = window.__walk.target;
      if (!t || k === 3) return;
      const d = t.clone().sub(p).setY(0);
      const l = d.length();
      if (l < 1) return;
      d.multiplyScalar(1 / l);
      const q = p.clone().addScaledVector(d, 1.1);
      const g = nav.groundHeight(q.x, p.y + 1, q.z);
      if (!Number.isNaN(g) && Math.abs(g - p.y) < 0.8) ctx.player.teleport(new V(q.x, g, q.z), Math.atan2(-d.x, -d.z));
      void o;
    }, phase);
    if (shots === 0 && Date.now() - start > 12000) { shots++; await shot('mid'); }
  }
  return page.evaluate(() => {
    const L = window.__live;
    const { ctx } = window.__op2;
    return {
      teams: L.teams, maxElites: L.maxElites, phases: L.phases, shelter: L.samples ? `${Math.round(100 * L.good / L.samples)}% of ${L.samples}` : 'none',
      stats: L.debug.tac.stats, adapt: L.adapt, said: L.said, wave: ctx.waves.wave,
    };
  });
}
