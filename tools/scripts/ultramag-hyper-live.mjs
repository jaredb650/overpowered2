// The Hyper Mag Rebarrel in the real game with every mod it may wear: for each fit, taps of the trigger (hip and aimed, across a
// reload and a weapon switch) and how many of them left the gun. A tap that fires nothing while the gun could fire is a miss.
//   node tools/shot.mjs --port 5281 --url "/?contract=crucible&map=office&autostart=1&dev=1" --script tools/scripts/ultramag-hyper-live.mjs \
//     --out tools/out/hypermag2/live.png --wait 500 --timeout 500
const FITS = {
  hyper: [],
  comp: ['ultramagComp'],
  can: ['ultramagCan'],
  compKit: ['ultramagComp', 'ultramagDot', 'ultramagLam', 'ultramagLight', 'ultramagMag', 'ultramagMagwell', 'ultramagTrigger'],
  compAp: ['ultramagComp', 'ultramagAp'],
  compHp: ['ultramagComp', 'ultramagHp'],
  compPlusP: ['ultramagComp', 'ultramagPlusP'],
  compAkimbo: ['ultramagComp', 'ultramagAkimbo'],
  compShield: ['ultramagComp', 'ultramagShield'],
  canKit: ['ultramagCan', 'ultramagDot', 'ultramagLam', 'ultramagLight', 'ultramagMag', 'ultramagMagwell', 'ultramagTrigger'],
};

export default async function hyperLive(page, h) {
  const started = Date.now();
  while (Date.now() - started < 150000) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing').catch(() => false)) break;
    await h.sleep(1000);
  }
  await page.mouse.click(300, 400);
  const out = {};
  for (const [label, extra] of Object.entries(FITS)) {
    out[label] = await page.evaluate(async list => {
      const { ctx, game } = window.__op2;
      const w = ctx.weapons;
      const frame = () => new Promise(r => requestAnimationFrame(r));
      let stalled = null;
      const wait = async s => {
        const end = ctx.time.playerElapsed + s;
        const t0 = performance.now();
        while (ctx.time.playerElapsed < end) {
          await frame();
          if (performance.now() - t0 > (s + 3) * 1000) { stalled = { state: game.state, alive: ctx.player.alive }; return; }
        }
      };
      let fired = 0;
      const off = ctx.events.on('weapon:fired', () => { fired++; });
      w.give('ultramag'); w.switchTo('ultramag');
      for (const id of [...w.fitted]) if (id.startsWith('ultramag')) w.fitMod(id, false);
      const refused = [];
      for (const id of list) { w.grantMod(id); if (!w.fitMod(id, true)) refused.push(id); }
      w.addAmmo(1);
      await wait(0.8);
      const tap = async (a, hold = 0.05) => { ctx.input.simulate(a, true); await wait(hold); ctx.input.simulate(a, false); };
      let taps = 0, misses = 0;
      for (let i = 0; i < 14 && !stalled; i++) {
        ctx.enemies.killAll('test');
        ctx.player.heal?.(1000);
        if (i === 5 || i === 9) { await tap('aim'); await wait(0.4); }
        if (i === 7) { await tap('reload'); await wait(2.2); }
        if (i === 11) { w.switchTo('smg'); await wait(0.5); w.switchTo('ultramag'); await wait(0.6); }
        const before = { f: fired, mag: w.ammo().mag, rel: w.reloading };
        await tap('fire');
        await wait(0.62);
        if (before.rel || before.mag <= 0) continue;
        taps++;
        if (fired === before.f) misses++;
      }
      if (typeof off === 'function') off();
      return { fitted: [...w.fitted].filter(id => id.startsWith('ultramag')), refused, taps, fired, misses, stalled };
    }, ['ultramagHyper', ...extra]);
  }
  return out;
}
