// Overtime's lone arrivals on the Office: the two swordsmen, the Provost Marshal and Item 9 walk in from the far side of the map and
// get to a player on any floor (docs/notes/overtime.md, "The Office has no gates").
//
//   WHO=duel AT=lobby node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&dev=1&cmdwave=15&ot=1" \
//     --script tools/scripts/office-arrivals.mjs --out tools/out/<you>/arrive.png --wait 500 --timeout 420
//
// WHO: duel (cmdwave=15 or 21), provost (cmdwave=24), item9 (any ordinary round, cmdwave=16). AT: lobby, second, tower5, tower10, roof.
const PLACES = { lobby: [4, 0.1, 14.5], second: [10, 4.5, 8], tower5: [-10, 26.5, -8], tower10: [-10, 48.5, -8], roof: [10, 8.9, 8] };
const who = process.env.WHO ?? 'duel', at = process.env.AT ?? 'lobby', seconds = +(process.env.FOR ?? 150);

export default async function officeArrivals(page, h) {
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing'))) await h.sleep(500);
  await page.evaluate(([spot, who]) => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost, seen = window.__seen = new Map(), p = ctx.player;
    const put = () => { if (Math.hypot(p.position.x - spot[0], p.position.y - spot[1], p.position.z - spot[2]) > 2.5) p.teleport(p.position.clone().set(...spot), 0); };
    put();
    let brought = false;
    const V = v => v.toArray().map(n => +n.toFixed(1));
    setInterval(() => {
      p.maxHealth = p.health = 1e6;
      put();
      const loop = o.waves.overtimeLoop, now = ctx.time.elapsed;
      if (who === 'item9' && !brought && loop.wave && now > 6) { loop.wave.item9 = true; brought = loop.bringItem9(); loop.item9Brought = brought; window.__brought = brought; }
      for (const e of ctx.enemies.alive) {
        if (o.soldierOf(e) && !e.isBoss) continue;
        const d = e.position.distanceTo(p.position);
        let r = seen.get(e.uid);
        if (!r) seen.set(e.uid, r = { id: e.id, boss: e.isBoss, name: e.def?.name, born: V(e.position), bornAway: +d.toFixed(0), at: +now.toFixed(1), near: null, best: d, bestAt: now, trail: [] });
        if (d < r.best - 0.5) { r.best = d; r.bestAt = now; }
        if (r.near === null && d < 7 && Math.abs(e.position.y - p.position.y) < 2) r.near = +(now - r.at).toFixed(0);
        if (!r.next || now > r.next) { r.next = now + 8; r.trail.push(V(e.position).map(Math.round).join(',')); }
      }
    }, 250);
  }, [PLACES[at], who]);
  for (let s = 0; s < seconds; s += 5) {
    await h.sleep(5000);
    if (await page.evaluate(() => window.__seen.size > 0 && [...window.__seen.values()].every(r => r.near !== null)) && s > 25) break;
  }
  await h.shot('end').catch(() => {});
  return page.evaluate(() => ({ brought: window.__brought, seen: [...window.__seen.values()].map(r => ({ ...r, best: +r.best.toFixed(1), bestAt: +(r.bestAt - r.at).toFixed(0), next: undefined })) }));
}
