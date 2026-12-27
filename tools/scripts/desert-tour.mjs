// Desert Raid, one stretch cold (add &beat=<id> to the URL): what the player sees as the beat opens and after it has run a while, with
// the numbers beside it. TOUR_AT=<seconds,...> sets when the pictures are taken.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_warren" --script tools/scripts/desert-tour.mjs --out tools/out/you/warren.png --wait 500
export default async function desertTour(page, h) {
  const at = (process.env.TOUR_AT ?? '1,6,14').split(',').map(Number);
  const log = [];
  const beat = () => page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null);
  for (let i = 0; i < 240 && !(await beat()); i++) await h.sleep(250);
  await page.evaluate(() => {
    const p = window.__op2.ctx.player;
    const real = p.takeDamage;
    p.takeDamage = function hurt(d) { window.__hurt = (window.__hurt ?? 0) + (d.amount ?? 0); return real.call(this, { ...d, amount: 0 }); };
  });
  let t = 0;
  for (const s of at) {
    await h.sleep((s - t) * 1000);
    t = s;
    await h.shot(`t${s}`);
    log.push(await page.evaluate(sec => {
      const { ctx } = window.__op2, p = ctx.player.position, d = window.__op2.campaign.runner.describe();
      const st = window.__op2.stats?.() ?? {};
      return { sec, beat: d.beat, state: d.state, objectives: d.objectives, at: [p.x, p.y, p.z].map(n => +n.toFixed(1)), men: ctx.enemies.alive.length,
        hurt: Math.round(window.__hurt ?? 0), fps: Math.round(st.fps ?? 0), cpuMs: st.cpuMs, draws: st.draws, tris: st.tris };
    }, s));
  }
  return log;
}
