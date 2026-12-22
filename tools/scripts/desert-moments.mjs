// Desert Raid on foot, one set piece at a time, looked at from a good place: MOMENT=tower|quisttower|sewer|perch|ropes|cave|
// seen|truck|quistkills|barrier.
// Start the URL at the beat it belongs to (&beat=pump_yard and so on). Prints what happened and leaves a run of pictures.
//
//   MOMENT=tower node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=pump_yard" --script tools/scripts/desert-moments.mjs --out tools/out/you/tower.png --w 1200 --h 750 --wait 500 --timeout 200 --quiet
export default async function desertMoments(page, h) {
  const what = process.env.MOMENT ?? 'tower';
  for (let i = 0; i < 240 && !(await page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null)); i++) await h.sleep(250);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  await page.evaluate(() => {
    const { ctx } = window.__op2, p = ctx.player, V = p.position.constructor, real = p.takeDamage;
    window.__m = { hurt: 0, log: [], worst: 0 };
    p.takeDamage = function hurt(d) { window.__m.hurt += d.amount ?? 0; window.__m.log.push(`hurt ${Math.round(d.amount)} by ${d.source}`); return real.call(this, { ...d, amount: 0 }); };
    const feed = ctx.hud.feed.bind(ctx.hud);
    ctx.hud.feed = (t, c) => { window.__m.log.push(t); return feed(t, c); };
    window.__at = (x, y, z, tx, ty, tz) => { p.teleport(new V(x, y, z), 0); window.__look(tx, ty, tz); };
    window.__look = (tx, ty, tz) => { const dx = tx - p.position.x, dy = ty - (p.position.y + 1.62), dz = tz - p.position.z; p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(dy, Math.hypot(dx, dz)); };
    let last = performance.now();
    const tick = now => { window.__m.worst = Math.max(window.__m.worst, now - last); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const run = fn => page.evaluate(fn);
  const pics = async (name, n, gap) => { for (let i = 0; i < n; i++) { await h.shot(`${name}-${i}`); await h.sleep(gap); } };
  const shootAt = (x, y, z, seconds) => page.evaluate(([X, Y, Z, s]) => new Promise(done => {
    const { ctx } = window.__op2, t0 = ctx.time.elapsed;
    const step = () => { window.__look(X, Y, Z); ctx.input.simulate('fire', true); if (ctx.time.elapsed - t0 > s) { ctx.input.simulate('fire', false); return done(); } requestAnimationFrame(step); };
    step();
  }), [x, y, z, seconds]);
  const state = () => run(() => {
    const { ctx, desertRaid: d } = window.__op2, s = d.setpieces, f = d.foot;
    return { tower: s.towerDropped, impacted: s.isTowerImpacted, sewer: s.sewer && { fill: +s.sewer.fill.toFixed(2), dark: s.sewer.dark, surging: s.sewer.surging }, perches: f.perches.watching, onRopes: f.perches.onRopes, lamps: f.lamps.lampsOut,
      light: +f.lamps.level.toFixed(2), dropped: f.footing.dropped, quist: f.sightings.at?.toArray().map(n => +n.toFixed(1)) ?? null, men: ctx.enemies.alive.map(e => `${e.id} ${e.position.toArray().map(n => Math.round(n))}`), worstFrame: Math.round(window.__m.worst), log: window.__m.log.splice(0) };
  });
  const out = [];
  if (what === 'tower' || what === 'quisttower') {
    await h.sleep(5200);
    await run(() => { window.__at(5.5, 0.05, -19, 0, 6, -44); window.__m.worst = 0; });
    await h.sleep(300); await h.shot('0-before');
    out.push(await state());
    if (what === 'tower') await shootAt(-2.86, 2.3, -42.2, 0.8);
    else await run(() => window.__at(5.5, 0.05, -29.5, 0, 6, -44));
    await pics('1-fall', 14, 260);
    out.push(await state());
    await h.sleep(1500); await h.shot('2-after');
    out.push(await state());
  } else if (what === 'sewer') {
    await run(() => { const s = window.__op2.desertRaid.setpieces; s.triggerWaterTowerDrop(); window.__at(-1, -5.4, -29.5, 0, -4.5, -50); });
    await h.sleep(3500); await h.shot('0-in');
    await run(() => { window.__op2.desertRaid.setpieces.sewer.fill = 0.75; window.__op2.campaign.host.sweep(); });
    for (const [i, z] of [-31, -37, -44, -52, -60, -68].entries()) {
      await page.evaluate(zz => window.__at(zz < -40 && zz > -62 ? 0.4 : 0, -5.4, zz, 0, -4.9, zz - 20), z);
      await h.sleep(500); await h.shot(`1-z${-z}`);
      if (i === 2) { await run(() => window.__look(0, -4.8, -25)); await h.sleep(200); await h.shot('1-back'); }
    }
    out.push(await state());
    await run(() => { window.__at(0, -5.4, -52, 0, -4.8, -30); window.__op2.desertRaid.setpieces.sewer.nextIn = 1.6; });
    await h.sleep(2600); await pics('2-surge', 5, 220);
    out.push(await state());
  } else if (what === 'perch') {
    await h.sleep(4200);
    await run(() => window.__at(-8, 0.05, -84, -26, 5, -94)); await h.sleep(400); await h.shot('0-tower0');
    out.push(await state());
    await pics('1-laser', 5, 500);
    await shootAt(-24.2, 1.2, -92.2, 1.3); await pics('2-legs', 5, 300);
    out.push(await state());
    await shootAt(-27.8, 1.2, -92.2, 1.3); await pics('3-legs', 6, 300);
    out.push(await state());
  } else if (what === 'ropes') {
    await run(() => window.__at(-20, 3.65, -110, -42, 9, -112)); for (let i = 0; i < 9; i++) { await h.sleep(900); await run(() => { for (const t of ['terrace_courtyard', 'terrace_court_e', 'terrace_tents_mid', 'perch_w', 'perch_nw']) window.__op2.campaign.host.sweep(t); }); if (await run(() => window.__op2.desertRaid.foot.perches.onRopes > 0)) break; }
    await pics('0-ropes', 14, 380);
    out.push(await state());
  } else if (what === 'cave') {
    await h.sleep(3000);
    await run(() => { window.__op2.campaign.host.sweep(); window.__at(0, -2.4, -160, 0, 0, -180); }); await h.sleep(500); await h.shot('0-lit');
    out.push(await state());
    await shootAt(2.5, 4.2, -168, 0.6); await h.shot('1-one-out');
    out.push(await state());
    await run(() => { window.__op2.desertRaid.foot.lamps.cut(); window.__look(0, 0, -180); }); await h.sleep(2600); await h.shot('2-cut');
    out.push(await state());
    await run(() => { for (let i = 0; i < 7; i++) window.__op2.desertRaid.foot.lamps.break(i, true); }); await h.sleep(1200); await h.shot('3-all-out');
    out.push(await state());
  } else if (what === 'seen') {
    const id = process.env.SEEN ?? 'pumpStation', from = (process.env.FROM ?? '0,0,-12').split(',').map(Number);
    await page.evaluate(([i, f]) => { window.__op2.desertRaid.foot.see(i); const q = window.__op2.desertRaid.foot.sightings.at; window.__at(...f, q.x, q.y + 1.2, q.z); }, [id, from]);
    await h.sleep(700); await h.shot('0-seen');
    await run(() => window.__op2.desertRaid.foot.sightings.bolt());
    for (let i = 0; i < 9; i++) {
      await run(() => { const q = window.__op2.desertRaid.foot.sightings.at; if (q) window.__look(q.x, q.y + 1, q.z); });
      await h.sleep(60); await h.shot(`1-runs-${i}`); await h.sleep(650);
      out.push((await state()).quist);
    }
  } else if (what === 'truck') {
    await run(() => { window.__op2.campaign.host.sweep(); window.__op2.campaign.runner.signal('dr:street_gun_out'); window.__at(9, 0.05, 11, 20, 1.5, 4); });
    await h.sleep(7200);
    await pics('0-truck', 16, 260);
    out.push(await run(() => window.__op2.ctx.enemies.vehicles.describe()));
  } else if (what === 'quistkills') {
    // The fifth ending: stood next to him to the end of his speech. He takes the player with him, and the section has to open again whole.
    const quist = () => run(() => { const { ctx, desertRaid: d, campaign } = window.__op2; return { state: d.setpieces.quistState, outcome: d.setpieces.quistOutcome, director: d.quistOutcome, captured: d.quistCaptured, player: ctx.player.alive, run: campaign.runner.state, beat: campaign.runner.beat.id, doors: campaign.runner.describe().doors }; });
    await run(() => {
      const { ctx, desertRaid: d, campaign } = window.__op2, V = ctx.player.position.constructor;
      delete ctx.player.takeDamage;
      for (const t of ['plane_bay1', 'plane_forecourt', 'plane_forecourt_e']) campaign.host.sweep(t);
      d.setpieces.advanceQuistToTail(); d.setpieces._speechElapsed = 15; d.setpieces.nextSpeechBeat = 4;
      ctx.player.teleport(new V(0, 1.55, -253.6), 0);
    });
    for (let i = 0; i < 80 && (await quist()).run !== 'down'; i++) await h.sleep(250);
    out.push(await quist()); await h.shot('0-dead');
    await h.sleep(800); await run(() => window.__op2.campaign.redeploy()); await h.sleep(4000);
    out.push(await quist()); await h.shot('1-again');
  } else if (what === 'barrier') {
    await run(() => window.__at(50, 0.05, -36, 51, 1.5, -56)); await h.sleep(600); await h.shot('0');
  }
  return { out, errors };
}
