// The flash over time, for tools/sheet.mjs: the player stands at an open spot and a flashbang goes off 3 m in front of him
// (FLASH_LOOK=face) or 3 m behind him (FLASH_LOOK=away), through the game's own bang (OutpostSystem.bang: the same rules as a
// thrown one). FLASH_SHUTTERS=1 fits Glare Shutters first.
//
//   FLASH_LOOK=face node tools/sheet.mjs --port 5299 --url "/?contract=outpost&autostart=1&dev=1" \
//     --script tools/scripts/flash-sheet.mjs --frames 24 --every 250 --w 1440 --h 900 --dpr 2 --out tools/out/flash-eyes/face.png
export default async function trigger(page, h) {
  // Counted, not timed: under the sheet's frozen clock Date.now stands still.
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  await page.evaluate(({ away, shutters }) => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    ctx.player.maxHealth = ctx.player.health = 1e5;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e);
    if (shutters) {
      const l = ctx.progression.loadout;
      l.grant('glareShutters');
      while (l.openSlot('hardware')) { /* opened */ }
      l.fit('glareShutters', true);
    }
    const p = ctx.player;
    p.teleport(p.position.clone().set(-14.5, 0.1, -29.5), -Math.PI / 2);
    p.pitch = -0.05;
    window.__bang = () => {
      // Forward is +x at yaw -pi/2.
      const at = p.position.clone();
      at.x += away ? -3 : 3;
      at.y += 0.4;
      o.bang(at, null, false);
      return { strength: o.suppression.last.strength, seconds: o.suppression.last.seconds };
    };
  }, { away: process.env.FLASH_LOOK === 'away', shutters: process.env.FLASH_SHUTTERS === '1' });
  await h.sleep(1200);
  const r = await page.evaluate(() => window.__bang());
  return r;
}
