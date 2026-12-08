// Elite Troops arriving in Overtime: round 11 from the dev link, until the first team is in. Reports the team (who, by what
// way, together or not), the round's counts, the caps, what they said and did, and a screenshot of the team on the field.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=11&ot=1&autostart=1" --timeout 400 \
//     --script tools/scripts/elite-arrival.mjs --out tools/out/<you>/arrival.png
//
// ARRIVE_ROUND picks which round to wait for (the link's cmdwave must match); ARRIVE_SECONDS how long to watch after.
export default async function (page, { sleep, shot }) {
  const watch = Number(process.env.ARRIVE_SECONDS ?? 30);
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost, null, { timeout: 150000 });
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const log = window.__arr = { teams: [], arrivals: [], rounds: [], spawned: {}, wiped: [], peakElites: 0, peakAlive: 0, minigun: 0, fired: {}, said: [], recorded: 0 };
    ctx.events.on('comms:line', l => { if (!l.enemy?.id?.startsWith('elite_')) return; if (l.clip) log.recorded++; if (log.said.length < 12) log.said.push(`${l.enemy.id.slice(6)}: ${l.text}`); });
    ctx.events.on('elite:team', t => log.teams.push({ ...t, at: Math.round(ctx.time.elapsed) }));
    ctx.events.on('elite:teamWiped', t => log.wiped.push(t.team));
    ctx.events.on('elite:spawned', s => { log.spawned[s.unit] = (log.spawned[s.unit] ?? 0) + 1; });
    ctx.events.on('elite:minigun', m => { if (m.phase === 'fire') log.minigun++; });
    ctx.events.on('overtime:arrival', a => log.arrivals.push({ way: a.way, men: a.men }));
    ctx.events.on('overtime:round', r => log.rounds.push(r.round));
  });
  const sample = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    const o = ctx.enemies.outpost;
    const log = window.__arr;
    log.peakElites = Math.max(log.peakElites, o.elite.soldiers.length);
    log.peakAlive = Math.max(log.peakAlive, ctx.enemies.alive.length);
    for (const s of o.elite.soldiers) if (s.e.attack && s.e.attackPhase === 'active') log.fired[s.e.attack.name] = (log.fired[s.e.attack.name] ?? 0) + 1;
    const loop = o.waves.overtimeLoop;
    return {
      wave: ctx.waves.wave, elites: o.elite.soldiers.length, alive: ctx.enemies.alive.length, teams: o.elite.teams.map(t => ({ type: t.type, joined: t.joined, size: t.size, alive: t.members.length, squad: t.squad.name })),
      cap: loop.eliteCap, queued: ctx.enemies.queued, men: loop.wave?.men, squads: loop.wave?.squads.map(q => q.elite ? `ELITE:${q.elite}(${q.members.length}) by ${q.way}` : `${q.members.length} by ${q.way}`),
      done: log.teams.length > 0,
    };
  });
  let at = await sample();
  const t0 = Date.now();
  while (!at.done && Date.now() - t0 < 120000) { await sleep(250); at = await sample(); }
  const arrived = at;
  // Look at them for the picture: the player turns to the team's middle.
  const look = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    const o = ctx.enemies.outpost;
    const team = o.elite.teams[0];
    if (!team || team.members.length === 0) return null;
    const c = ctx.player.position.clone().set(0, 0, 0);
    for (const s of team.members) c.add(s.e.position);
    c.multiplyScalar(1 / team.members.length);
    const eye = ctx.player.eye;
    const yaw = Math.atan2(-(c.x - eye.x), -(c.z - eye.z));
    ctx.player.teleport?.(ctx.player.position.clone(), yaw);
    return { dist: Math.round(ctx.player.position.distanceTo(c)), spread: Math.round(Math.max(...team.members.map(s => s.e.position.distanceTo(c)))) };
  });
  await sleep(2500);
  const seen = await look();
  await sleep(300);
  await shot('team');
  const end = Date.now() + watch * 1000;
  while (Date.now() < end) { await sleep(200); await sample(); }
  const log = await page.evaluate(() => window.__arr);
  const last = await sample();
  return { arrived, seen, log, last };
}
