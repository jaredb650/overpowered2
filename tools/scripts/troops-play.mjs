// Real rounds played by the fighting bot (elite-play.mjs), with the new regular troops written down beside it: who is in every squad
// as it forms (its lead, his hat, its medic, its gunner), who was fielded, what the medics and Wardens did, and the frame times.
//
//   PLAY_ROUNDS=3 TP_OUT=tools/out/<you>/troops.json node tools/shot.mjs --port <yours> \
//     --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=5&autostart=1" --timeout 1800 \
//     --script tools/scripts/troops-play.mjs --out tools/out/<you>/r5.png
//
// Everything elite-play.mjs takes, TP_OUT (a JSON file), and TP_PLAIN=1 (the ordinary four men only, to compare frame times). TP_WATCH=90: no bot, 90 s of whatever
// comes at a player who cannot be hurt, for the modes the bot does not know.
import { writeFileSync } from 'node:fs';
import play from './elite-play.mjs';

export default async function (page, tools) {
  await page.waitForFunction(() => window.__op2?.ctx?.enemies?.outpost, null, { timeout: 240000 });
  await page.evaluate(plain => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost;
    if (plain) Object.defineProperty(o.variants, 'on', { get: () => false });
    const t = window.__tp = { squads: [], smoke: 0, flashes: 0, casts: 0, kinds: {}, said: {}, conscriptLeads: 0, badLeads: 0, noLead: 0, frames: [], slow: [], errands: [], medic: {}, ward: 0, fielded: {} };
    ctx.events.on('comms:line', l => { if (l.enemy) t.said[l.kind] = (t.said[l.kind] ?? 0) + 1; });
    ctx.events.on('flashbang:bang', () => { t.flashes++; });
    const pop = o.commander?.smoke?.pop?.bind(o.commander.smoke);
    if (pop) o.commander.smoke.pop = at => { t.smoke++; return pop(at); };
    const seen = new WeakSet(), errands = new Map();
    let last = performance.now();
    const began = last;
    const tick = () => {
      const now = performance.now();
      t.frames.push(Math.round((now - last) * 10) / 10);
      if (now - last > 250) t.slow.push({ ms: Math.round(now - last), at: Math.round((now - began) / 100) / 10, wave: ctx.waves.wave, phase: ctx.waves.phase, state: window.__op2.game.state, men: ctx.enemies.alive.length, fielded: [...o.variants.fielded.values()].reduce((a, b) => a + b, 0) });
      if (t.frames.length > 60000) t.frames.splice(0, 30000);
      last = now;
      for (const q of o.squads) {
        if (seen.has(q) || q.eliteTeam || q.members.length < q.size || (q.roster && q.arrived < q.roster.length)) continue;
        seen.add(q);
        t.squads.push({
          wave: ctx.waves.wave, directed: !!q.directed, men: q.members.map(m => `${m.variant?.id ?? m.e.id}${m === q.leader ? '*' : ''}:${m.rank[0]}`),
          lead: q.leader ? `${q.leader.e.id} ${q.leader.rank} ${q.leader.e.char.props.filter(p => p.bone === 4 && p.object.visible).map(p => p.object.name).join('+')}` : null,
          medic: q.members.some(m => m.role === 'medic'), gun: q.members.some(m => m.role === 'machinegun'), cannon: q.members.some(m => m.variant?.id === 'cannonBrute'),
        });
      }
      for (const q of o.squads) if (q.leader && !q.eliteTeam) {
        if (q.leader.rank === 'conscript') t.conscriptLeads++;
        if (q.leader.e.id === 'brute' || q.leader.e.id === 'rocketeer') t.badLeads++;
      }
      // Every errand of every medic, and how it ended: `why` a medic lets go of a man.
      for (const m of o.soldiers) if (m.role === 'medic' && !m.elite) {
        const was = errands.get(m), s = m.patient;
        if (was && was.s !== s) {
          errands.delete(m);
          const p = was.s;
          t.errands.push({ ...was.note, stage: was.stage, secs: Math.round((now - was.at) / 100) / 10, end: !m.e.alive ? 'medic dead' : m.e.downed || m.downed ? 'medic down' : !p.e.alive ? 'patient dead' :
            p.evacuee === 2 ? 'settled' : p.downed ? 'still down' : p.injuries.condition, beh: m.e.behaviour?.name ?? null, order: m.hasOrder, task: p.task, d: Math.round(m.e.position.distanceTo(p.e.position) * 10) / 10 });
        }
        if (s && (!was || was.s !== s)) errands.set(m, { s, at: now, stage: m.aidStage, note: { wave: ctx.waves.wave, medic: m.e.uid, man: s.e.uid, was: s.evacuee ? 'out' : s.downed ? 'down' : s.injuries.condition, from: Math.round(m.e.position.distanceTo(s.e.position)) } });
        else if (was) was.stage = m.aidStage;
      }
      t.medic = { ...o.medics.tally }; t.ward = o.wards.cast; t.fielded = Object.fromEntries(o.variants.fielded);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, process.env.TP_PLAIN === '1');
  let out = null;
  if (process.env.TP_WATCH) {
    // No bot: a player nobody can hurt stands there, and what comes is written down.
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 600)));
    const deploy = page.getByRole('button', { name: 'Deploy', exact: true });
    const end = Date.now() + Number(process.env.TP_WATCH) * 1000;
    while (Date.now() < end) {
      if (await deploy.isVisible().catch(() => false)) await deploy.click().catch(() => {});
      await page.evaluate(() => {
        const { ctx, game } = window.__op2;
        ctx.player.modifiers.invulnerable = true;
        if (game.state === 'paused') game.setState('playing');
        if (ctx.waves?.phase === 'intermission' && ctx.waves.nextWaveIn > 3) ctx.waves.nextWaveIn = 3;
      });
      await tools.sleep(1000);
    }
    out = { errors };
    console.error(`[watch] ${JSON.stringify(await page.evaluate(() => ({ contract: window.__op2.ctx.contracts?.def?.id ?? null, wave: window.__op2.ctx.waves?.wave, alive: window.__op2.ctx.enemies.alive.length, state: window.__op2.game.state })))} errors ${JSON.stringify(errors.slice(0, 4))}`);
    await tools.shot('watch');
  } else out = await play(page, tools);
  const tp = await page.evaluate(() => {
    const t = window.__tp, f = [...t.frames].sort((a, b) => a - b), at = p => f[Math.floor((f.length - 1) * p)];
    return { ...t, frames: { n: f.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), p999: at(0.999), most: at(1) } };
  });
  if (process.env.TP_OUT) writeFileSync(process.env.TP_OUT, JSON.stringify({ play: out, troops: tp }, null, 1));
  const big = tp.squads.filter(q => q.men.length >= 3 && !q.directed);
  console.error(`[troops] squads ${tp.squads.length}, of three or more ${big.length}: with a medic ${big.filter(q => q.medic).length}, with a lead ${big.filter(q => q.lead).length}, with a gun ${big.filter(q => q.gun).length}, cannon without a gun ${big.filter(q => q.cannon && !q.gun).length}`);
  console.error(`[troops] conscript leads ${tp.conscriptLeads}, brute or green leads ${tp.badLeads}`);
  console.error(`[troops] fielded ${JSON.stringify(tp.fielded)}`);
  console.error(`[troops] medics ${JSON.stringify(tp.medic)} bubbles ${tp.ward} smoke ${tp.smoke} flashes ${tp.flashes} frames ${JSON.stringify(tp.frames)}`);
  console.error(`[troops] said ${JSON.stringify(Object.fromEntries(Object.entries(tp.said).filter(([k]) => /patch|tie|medic|ward|kind|gunDown|tube|smoke|cannon|runner|double|rescue|revived/.test(k))))}`);
  for (const r of tp.slow.slice(0, 20)) console.error(`[slow] ${JSON.stringify(r)}`);
  for (const r of tp.errands.slice(0, 60)) console.error(`[errand] ${JSON.stringify(r)}`);
  for (const q of tp.squads.slice(0, 40)) console.error(`[squad] w${q.wave}${q.directed ? ' (his)' : ''} ${q.men.join(' ')} | lead ${q.lead}`);
  return out;
}
