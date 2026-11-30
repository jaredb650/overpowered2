/**
 * Live end-to-end Playwright verification script for ARBITRATION (PVP).
 * Designed to run via `node tools/shot.mjs --port <privatePort> --w 1440 --h 900 --dpr 2 --url "/?server=ws://127.0.0.1:<srvPort>&name=ALPHA" --script tools/scripts/pvp-verify.mjs --out tools/out/pvp-final/<tag>.png`
 */
export default async function (page, { sleep, shot }) {
  const read = () => page.evaluate(() => {
    const p = window.__OP2_PVP__;
    const g = window.__op2;
    if (!p || !g) return { loading: true, search: location.search };
    const compassEl = document.querySelector('.compass');
    const spScoreboardEl = document.querySelector('.scoreboard');
    const tallyEl = document.querySelector('.tally');
    return {
      search: location.search,
      state: g.game.state,
      active: p.active,
      connected: p.connected,
      slot: p.slot,
      team: p.team,
      mapId: p.mapId,
      modeId: p.modeId,
      phase: p.phase,
      alive: p.alive,
      hp: p.hp,
      maxHealth: g.ctx.player.maxHealth,
      timeScale: p.timeScale,
      slowmoCorrections: p.slowmoCorrections,
      pingMs: Math.round(p.pingMs),
      scores: p.scores,
      weapon: g.ctx.weapons.current,
      owned: [...g.ctx.weapons.owned],
      playerCount: p.players.length,
      vehicleCount: p.vehicles.length,
      pickupCount: p.pickups.length,
      spEnemies: g.ctx.enemies.alive?.length ?? 0,
      compassDisplay: compassEl ? getComputedStyle(compassEl).display : 'absent',
      spScoreboardDisplay: spScoreboardEl ? getComputedStyle(spScoreboardEl).display : 'absent',
      tallyDisplay: tallyEl ? getComputedStyle(tallyEl).display : 'absent',
      pvpLiveBodyClass: document.body.classList.contains('pvp-live'),
    };
  });

  // Wait for map redirect (if needed) + live connection + spawn
  let state = await read();
  for (let i = 0; i < 90; i++) {
    state = await read();
    if (state.connected && state.alive && state.state === 'playing') break;
    await sleep(500);
  }
  await sleep(1000);
  const initial = await read();
  await shot('live');

  // Hold Tab to verify PVP scoreboard renders cleanly WITHOUT single-player stats overlap
  await page.keyboard.down('Tab');
  await sleep(350);
  const tabCheck = await page.evaluate(() => {
    const spBoard = document.querySelector('.scoreboard');
    const pvpBoard = document.querySelector('.pvp-hud-board');
    return {
      spBoardDisplay: spBoard ? getComputedStyle(spBoard).display : 'absent',
      pvpBoardVisible: pvpBoard ? !pvpBoard.hidden && getComputedStyle(pvpBoard).display !== 'none' : false,
    };
  });
  await shot('scoreboard');
  await page.keyboard.up('Tab');

  // Move forward briefly and fire a short burst to exercise networking + predicted hits + clock lock
  await page.evaluate(() => {
    const inp = window.__op2.ctx.input;
    inp.simulate('forward', true);
    inp.simulate('fire', true);
  });
  await sleep(1800);
  await page.evaluate(() => {
    const inp = window.__op2.ctx.input;
    inp.simulate('forward', false);
    inp.simulate('fire', false);
  });
  const afterCombat = await read();
  await shot('combat');

  return { initial, tabCheck, afterCombat };
}
