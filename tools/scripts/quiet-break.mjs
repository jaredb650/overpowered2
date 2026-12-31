// Is a break between waves really quiet? Nobody alive, the player standing still, every frame's own work timed: work put off "until
// nobody is fighting" shows up here and in no fight.   QUIET_SECONDS=40 node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1" ...
export async function before(page) { await page.addInitScript(() => { localStorage.setItem('op2.settings.v1', JSON.stringify({ quality: 2, autoQuality: false, music: 0 })); localStorage.setItem('op2.played.v1', '1'); }); }
export default async function (page, { sleep }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing', null, { timeout: 200000 });
  await page.evaluate(() => {
    const { ctx, game } = window.__op2, frame = game.frame.bind(game), f = window.__q = { ms: [], late: [] }; ctx.player.modifiers.invulnerable = true; ctx.waves.update = () => {}; ctx.enemies.reset();
    const g = ctx.gore, warm = g.warmLate?.bind(g); let d = 0; if (warm) g.warmLate = () => { const t = performance.now(); warm(); d = performance.now() - t; if (d > 1) f.late.push(+d.toFixed(1)); };
    game.frame = (...a) => { const t = performance.now(); frame(...a); f.ms.push(performance.now() - t); };
  });
  await sleep(Number(process.env.QUIET_SECONDS ?? 40) * 1000);
  return page.evaluate(() => { const f = window.__q, s = [...f.ms].sort((a, b) => b - a), l = [...f.late].sort((a, b) => b - a); return { line: `frames ${s.length} median ${s[s.length >> 1].toFixed(1)} over16 ${s.filter(x => x > 16).length} over33 ${s.filter(x => x > 33).length} worst ${s.slice(0, 5).map(x => Math.round(x))} | late steps ${l.length}, total ${Math.round(l.reduce((a, b) => a + b, 0))} ms, worst ${l.slice(0, 6)}`, alive: window.__op2.ctx.enemies.alive.length, loaded: window.__op2.ctx.characters.loaded?.().length }; });
}
