// What a Quiver salvo costs: frame times while three right clicks of each fit go off among six men on the Test Range, against
// the plain Air burst's. Real clock; run it on a quiet machine.
//   node tools/shot.mjs --port <yours> --url "/?sandbox=range&live=1&map=range&load=husk,brute" --script tools/scripts/quiver-cost.mjs --wait 3000 --timeout 400 --dpr 1 --w 1440 --h 900 --out tools/out/quiver2/cost.png
export default async function quiverCost(page, h) {
  await page.waitForFunction(() => !!window.__range, null, { timeout: 120000 });
  const fits = (process.env.QC_FITS ?? 'quiverAirburst;quiverAirburst;quiverFlechette,quiverAirburst;quiverTandem,quiverAirburst;quiverArc,quiverAirburst;quiverNapalm,quiverAirburst;quiverThermo,quiverRing;quiverMicro,quiverCluster,quiverMirv,quiverRing;quiverSam,quiverThermo,quiverRing;quiverSam,quiverFlechette').split(';');
  const out = {};
  for (const fit of fits) {
    await page.evaluate(list => {
      const { ctx } = window.__range;
      ctx.player.modifiers.invulnerable = true;
      const w = ctx.weapons;
      w.give('quiver'); w.switchTo('quiver');
      for (const id of [...w.fitted]) w.fitMod(id, false);
      for (const id of list) { w.grantMod(id); w.fitMod(id, true); }
    }, fit.split(','));
    await h.sleep(900);
    const times = [];
    for (let k = 0; k < 3; k++) {
      await page.evaluate(() => {
        const R = window.__range;
        const { ctx } = R;
        for (const e of ctx.enemies.alive) { e.health = 0; e.alive = false; }
        for (const [dz, dx] of [[0, 0], [-1.4, -1.8], [-1.2, 1.9], [1.8, -3], [2.2, 2.8], [3.2, 0.4]]) R.spawn('husk', 16 + dz, dx);
        ctx.weapons.refillMagazines();
        const first = ctx.enemies.alive[ctx.enemies.alive.length - 1];
        if (first) R.aimAt(first);
      });
      await h.sleep(500);
      times.push(await page.evaluate(() => new Promise(res => {
        const { ctx } = window.__range;
        const list = []; let last = performance.now(); const t0 = last;
        ctx.input.simulate('aim', true);
        const tick = () => {
          const now = performance.now(); list.push(now - last); last = now;
          if (list.length === 3) ctx.input.simulate('aim', false);
          if (now - t0 < 3200) requestAnimationFrame(tick); else res(list);
        };
        requestAnimationFrame(tick);
      })));
    }
    const all = times.flat().sort((a, b) => a - b);
    const at = q => +all[Math.min(all.length - 1, Math.floor(all.length * q))].toFixed(1);
    out[out[fit] ? `${fit} (again)` : fit] = { median: at(0.5), p99: at(0.99), worst: at(1) };
  }
  return out;
}
