// Desert Raid: captures Quist at the tail, walks him out through his own hall, the hold and the ramp to the truck, and says how that went.
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&autostart=1&beat=the_plane" --script tools/scripts/desert-escort.mjs --out tools/out/you/escort.png --timeout 300
export default async function escort(page, h) {
  const beat = () => page.evaluate(() => window.__op2?.campaign?.runner?.describe?.()?.beat ?? null);
  for (let i = 0; i < 240 && !(await beat()); i++) await h.sleep(250);
  await page.evaluate(() => { const p = window.__op2.ctx.player, real = p.takeDamage; p.takeDamage = function f(d) { return real.call(this, { ...d, amount: 0 }); }; });
  const at = () => page.evaluate(() => { const { ctx, desertRaid: d, campaign } = window.__op2, p = ctx.player.position, q = d.setpieces.quistEnemy?.position ?? d.setpieces.quistPos;
    return { beat: campaign.runner.beat?.id, p: [p.x, p.y, p.z].map(n => +n.toFixed(1)), q: q ? [q.x, q.y, q.z].map(n => +n.toFixed(1)) : null, captured: d.quistCaptured, outcome: d.quistOutcome, men: ctx.enemies.alive.length }; });
  const kill = () => page.evaluate(() => { const { ctx } = window.__op2, V = ctx.player.position.constructor; for (const e of [...ctx.enemies.alive]) if (e !== window.__op2.desertRaid.setpieces.quistEnemy) ctx.enemies.applyDamage(e, { amount: 9999, type: 'bullet', point: e.position.clone(), dir: new V(0, 0, 1), force: 1, source: 'test' }); });
  const walk = async (x, y, z, s = 14) => page.evaluate(([x, y, z, s]) => new Promise(done => {
    const { ctx } = window.__op2, p = ctx.player, t0 = performance.now(); let still = 0, lx = 0, lz = 0;
    const id = setInterval(() => {
      const dx = x - p.position.x, dz = z - p.position.z;
      if (Math.hypot(dx, dz) < 0.9 || performance.now() - t0 > s * 1000) { clearInterval(id); ctx.input.simulate('forward', false); done(Math.hypot(dx, dz) < 0.9 ? 'there' : `stopped at ${p.position.toArray().map(n => n.toFixed(1))}`); return; }
      still = Math.hypot(p.position.x - lx, p.position.z - lz) < 0.02 ? still + 1 : 0; lx = p.position.x; lz = p.position.z;
      p.yaw = Math.atan2(-dx, -dz); p.pitch = 0; ctx.input.simulate('forward', true);
      if (still > 12) { ctx.input.simulate('jump', true); setTimeout(() => ctx.input.simulate('jump', false), 80); still = 0; }
    }, 30);
  }), [x, y, z, s]);
  const log = [];
  for (const [x, y, z] of [[0, 0, -212], [0, 1.5, -222], [0, 1.5, -231], [0, 1.5, -238], [0, 1.5, -246], [0, 1.5, -252.6]]) {
    for (let i = 0; i < 14; i++) { await kill(); await h.sleep(500); const r = await walk(x, y, z, 3); if (r === 'there') break; }
    log.push(await at());
  }
  await kill();
  await h.shot('hall');
  await page.evaluate(() => new Promise(done => {
    const { ctx, desertRaid: d } = window.__op2, sp = d.setpieces, t0 = performance.now(), hold = (k, on) => ctx.input.simulate(k, on);
    const id = setInterval(() => {
      const p = ctx.player, q = sp.quistPosition, dist = q.distanceTo(p.position);
      if (d.quistOutcome || performance.now() - t0 > 60000) { clearInterval(id); hold('interact', false); hold('forward', false); done(); return; }
      if (sp.quistState !== 'speech' && sp.quistState !== 'wait_tail') return;
      const dx = q.x - p.eye.x, dz = q.z - p.eye.z;
      p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(q.y + 1.3 - p.eye.y, Math.hypot(dx, dz));
      hold('forward', dist > 2.2);
      hold('interact', sp.quistState === 'speech' && dist < 3.4);
    }, 16);
  }));
  log.push(await at());
  await h.shot('taken');
  for (const [x, y, z, n] of [[0, 1.5, -248, 'door2'], [0, 1.5, -238, 'hold'], [0, 1.5, -226, 'bay1'], [0, 0, -211, 'ramp'], [0, 0, -207, 'truck']]) {
    const r = await walk(x, y, z, 16);
    await h.shot(n);
    log.push({ to: n, r, ...(await at()) });
  }
  await h.sleep(5000);
  await h.shot('aboard');
  log.push(await at());
  return log;
}
