// A team of Advisors killed one by one with Elites and garrison about: the last one's line, the team-wiped beats (banner,
// garrison fear and morale, the Elite rally on the radio) and the radio calls for the moves.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --wait 1000 --timeout 400 \
//     --script tools/scripts/elite-advisor-wipe.mjs --w 1440 --h 900 --out tools/out/<you>/wipe.png
export default async function (page, { sleep, shot }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 200000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(2500);
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const adv = await import('/src/enemies/outpost/elite/advisors.ts');
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 1e9; }
    ctx.enemies.killAll('lab');
    const o = ctx.enemies.outpost;
    const V = ctx.player.position.constructor;
    const nav = ctx.world.nav;
    const p = ctx.player.position.clone();
    const spot = (r, a) => {
      const q = new V(p.x + Math.sin(a) * r, p.y, p.z + Math.cos(a) * r);
      nav.nearest(q, 8, q);
      return q;
    };
    const lines = [];
    const banners = [];
    ctx.events.on('comms:line', l => lines.push({ t: +ctx.time.elapsed.toFixed(1), why: l.why, text: l.text, voice: l.voice, speaker: l.speaker }));
    const banner = ctx.hud.banner.bind(ctx.hud);
    ctx.hud.banner = (title, sub, color) => { banners.push({ t: +ctx.time.elapsed.toFixed(1), title, sub }); banner(title, sub, color); };
    // A few garrison riflemen and an Elite team, so there is a side to react.
    const garrison = [0, 1, 2, 3].map(i => window.__lab.spawner.place('trooper', spot(14, 0.5 + i * 0.35), 'on')).filter(Boolean);
    const elites = o.elite.deploy('blitz', [0, 1, 2, 3, 4].map(i => spot(18, -1 - i * 0.2)));
    const men = o.elite.deploy('advisors', [0, 1, 2, 3].map(i => spot(10, -0.4 + i * 0.27)));
    window.__wipe = { men, garrison, elites, lines, banners, debug: adv.advisorsOf(o.elite), morale: () => garrison.map(e => +(o.soldierOf(e)?.morale ?? -1).toFixed(0)) };
  });
  await sleep(2500);
  const before = await page.evaluate(() => window.__wipe.morale());
  const kill = i => page.evaluate(i => {
    const { ctx } = window.__op2;
    const e = window.__wipe.men[i];
    let n = 0;
    while (e.alive && n++ < 60) ctx.enemies.applyDamage(e, { amount: 120, type: 'bullet', point: e.center.clone(), dir: e.center.clone().sub(ctx.player.eye).setY(0).normalize(), force: 20, source: 'harrow', region: 'chest' });
    return e.alive;
  }, i);
  await kill(0);
  await sleep(1200);
  await kill(1);
  await sleep(1200);
  await kill(2);
  await sleep(3500);
  const lastSaid = await page.evaluate(() => window.__wipe.lines.filter(l => l.why.includes('advisorLast')).length);
  const moraleBeforeWipe = await page.evaluate(() => window.__wipe.morale());
  await kill(3);
  await sleep(900);
  await shot('banner');
  await sleep(11000);
  return page.evaluate(({ before, moraleBeforeWipe, lastSaid }) => {
    const W = window.__wipe;
    return {
      before, moraleBeforeWipe, after: W.morale(), lastSaid, banners: W.banners,
      lines: W.lines.filter(l => /advisor|fear|elite/i.test(l.why)).map(l => `${l.t} v${l.voice} ${l.why}  "${l.text}"`),
    };
  }, { before, moraleBeforeWipe, lastSaid });
}
