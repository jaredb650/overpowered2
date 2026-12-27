// The mortar on the Office in the real game: indoors its men fight like the rest, in the open they go to work, and no shell
// lands under a roof (docs/notes/commander.md, "The mortar on the Office").
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&dev=1&cmd=mortars&cmdwave=6" \
//     --script tools/scripts/office-mortar.mjs --out tools/out/<you>/mortar.png --wait 500 --timeout 420
//
// OFFICE_STEPS=in:30,plaza:70,in:20,roof:60 names the places and the seconds in each.
const PLACES = { in: [4, 0.1, 14.5], plaza: [5, 0.1, 40], alley: [20, 0.1, -30], roof: [10, 8.9, 8] };
const steps = (process.env.OFFICE_STEPS ?? 'in:30,plaza:70,in:25,roof:60').split(',').map(s => s.split(':'));

export default async function officeMortar(page, h) {
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing'))) await h.sleep(500);
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const c = ctx.enemies.outpost.commander;
    const log = window.__log = { blasts: [], missions: [] };
    const boom = c.boom.bind(c);
    c.boom = (at, r, d, cause) => { if (cause === 'mortar') log.blasts.push({ at: at.toArray().map(n => +n.toFixed(1)), open: c.open(at) }); return boom(at, r, d, cause); };
    setInterval(() => { ctx.player.maxHealth = ctx.player.health = 1e6; }, 200);
  });
  const read = where => page.evaluate(where => {
    const { ctx } = window.__op2;
    const c = ctx.enemies.outpost.commander, V = v => v.toArray().map(n => +n.toFixed(0)).join(',');
    return {
      where, t: +ctx.time.elapsed.toFixed(0), wave: c.wave, open: c.open(ctx.player.position), duty: c.units.duty, stage: c.mortars.stage, missions: c.mortars.missions,
      site: c.mortars.siteReady ? V(c.mortars.site) : null, blasts: window.__log.blasts.length, underRoof: window.__log.blasts.filter(b => !b.open).length, alive: ctx.enemies.alive.length,
      men: c.units.list.filter(u => ['mortar', 'spotter', 'guard', 'bait'].includes(u.kind)).map(u => `${u.kind}@${V(u.s.e.position)} d${u.s.e.dist.toFixed(0)} ${u.s.squad.directed ? 'job' : 'free'}${u.arrived ? ' there' : ''}${u.s.sees ? ' sees' : ''}${u.s.e.attacks.length ? '' : ' unarmed'} shots${(u.s.def.mag - u.s.mag)}`),
    };
  }, where);
  const out = [];
  for (const [name, seconds] of steps) {
    await page.evaluate(([x, y, z]) => { const p = window.__op2.ctx.player; p.teleport(p.position.clone().set(x, y, z), 0); }, PLACES[name]);
    for (let s = 0; s < +seconds; s += 6) {
      await h.sleep(6000);
      const r = await read(name);
      out.push(r);
      if (r.stage === 'smoke' && !out.shot) { out.shot = true; await h.shot('smoke').catch(() => {}); }
    }
  }
  return { steps: out.map(r => JSON.stringify(r)), blasts: await page.evaluate(() => window.__log.blasts) };
}
