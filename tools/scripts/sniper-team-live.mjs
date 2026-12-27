// Sniper teams in the real game (docs/notes/troop-variants.md, "Sniper teams"): pairs come in by a gate and what they do is written down:
// where they go, how far apart they are, windows, shots, how long the beam was up, and the glint on this screen. Then the Spotter
// is killed and the beam is timed again.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&dev=1&autostart=1" --timeout 900 \
//     --script tools/scripts/sniper-team-live.mjs --out tools/out/<you>/st.png
//
// ST_PAIRS (2), ST_SECONDS (70), ST_AT=x,y,z (where the player stands; the start), ST_WHO=heavySniper,deadeye (which sniper each pair has), ST_OUT (a JSON file), ST_PICS=0.
import { writeFileSync } from 'node:fs';

export default async function (page, { sleep, shot }) {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 260)); });
  page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 900)));
  await page.waitForFunction(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.enemies?.outpost && window.__lab, null, { timeout: 240000 });
  await page.addStyleTag({ content: '#hud, .hud, [class^="lab"], [class*=" lab"] { display: none !important; }' });
  const deploy = page.getByRole('button', { name: 'Deploy', exact: true });
  if (await deploy.isVisible().catch(() => false)) await deploy.click().catch(() => {});
  await page.evaluate(() => { const g = window.__op2.game; if (g.state === 'paused') g.setState('playing'); });
  await sleep(500);
  const env = { pairs: Number(process.env.ST_PAIRS ?? 2), at: process.env.ST_AT?.split(',').map(Number) ?? null, who: (process.env.ST_WHO ?? '').split(',') };
  const setup = await page.evaluate(async env => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, V = ctx.player.position.constructor;
    const v = await import('/src/enemies/outpost/variants/index.ts');
    await v.preloadVariants(ctx);
    await ctx.characters.load(['sniper']);
    ctx.waves.update = () => {};
    ctx.enemies.reset(); o.reset();
    window.__lab.settings.god = true; window.__lab.changed();
    Object.defineProperty(ctx.viewmodel.root, 'visible', { get: () => false, set() {} });
    if (env.at) { const p = new V(...env.at); ctx.world.nav.nearest(p, 6, p); ctx.player.teleport(p, 0); }
    const st = window.__st = { t0: ctx.time.elapsed, said: [], shots: [], log: [], pairs: [], eye: null, look: null };
    ctx.events.on('comms:line', l => { if (l.enemy) st.said.push(`${(ctx.time.elapsed - st.t0).toFixed(1)} ${l.kind}: ${l.text}`); });
    const r = ctx.render, draw = r.render.bind(r);
    r.render = (...a) => {
      const c = r.camera;
      if (st.eye) { c.fov = st.fov ?? 40; c.position.copy(st.eye); c.lookAt(st.look); c.updateMatrixWorld(true); c.updateProjectionMatrix(); }
      return draw(...a);
    };
    // Every aim: how long it took, and how long the beam was on.
    const live = new Map();
    const tick = () => {
      for (const s of o.soldiers) if (s.role === 'marksman') {
        const e = s.e, aim = e.attack?.name === 'snipe' && e.attackPhase === 'windup';
        const was = live.get(e.uid);
        if (aim && !was) live.set(e.uid, { from: ctx.time.elapsed, beam: null });
        else if (aim && was.beam === null && e.laser >= 0) was.beam = ctx.time.elapsed;
        else if (!aim && was) { live.delete(e.uid); st.shots.push({ aim: +(ctx.time.elapsed - was.from).toFixed(2), beam: was.beam === null ? 0 : +(ctx.time.elapsed - was.beam).toFixed(2), guarded: s.squad.members.length > 1, dist: Math.round(e.dist), dy: Math.round(e.position.y - ctx.player.position.y) }); }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const t = performance.now();
    while (!o.snipers.vantage.done && performance.now() - t < 60000) { o.snipers.vantage.update(); if ((performance.now() | 0) % 40 === 0) await new Promise(r => setTimeout(r, 0)); }
    o.fix?.(true);
    for (let i = 0; i < env.pairs; i++) {
      o.formSquad(2, undefined, ['sniper', 'trooper']);
      const q = o.squads.at(-1);
      if (env.who[i]) o.variants.force(env.who[i]);
      o.sendIn('sniper'); o.sendIn('trooper');
      st.pairs.push(q);
    }
    // Somebody else on the field, a long way off and asleep, so the pairs are not the last men of a wave.
    const by = {};
    for (const p of o.snipers.vantage.perches) { const k = Math.round(p.spot.position.y); by[k] = (by[k] ?? 0) + 1; }
    return { survey: Math.round(performance.now() - t), perches: o.snipers.vantage.perches.length, heights: by, player: ctx.player.position.toArray().map(n => +n.toFixed(1)),
      pairs: st.pairs.map(q => q.members.map(m => m.e.displayName ?? m.e.def.name)) };
  }, env);
  console.error(`[setup] ${JSON.stringify(setup)}`);
  const look = i => page.evaluate(i => {
    const st = window.__st, { ctx } = window.__op2, q = st.pairs[i], o = ctx.enemies.outpost, V = ctx.player.position.constructor;
    const s = q.members.find(m => m.role === 'marksman'), g = q.members.find(m => m.role !== 'marksman');
    const t = o.snipers.teams.get(q);
    if (!s) return null;
    // The player keeps his eyes on the first of them, as somebody hunting a sniper does.
    if (i === 0) { const to = s.e.center.clone().sub(ctx.player.eye); ctx.player.yaw = Math.atan2(-to.x, -to.z); ctx.player.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)); }
    const f = a => a.toArray().map(n => +n.toFixed(1));
    return { t: +(ctx.time.elapsed - st.t0).toFixed(1), at: f(s.e.position), to: t?.placed ? f(t.at) : null, there: t?.arrived ?? null, apart: g ? +g.e.position.distanceTo(s.e.position).toFixed(1) : null, d: Math.round(s.e.dist),
      sees: s.sees, sniper: s.e.behaviour?.name, guard: g?.e.behaviour?.name ?? null, glint: ctx.enemies.telegraphs.scopes.shown };
  }, i);
  const out = { setup, log: [], errors };
  const seconds = Number(process.env.ST_SECONDS ?? 70), pics = process.env.ST_PICS !== '0';
  const frame = kind => page.evaluate(kind => {
    const st = window.__st, { ctx } = window.__op2, V = ctx.player.position.constructor;
    st.eye = null;
    const s = st.pairs.flatMap(q => q.members).find(m => m.role === 'marksman' && m.e.alive);
    if (!s || !kind) return;
    const p = ctx.player, to = s.e.center.clone();
    if (kind === 'player') { st.eye = p.eye.clone(); st.look = to; st.fov = 30; return; }
    st.fov = 40;
    const d = p.eye.clone().sub(to).setY(0).normalize();
    // Outside the window, or beside them.
    st.eye = to.clone().addScaledVector(d, 4.5).add(new V(d.z * 2.2, 0.7, -d.x * 2.2)); st.look = to;
  }, kind);
  let n = 0;
  for (let k = 0; k < seconds; k++) {
    await sleep(1000);
    const row = [];
    for (let i = 0; i < env.pairs; i++) row.push(await look(i));
    if (k % 3 === 0) { out.log.push(row); console.error(`[t] ${JSON.stringify(row)}`); }
    if (pics && (k === 10 || k === 52 || k === seconds - 4)) { await frame('near'); await sleep(200); await shot(`near-${n}`); await frame('player'); await sleep(200); await shot(`seen-${n++}`); await frame(null); }
  }
  out.guarded = await page.evaluate(() => window.__st.shots.splice(0));
  const killed = await page.evaluate(() => {
    const { ctx } = window.__op2; let n = 0;
    window.__op2.ctx.enemies.outpost.snipers.standDown = () => {};
    for (const q of window.__st.pairs) { const g = q.members.find(m => m.role !== 'marksman'); if (g) { ctx.enemies.applyDamage(g.e, { amount: 9000, type: 'bullet', point: g.e.center.clone(), dir: new g.e.position.constructor(0, 0, 1), force: 6, source: 'harrow', region: 'head', bone: 4 }); ctx.enemies.applyDamage(g.e, { amount: 9000, type: 'bullet', point: g.e.center.clone(), dir: new g.e.position.constructor(0, 0, 1), force: 6, source: 'harrow', region: 'head', bone: 4 }); n += g.e.alive ? 0 : 1; } }
    return n;
  });
  await sleep(14000);
  out.alone = await page.evaluate(() => window.__st.shots.splice(0));
  Object.assign(out, await page.evaluate(() => ({ said: window.__st.said.slice(0, 40), tally: window.__op2.ctx.enemies.outpost.snipers.tally })));
  console.error(`[guarded] ${JSON.stringify(out.guarded)}\n[killed] ${killed}\n[alone] ${JSON.stringify(out.alone)}\n[tally] ${JSON.stringify(out.tally)}\n[said] ${out.said.join(' | ')}\n[errors] ${JSON.stringify(errors.slice(0, 4))}`);
  if (process.env.ST_OUT) writeFileSync(process.env.ST_OUT, JSON.stringify(out, null, 1));
  return out;
}
