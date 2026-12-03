// Endless Humans shop at the first break with "Unlock shop wave locks" on, on the mods page.
//   node tools/shot.mjs --port 5281 --url "/?autostart=1&contract=outpost" --script tools/scripts/cheat-waves.mjs --wait 500 --timeout 120 --dpr 2 --w 1440 --h 900 --out tools/out/cheat-waves/shop.png
export default async function cheatWaves(page, h) {
  for (let i = 0; i < 160; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.contracts.shop != null)) break;
    await h.sleep(250);
  }
  const out = await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.wave = 1; ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 600;
    for (const e of [...ctx.enemies.alive]) e.health = 0;
    ctx.contracts.shop.credits = 3000;
    ctx.contracts.shop.setWavesUnlocked(true);
    ctx.events.emit('shop:refresh', {});
    ctx.hud.screens.show('procurement');
    return { contract: document.title };
  });
  await h.sleep(800);
  await h.press('ArrowRight', 60);
  await h.sleep(900);
  await h.shot('mods');
  await h.press('ArrowRight', 60);
  await h.sleep(900);
  await h.shot('next');
  return out;
}
