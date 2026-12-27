// A duel round of Overtime as it is played (docs/notes/duelists.md): the men come, then he walks in through the far gate.
//   ROUND=15 SECS=60 node tools/shot.mjs --port <PORT> --url "/?contract=outpost&dev=1&cmdwave=15&ot=1&autostart=1&map=killhouse" \
//     --script tools/scripts/duel-round.mjs --out tools/out/<job>/round15.png --timeout 280
// The bot draws the katana when he comes near, parries on time and executes him. Prints one JSON line.
const env = (k, d) => process.env[k] ?? d;
const SECS = Number(env('SECS', '60')), SHOTS = Number(env('SHOTS', '10')), CLEAR = env('CLEAR', '0') === '1';
export default async function round(page, h) {
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && !!window.__op2.ctx?.player?.alive)) break;
    await h.sleep(250);
  }
  await page.evaluate(CLEAR => {
    const { ctx } = window.__op2, P = ctx.player, input = ctx.input;
    const loop = () => ctx.enemies.outpost?.waves?.overtimeLoop;
    const log = (window.__round = { t0: ctx.time.elapsed, events: [], ms: [], hush: 0, shotsInHush: 0, met: 0, held: new Set(), done: null, met15: null });
    const t = () => +(ctx.time.elapsed - log.t0).toFixed(1);
    const say = (...a) => log.events.push([t(), ...a].join(' '));
    ctx.events.on('overtime:round', r => say('round', r.round));
    ctx.events.on('overtime:cleared', r => say('CLEARED', r.round, r.special));
    ctx.events.on('execution:start', e => say('execute', e.kind));
    ctx.events.on('overtime:strike', e => say('strike', e.kind ?? ''));
    let state = '', tapAt = {}, seen = 0, swapped = false;
    const down = (a, on) => { if (log.held.has(a) !== on) { input.simulate(a, on); on ? log.held.add(a) : log.held.delete(a); } };
    const press = (a, s) => { if (!tapAt[a]) { down(a, true); tapAt[a] = ctx.time.elapsed + s; } };
    let next = 0;
    const tick = () => {
      requestAnimationFrame(tick);
      log.ms.push(ctx.time.realDt * 1000);
      const now = ctx.time.elapsed;
      for (const a in tapAt) if (now >= tapAt[a]) { down(a, false); delete tapAt[a]; }
      if (P.health < 100) P.heal(100, false);
      const L = loop();
      const ds = L?.duelists?.duels ?? [];
      if (ds.length !== seen) { say('duelists', ds.length, ds.map(d => d.id + '@' + d.e.position.toArray().map(x => x.toFixed(0)).join(','))); seen = ds.length; }
      const d = ds.filter(x => x.e.alive && !x.dead).sort((a, b) => a.e.position.distanceTo(P.position) - b.e.position.distanceTo(P.position))[0];
      if (!d) { down('forward', false); if (CLEAR && ds.length === 0 && log.met15) for (const e of [...ctx.enemies.alive]) ctx.enemies.applyDamage(e, { amount: 1e6, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 0, 1), force: 0, source: 'test' }); return; }
      log.met15 = true;
      const f = d.fencer, e = d.e, dist = e.position.distanceTo(P.position);
      const s = f.state === 'act' ? f.act : f.state;
      if (s !== state) { say(d.id, s, dist.toFixed(1), Math.round(e.health), Math.round(f.composure)); state = s; }
      if (dist < 16 && ctx.weapons.current !== 'sword' && !swapped) { ctx.weapons.owned.add('sword'); ctx.weapons.switchTo('sword'); swapped = true; }
      if (dist < 11 && !e.scriptedNpc) log.hush++;
      if (e.scriptedNpc) return;
      const to = e.center.clone().sub(P.eye);
      P.yaw = Math.atan2(-to.x, -to.z); P.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
      if (dist > 16) return;
      const strike = (f.data?.strikes ?? []).find(k => k.at > f.t);
      if ((strike && strike.at - f.t < 0.12 && dist < strike.reach + 1.4) || (f.act === 'iai' && f.t < 0.1) || (f.state === 'charge' && dist < 3)) press('aim', 0.05);
      else if (f.kneeling) { down('forward', dist > 1.7); if (dist < 2.4) press('melee', 0.06); }
      else if (f.open) { down('forward', dist > 2.2); if (now > next) { press('fire', 0.03); next = now + 0.27; } }
      else down('forward', dist > 3.4);
    };
    requestAnimationFrame(tick);
  }, CLEAR);
  for (let k = 0; k < SHOTS; k++) { await h.sleep((SECS * 1000) / SHOTS); await h.shot(`k${k}`); }
  const r = await page.evaluate(() => {
    const l = window.__round, ms = l.ms.slice(120).sort((a, b) => a - b), { ctx } = window.__op2;
    const L = ctx.enemies.outpost?.waves?.overtimeLoop;
    return { round: L?.round?.round, men: L?.round?.men, alive: ctx.enemies.alive.length, stats: L?.duelists?.stats, ms: { p50: +ms[ms.length >> 1].toFixed(1), p99: +ms[Math.floor(ms.length * 0.99)].toFixed(1) }, wave: L?.stats, events: l.events.slice(0, 90) };
  });
  console.log(`[round] ${JSON.stringify(r)}`);
  return r;
}
