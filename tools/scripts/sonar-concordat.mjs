// Sonar's ring with and without the Concordat Relay 2pc (Sonar + Uplink): the ring's reach and speed, and a picture 0.9 s in.
//   SONAR_PAIR=1 node tools/shot.mjs --port <port> --url "/?contract=outpost&autostart=1" --script tools/scripts/sonar-concordat.mjs --out <dir>/sonar.png --dpr 2 --w 1440 --h 900
// It runs the ping twice on one page (Sonar alone, then with Uplink fitted) and writes sonar-before.png / sonar-after.png in the out folder.
export default async function (page, { sleep, outDir }) {
  const ping = async name => {
    await page.evaluate(() => {
      const { ctx, game } = window.__op2;
      if (game.state !== 'playing') game.setState('playing');
      window.__sweeps = [];
      if (!window.__wrapped) { const r = ctx.render, o = r.sweep.bind(r); r.sweep = (...a) => { window.__sweeps.push({ speed: a[2], reach: a[3] }); return o(...a); }; window.__wrapped = true; }
    });
    await sleep(500);
    await page.evaluate(() => { const { ctx } = window.__op2; ctx.contracts.chips.sonar.since = 99; ctx.input.simulate('sonar', true); });
    await sleep(80);
    await page.evaluate(() => window.__op2.ctx.input.simulate('sonar', false));
    await sleep(900);
    await page.screenshot({ path: `${outDir}/sonar-${name}.png` });
    return page.evaluate(() => { const c = window.__op2.ctx.contracts.chips; return { sweeps: window.__sweeps, limit: c.sonar.limit, rangeScale: c.sonar.rangeScale, fitted: [...c.rack.fitted] }; });
  };
  await sleep(2500);
  await ping('warmup');
  await page.evaluate(() => { window.__op2.ctx.contracts.chips.sonar.since = 99; });
  const before = await ping('before');
  await page.evaluate(() => { const c = window.__op2.ctx.contracts.chips; c.rack.fit('uplink', true); c.sonar.since = 99; });
  await sleep(1200); // the maker sets are re-read twice a second
  const after = await ping('after');
  console.log(JSON.stringify({ before, after }));
  return { before, after };
}
