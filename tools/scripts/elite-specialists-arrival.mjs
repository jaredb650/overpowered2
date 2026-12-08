// Elite specialists arriving in a real Overtime round (docs/notes/elite-specialists.md): which came, in which team and by
// what way, the caps held (Elites alive, all alive, the Garrison specialist's own), what they did and said.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=22&ot=1&autostart=1" \
//     --timeout 400 --script tools/scripts/elite-specialists-arrival.mjs --out tools/out/<you>/arrive.png
//
// ARRIVE_SECONDS how long to watch (default 100). The player cannot be hurt; a few of the garrison are cleared now and
// then so the next squads have room to come. ARRIVE_THIN=<seconds> starts clearing ordinary Elites too after that long.
export default async function (page, { sleep, shot }) {
  const watch = Number(process.env.ARRIVE_SECONDS ?? 100);
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost, null, { timeout: 150000 });
  await page.evaluate(async () => {
    const { specialistStats } = await import('/src/enemies/outpost/elite/specialists.ts');
    window.__specStats = specialistStats;
    const { ctx } = window.__op2;
    const log = window.__arr = { spawned: {}, planned: [], peakElites: 0, peakAlive: 0, peakBy: {}, over: [], said: {}, guns: 0, crew: [], walk: [] };
    ctx.events.on('comms:line', l => {
      if (!l.enemy?.id?.startsWith('elite_') || !/^el(Preach|PreacherDown|Director|Gun|Eye|Twin)/.test(l.kind)) return;
      log.said[l.kind] = (log.said[l.kind] ?? 0) + 1;
      if (!l.clip) log.said[`${l.kind} NO CLIP`] = 1;
    });
  });
  const sample = () => page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.modifiers.invulnerable = true;
    const o = ctx.enemies.outpost;
    const log = window.__arr;
    const loop = o.waves.overtimeLoop;
    if (!log.planned.length && loop.wave) {
      log.round = loop.round.round;
      log.planned = loop.wave.squads.filter(q => q.elite).map(q => `${q.elite} by ${q.way}: ${(q.specials ?? []).map((s, i) => (s ? `${s}(${q.members[i].slice(6)})` : null)).filter(Boolean).join(', ') || 'no specialist'}`);
      log.men = loop.wave.men;
      log.cap = loop.eliteCap;
    }
    for (const s of o.elite.soldiers) if (s.elite.special) {
      log.spawned[s.e.uid] = { special: s.elite.special, team: s.elite.team?.type ?? null, unit: s.e.id, hp: s.e.maxHealth, kit: s.e.char.props.some(p => /preacher|director|crew|panoptic|twin/.test(p.object.name)) };
    }
    log.peakElites = Math.max(log.peakElites, o.elite.soldiers.length);
    log.peakAlive = Math.max(log.peakAlive, ctx.enemies.alive.length);
    for (const id of ['moraleOfficer', 'airLiaison', 'weaponsTeam', 'optic', 'linkedPair']) {
      const n = loop.ledger.alive(id);
      log.peakBy[id] = Math.max(log.peakBy[id] ?? 0, n);
      const open = loop.round?.troops.find(t => t.troop === id);
      if (open && n > open.alive) log.over.push(`${id} ${n} > ${open.alive}`);
    }
    if (o.elite.soldiers.length > loop.eliteCap) log.over.push(`elites ${o.elite.soldiers.length} > ${loop.eliteCap}`);
    if (ctx.enemies.alive.length > 48) log.over.push(`alive ${ctx.enemies.alive.length} > 48`);
    log.guns = Math.max(log.guns, o.weaponsTeam.guns.filter(g => g.gun.level.elite).length);
    for (const t of o.weaponsTeam.teams) if (t.elite) {
      const key = `${t.id}:${t.state}${t.paired ? '' : ' lone'}`;
      if (!log.crew.includes(key)) log.crew.push(key);
      const now = Math.round(ctx.time.elapsed);
      if (now >= (log.walkAt ?? 0)) {
        log.walkAt = now + 3;
        const at = v => v && [v.x, v.y, v.z].map(n => +n.toFixed(1));
        log.walk.push({ now, state: t.state, spot: at(t.spot?.pos), men: [t.gunner, t.loader].map(m => m && { at: at(m.enemy.position), pinned: m.enemy.pinned, beh: m.enemy.behaviour?.name, job: m.soldier.elite?.survival.job }) });
      }
    }
    return { elites: o.elite.soldiers.length, alive: ctx.enemies.alive.length, queued: ctx.enemies.queued, specials: Object.keys(log.spawned).length };
  });
  const t0 = Date.now();
  let shots = 0;
  let last = await sample();
  let clearAt = Date.now() + 20000;
  while (Date.now() - t0 < watch * 1000) {
    await sleep(250);
    last = await sample();
    // Room for the next squads: some of the garrison go, never an Elite.
    if (Date.now() > clearAt) {
      clearAt = Date.now() + 6000;
      // Past ARRIVE_THIN seconds, ordinary Elites go too, so teams held back by the Elite cap get their turn.
      const thin = Date.now() - t0 > Number(process.env.ARRIVE_THIN ?? 1e9) * 1000;
      await page.evaluate(thin => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        let n = 0, elites = 0;
        for (const e of [...ctx.enemies.alive]) {
          const elite = e.id.startsWith('elite_');
          if (e.def.machine || (elite ? !thin || o.soldierOf(e)?.elite?.special || elites >= 6 : n >= 5)) continue;
          ctx.enemies.applyDamage(e, { amount: 1e6, type: 'true', point: e.center.clone(), dir: e.center.clone().set(0, 0, 1), force: 1, source: 'lab' });
          if (elite) elites++;
          else n++;
        }
      }, thin);
    }
    if (last.specials > shots) {
      shots = last.specials;
      const seen = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const s = o.elite.soldiers.filter(m => m.elite.special).at(-1);
        if (!s) return false;
        const eye = ctx.player.eye;
        ctx.player.teleport(ctx.player.position.clone(), Math.atan2(-(s.e.position.x - eye.x), -(s.e.position.z - eye.z)));
        return true;
      });
      if (seen) {
        await sleep(600);
        await shot(`special-${shots}`);
      }
    }
  }
  const log = await page.evaluate(() => window.__arr);
  const stats = await page.evaluate(() => window.__specStats(window.__op2.ctx.enemies.outpost.elite));
  return { ...log, spawned: Object.values(log.spawned), over: [...new Set(log.over)], stats, last };
}
