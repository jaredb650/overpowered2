// Snipers in pairs outside the round modes (docs/notes/troop-variants.md, "Sniper teams"): in a mission, sends every squad of its script
// that has a sniper in it, one at a time, and writes down who came, how far apart the two are and at what height they stand. In The
// Crucible, sends sniper packs and watches the pair fight and what the Spotter's death changes.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=desert_raid&dev=1&autostart=1" --timeout 500 \
//     --script tools/scripts/sniper-pairs-live.mjs --out tools/out/<you>/sp.png
//   the same with contract=crucible. SP_SECONDS (7): how long each is watched. SP_ONLY=<part of a tag>.
export default async function (page, { sleep, shot }) {
  const errors = [], secs = Number(process.env.SP_SECONDS ?? 7), only = process.env.SP_ONLY ?? '';
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 260)); });
  page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 700)));
  await page.waitForFunction(() => window.__op2?.ctx?.enemies && (window.__op2.campaign?.runner?.describe?.()?.beat || window.__op2.game?.state === 'playing'), null, { timeout: 240000 });
  await sleep(1500);
  const mission = await page.evaluate(() => !!window.__op2.campaign?.runner);
  if (!mission) return { ...(await crucible(page, sleep, shot, secs)), errors };
  const rows = [];
  const steps = await page.evaluate(async only => {
    const { ctx, campaign } = window.__op2, r = campaign.runner, out = [], seen = new Set();
    ctx.player.takeDamage = () => {};
    r.update = () => {};
    const walk = o => { if (!o || typeof o !== 'object') return; if (o.do === 'squad' && o.men?.includes('sniper') && !seen.has(o.tag)) { seen.add(o.tag); out.push(o); } for (const k of Object.values(o)) walk(k); };
    walk(r.mission);
    campaign.host.sweep();
    window.__steps = out.filter(s => s.tag.includes(only));
    return window.__steps.map(s => s.tag);
  }, only);
  for (let i = 0; i < steps.length; i++) {
    await page.evaluate(async i => {
      const { ctx, campaign } = window.__op2, step = window.__steps[i], mark = campaign.runner.mission.marks[step.at], V = ctx.player.position.constructor;
      const { withSpotters } = await import('/src/enemies/outpost/variants/roster.ts');
      campaign.host.sweep();
      // Somewhere a sniper would be shooting at, not on top of him.
      const at = new V(mark.at[0] + Math.sin(mark.yaw ?? 0) * 26, 0, mark.at[2] + Math.cos(mark.yaw ?? 0) * 26);
      if (ctx.world.nav.nearest(at, 12, at)) ctx.player.teleport(at, 0);
      window.__tag = `probe_${i}`;
      campaign.host.squad({ ...step, tag: window.__tag, men: withSpotters(step.men) }, mark);
    }, i);
    const row = { tag: steps[i], samples: [] };
    for (let k = 0; k < 2; k++) {
      await sleep(secs * 500);
      // Posted men wait for the fight to reach them; the script or a shot lets them go.
      if (k === 0) await page.evaluate(() => { const { ctx, campaign } = window.__op2; campaign.host.release(window.__tag); ctx.player.position && ctx.events.emit('weapon:fired', { weapon: 'smg', origin: ctx.player.eye.clone(), dir: ctx.player.forward.clone() }); });
      row.samples.push(await page.evaluate(i => {
        const { ctx, campaign } = window.__op2, mark = campaign.runner.mission.marks[window.__steps[i].at], men = campaign.host.bodies(window.__tag, []), f = n => +n.toFixed(1);
        const s = men.find(e => e.id === 'sniper'), g = men.find(e => e.displayName === 'Spotter' || e.variantCode && e.id === 'trooper' && e.def.name === 'Spotter');
        return { men: men.map(e => e.def.name).join('/'), mark: f(mark.at[1]), sniperY: s && f(s.position.y), spotterY: g && f(g.position.y), apart: s && g ? f(s.position.distanceTo(g.position)) : null,
          fromMark: s && f(Math.hypot(s.position.x - mark.at[0], s.position.z - mark.at[2])), player: s && f(s.dist), sees: s?.hasLos, does: [s?.behaviour?.name, g?.behaviour?.name].join('/'), shots: s?.shotsFired };
      }, i));
    }
    await picture(page, sleep, shot, steps[i].replace(/\W/g, '_'));
    rows.push(row);
  }
  return { rows, errors };
}

/** The game's own frame from beside the pair. */
async function picture(page, sleep, shot, name) {
  await page.evaluate(() => {
    const { ctx } = window.__op2, m = ctx.enemies, s = m.alive.find(e => e.id === 'sniper');
    if (!s) return;
    const r = ctx.render, draw = window.__draw ??= r.render.bind(r), V = s.position.constructor;
    if (ctx.viewmodel?.root) Object.defineProperty(ctx.viewmodel.root, 'visible', { configurable: true, get: () => false, set() {} });
    const to = new V().subVectors(ctx.player.position, s.position).setY(0).normalize(), eye = s.position.clone().addScaledVector(to, 4.2).add(new V(-to.z * 1.8, 1.9, to.x * 1.8)), look = s.position.clone().add(new V(0, 1.1, 0));
    r.render = (...a) => { const c = r.camera; c.fov = 48; c.position.copy(eye); c.lookAt(look); c.updateMatrixWorld(true); c.updateProjectionMatrix(); return draw(...a); };
  });
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  await sleep(300);
  await shot(name);
  await page.evaluate(() => { if (window.__draw) window.__op2.ctx.render.render = window.__draw; });
}

async function crucible(page, sleep, shot, secs) {
  await page.evaluate(async () => {
    const { ctx } = window.__op2, m = ctx.enemies;
    ctx.waves.update = () => {};
    ctx.player.takeDamage = () => {};
    m.setWave(12);
    const { preloadPairs } = await import('/src/enemies/outpost/variants/index.ts');
    await preloadPairs(ctx);
    const st = window.__sp = { aims: [], open: new Map(), log: [] };
    (function tick() {
      for (const e of m.alive) {
        if (e.id !== 'sniper') continue;
        const o = st.open.get(e.uid);
        if (e.attack?.name === 'snipe' && e.attackPhase === 'windup') { const a = o ?? { aim: 0, beam: 0, t: ctx.time.elapsed, guard: m.pairs.guarded(e), kind: e.def.name }; a.aim = ctx.time.elapsed - a.t; if (e.laser >= 0 && !a.beamAt) a.beamAt = ctx.time.elapsed; a.beam = a.beamAt ? ctx.time.elapsed - a.beamAt : 0; st.open.set(e.uid, a); }
        else if (o) { st.aims.push({ kind: o.kind, guard: o.guard, aim: +o.aim.toFixed(2), beam: +o.beam.toFixed(2) }); st.open.delete(e.uid); }
      }
      requestAnimationFrame(tick);
    })();
    for (let i = 0; i < 6; i++) m.spawner.spawnPack(['sniper', 'trooper']);
  });
  const look = () => page.evaluate(() => {
    const m = window.__op2.ctx.enemies, f = n => +n.toFixed(1);
    return m.alive.filter(e => e.id === 'sniper').map(s => { const g = m.alive.find(e => e.id === 'trooper' && m.pairs.chargeOf(e) === s); return { sniper: s.def.name, guard: g?.def.name, plates: g?.plates.length, apart: g ? f(g.position.distanceTo(s.position)) : null, does: `${s.behaviour?.name}/${g?.behaviour?.name}/${g?.mode}`, dist: f(s.dist), los: s.hasLos }; });
  });
  const log = [];
  for (let i = 0; i < 10; i++) { await sleep(secs * 700); log.push(await look()); }
  await picture(page, sleep, shot, 'pair');
  const guarded = await page.evaluate(() => { const { aims } = window.__sp; const out = aims.splice(0); for (const e of [...window.__op2.ctx.enemies.alive]) if (e.id === 'trooper') window.__op2.ctx.enemies.despawn(e); return out; });
  await sleep(secs * 2500);
  return { log, guarded, alone: await page.evaluate(() => window.__sp.aims) };
}
