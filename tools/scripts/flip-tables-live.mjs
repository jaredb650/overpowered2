// Tables thrown over in the running game: what the frames cost, and what happens to a player who stands in the way or runs at one.
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1&dev=1" --script tools/scripts/flip-tables-live.mjs \
//     --wait 500 --timeout 280 --out tools/out/<you>/live.png
export default async function live(page, h) {
  for (let i = 0; i < 120 && !(await page.evaluate(() => window.__op2?.game?.state === 'playing')); i++) await h.sleep(1000);
  await h.sleep(3000);
  await page.evaluate(() => {
    const { ctx } = window.__op2, w = ctx.world, inner = w.update.bind(w);
    ctx.player.modifiers.invulnerable = true;
    window.__cost = [];
    window.__part = { tables: 0, props: 0, nav: 0, destruction: 0 };
    for (const [name, o] of [['tables', w.objects.tables], ['props', w.objects.props], ['nav', w.nav], ['destruction', w.objects.destruction]]) {
      const f = o.update.bind(o);
      o.update = dt => { const t = performance.now(); f(dt); window.__part[name] = Math.max(window.__part[name], performance.now() - t); };
    }
    w.update = () => { const t = performance.now(); inner(); window.__cost.push(performance.now() - t); };
  });
  const p95 = list => +[...list].sort((a, b) => a - b)[Math.floor(list.length * 0.95)].toFixed(2);
  const report = {};
  const take = () => page.evaluate(() => window.__cost.splice(0));
  await h.sleep(1500);
  const idle = await take();
  report.idle = { p95: p95(idle), worst: +Math.max(...idle).toFixed(2) };
  report.flips = [];
  for (const id of [11, 12, 7, 5, 2]) {
    await take();
    const ms = await page.evaluate(id => {
      const { ctx } = window.__op2, { tables } = ctx.world.objects, t = tables.list[id];
      for (const k in window.__part) window.__part[k] = 0;
      tables.flip(t, t.floor(0, -1, t.position.clone()));
      return tables.stats.flipMs;
    }, id);
    await h.sleep(1300);
    const f = await take();
    report.flips.push({ id, flipMs: +ms.toFixed(2), worldP95: p95(f), worldWorst: +Math.max(...f).toFixed(2), worst: await page.evaluate(() => Object.entries(window.__part).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')), state: await page.evaluate(id => window.__op2.ctx.world.objects.tables.list[id].state, id) });
  }
  // The player against the far edge, then running at what lies there.
  report.player = await page.evaluate(async () => {
    const { ctx } = window.__op2, { tables } = ctx.world.objects, t = tables.list[13], p = ctx.player, out = [];
    const wait = ms => new Promise(r => setTimeout(r, ms));
    for (const z of [0.95, 1.3]) {
      ctx.world.objects.resetProps();
      const at = t.floor(0.2, z, p.position.clone());
      p.teleport(at, Math.atan2(t.position.x - at.x, t.position.z - at.z) + Math.PI);
      await wait(300);
      const start = t.local(p.position, p.position.clone()).z;
      tables.flip(t, t.floor(0, -1, p.position.clone()));
      let top = 0, high = -9;
      for (let i = 0; i < 80; i++) { await wait(16); top = Math.max(top, p.velocity.length()); high = Math.max(high, p.position.y - t.position.y); }
      const l = t.local(p.position, p.position.clone());
      out.push({ from: +start.toFixed(2), to: +l.z.toFixed(2), top: +t.reach.toFixed(2), fastest: +top.toFixed(1), highest: +high.toFixed(2), solid: t.held });
    }
    return out;
  });
  await page.evaluate(() => {
    const { ctx } = window.__op2, t = ctx.world.objects.tables.list[13];
    window.__way = [];
    const go = setInterval(() => { const l = t.local(ctx.player.position, ctx.player.position.clone()); window.__way.push([+l.x.toFixed(2), +l.y.toFixed(2), +l.z.toFixed(2), ctx.player.state, !!ctx.player.vaulting]); if (window.__way.length > 40) clearInterval(go); }, 25);
  });
  await page.keyboard.down('KeyW');
  await h.sleep(900);
  await page.keyboard.up('KeyW');
  report.ranAt = await page.evaluate(() => { const { ctx } = window.__op2, t = ctx.world.objects.tables.list[13], l = t.local(ctx.player.position, ctx.player.position.clone()); return { z: +l.z.toFixed(2), y: +l.y.toFixed(2) }; });
  report.way = await page.evaluate(() => window.__way.filter((w, i) => i % 3 === 0).map(w => w.join(' ')));
  return report;
}
