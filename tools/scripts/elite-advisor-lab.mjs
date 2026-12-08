// Clicks every "ADVISOR MOVES" button in the dev panel, as a player would, and checks that the thing happens.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&autostart=1" --wait 1000 --timeout 500 \
//     --script tools/scripts/elite-advisor-lab.mjs --out tools/out/<you>/lab.png
export default async function (page, { sleep }) {
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__lab, null, { timeout: 200000 });
  await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(2500);
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    if (ctx.waves) { ctx.waves.running = false; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 1e9; }
    window.__seen = [];
    window.__banners = 0;
    ctx.events.on('elite:advisorMove', m => window.__seen.push(m.kind));
    const banner = ctx.hud.banner.bind(ctx.hud);
    ctx.hud.banner = (t, s, c) => { if (t.startsWith('ADVISOR')) window.__banners++; banner(t, s, c); };
    window.__log = [];
    const info = console.info.bind(console);
    console.info = (...a) => { if (String(a[0]).includes('[lab]')) window.__log.push(a.join(' ')); info(...a); };
  });
  const tests = [
    ['Flying kick', 'kick'], ['Dive-shoot', 'dive'], ['Vault', 'vault'], ['Gap leap', 'leap'], ['Smoke', 'smoke'],
    ['Combat roll', 'roll'], ['Slip step', 'slip'], ['Patch', 'patch'], ['Swagger', 'swagger'], ['Hunt team (4)', 'team'], ['Wipe radio', 'wipe'],
  ];
  const out = {};
  for (const [label, kind] of tests) {
    await page.evaluate(label => {
      const { ctx } = window.__op2;
      ctx.enemies.killAll('lab');
      window.__seen.length = 0;
      window.__log.length = 0;
      window.__banners = 0;
      const button = [...document.querySelectorAll('.lab-panel button')].find(b => b.textContent.trim() === label);
      if (!button) throw new Error(`no button ${label}`);
      button.click();
    }, label);
    let got = null;
    for (let i = 0; i < 50 && !got; i++) {
      await sleep(150);
      got = await page.evaluate(kind => {
        const men = window.__op2.ctx.enemies.outpost.elite.soldiers.filter(s => s.elite.id === 'elite_advisor' && s.e.alive);
        if (kind === 'swagger') return men.some(s => s.elite.advisor.swaggering) ? 'swaggering' : null;
        if (kind === 'team') return men.length === 4 ? '4 hunting' : null;
        if (kind === 'wipe') return window.__banners > 0 ? 'banner' : null;
        return window.__seen.includes(kind) ? kind : null;
      }, kind);
    }
    out[label] = { got, said: await page.evaluate(() => window.__log.at(-1) ?? null) };
    await sleep(1500);
  }
  return out;
}
