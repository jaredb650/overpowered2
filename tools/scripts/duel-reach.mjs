// Does a swordsman always come? (docs/notes/duelists.md). The player stands somewhere at random (on the floor, on a crate, on a wall) and
// does nothing; he must get to him, or strike at him, inside SECS. Prints every place he could not deal with.
//   WHO=retainer TRIES=14 SECS=9 node tools/shot.mjs --port <PORT> --url "/?map=range" --script tools/scripts/duel-reach.mjs --out tools/out/<job>/reach.png --timeout 290
const env = (k, d) => process.env[k] ?? d;
const O = { who: env('WHO', 'retainer'), tries: Number(env('TRIES', '14')), secs: Number(env('SECS', '9')), seed: Number(env('SEED', '1')), half: Number(env('HALF', '26')), you: env('YOU', ''), him: env('HIM', '') };
export default async function reach(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__op2?.ctx?.player?.alive && window.__op2?.game?.state === 'playing')) break;
    await h.sleep(250);
  }
  const r = await page.evaluate(async O => {
    const { ctx } = window.__op2, P = ctx.player, V = P.position.constructor;
    await ctx.characters.load(['ot_retainer', 'ot_incumbent']);
    const { DuelistManager } = await import('/src/enemies/outpost/overtime/bosses/duel/duelists.ts');
    const mgr = new DuelistManager(ctx, null, ctx.enemies);
    if (window.__lab) window.__lab.settings.god = false;
    if (ctx.waves) ctx.waves.update = () => {};
    ctx.enemies.reset();
    let s = O.seed * 7919;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const frame = () => new Promise(f => requestAnimationFrame(f));
    const nav = ctx.world.nav, spot = new V();
    const out = { ok: 0, high: 0, times: [], bad: [] };
    for (let k = 0; k < O.tries; k++) {
      let at = null, high = false;
      for (let n = 0; n < 60 && !at; n++) {
        const x = (rnd() * 2 - 1) * O.half, z = (rnd() * 2 - 1) * O.half;
        const top = ctx.physics.raycast(new V(x, 9, z), new V(0, -1, 0), 12);
        if (!top || top.normal.y < 0.8 || top.point.y > 4.2) continue;
        const wantHigh = k % 2 === 1;
        if ((top.point.y > 0.7) !== wantHigh) continue;
        if (!nav.nearest(top.point, 6, spot)) continue;
        at = new V(x, top.point.y + 0.05, z); high = wantHigh;
      }
      const fixed = t => { const [x, y, z] = t.split(',').map(Number); return new V(x, y, z); };
      if (O.you) at = fixed(O.you);
      if (!at) continue;
      const from = new V();
      for (let n = 0; n < 40; n++) { from.set((rnd() * 2 - 1) * O.half, 0.5, (rnd() * 2 - 1) * O.half); if (nav.nearest(from, 4, from) && from.distanceTo(at) > 9) break; }
      if (O.him) from.copy(fixed(O.him));
      P.teleport(at, 0);
      P.maxHealth = P.health = 1e6;
      P.modifiers.invulnerable = false;
      for (let i = 0; i < 20; i++) await frame();
      const d = mgr.spawnAt(O.who, from);
      if (!d) { out.bad.push('no spawn'); continue; }
      d.fencer.state = 'stalk'; d.fencer.act = null; d.fencer.rest = 0.2;
      const before = { ...mgr.stats }, t0 = ctx.time.elapsed;
      let met = 0, next = 0;
      const trace = [];
      while (ctx.time.elapsed - t0 < O.secs) {
        await frame();
        mgr.update(ctx.time.dt);
        P.health = 1e6;
        if (ctx.time.elapsed - t0 >= next) { next += 0.25; const q = d.e, f = new V(), ok = nav.flowDirection(q.position, f); trace.push([q.position.x, q.position.y, q.position.z, f.x, f.z].map(v => +v.toFixed(1)).join(',') + (q.airborne ? 'A' : '') + ' ' + (d.fencer.act ?? d.fencer.state) + ' p' + nav.pathDistance(q.position).toFixed(0) + (ok ? '' : ' noflow') + ' v' + Math.hypot(q.velocity.x, q.velocity.z).toFixed(1)); }
        const st = mgr.stats;
        if (st.hit + st.block + st.broken + st.parry > before.hit + before.block + before.broken + before.parry) { met = ctx.time.elapsed - t0; break; }
      }
      const e = d.e, dir = new V(), flow = nav.flowDirection(e.position, dir);
      const say = p => [p.x, p.y, p.z].map(v => +v.toFixed(1)).join(',');
      if (met) { out.ok++; out.times.push(+met.toFixed(1)); if (high) out.high++; }
      else out.bad.push(`you ${say(P.position)} him ${say(e.position)} from ${say(from)} dist ${e.position.distanceTo(P.position).toFixed(1)} los ${e.hasLos} mode ${e.mode} path ${nav.pathDistance(e.position).toFixed(1)} flow ${flow} ${say(dir)} walk ${JSON.stringify(d.fencer.walk)} open ${d.sense.open} state ${d.fencer.state} rest ${d.fencer.rest.toFixed(2)}`);
      if (O.you) out.bad.push(...trace);
      else if (!met) {
        const dir2 = d.waypoint.clone().sub(d.e.position).setY(0).normalize(), hits = [];
        for (const y of [0.4, 1, 1.6]) { const k = ctx.physics.raycast(new V(d.e.position.x, d.stood.y + y, d.e.position.z), dir2, 3); hits.push(k ? k.distance.toFixed(1) + k.surface : '-'); }
        const doors = ctx.world.objects?.doors?.doors?.filter(q => q.center.distanceTo(d.e.position) < 5).map(q => `${q.make} ${q.center.toArray().map(v => v.toFixed(1))} t${q.target} s${q.swing.toFixed(2)} n${q.leaves.map(l => l.count + '/' + l.angle.toFixed(1))}`);
        out.bad.push('  way ' + d.way.next + '/' + d.way.count + ' at ' + say(d.waypoint) + ' hits ' + hits + ' doors ' + JSON.stringify(doors) + ' :: ' + trace.slice(-7).join(' ; '));
      }
      mgr.clearAll();
      for (let i = 0; i < 5; i++) await frame();
    }
    return out;
  }, O);
  console.log(`[reach] ${JSON.stringify(r)}`);
  return r;
}
