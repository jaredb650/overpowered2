// Plays real Endless Humans Overtime rounds with the fighting bot (lib/elite-bot.mjs) and writes down each round: how long
// it ran, deaths and what did them, damage, shots and hits, which Elite teams came, what they did (rescue, fire, foam,
// mercy, deserters, adaptations, radio), anyone stuck or off the floor, and whether the round ended at all.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=11&ot=1&autostart=1" \
//     --timeout 1800 --script tools/scripts/elite-play.mjs --out tools/out/<you>/r11.png
//
// PLAY_ROUNDS (3), PLAY_STYLE (mixed | headshot | explosive | melee | fire | camp | rounds), PLAY_MAX (420: seconds of
// game time before a round is called stuck: what is left is written down and cleared so the next can be played),
// PLAY_SHOTS (1: a picture every PLAY_SHOT_EVERY seconds), PLAY_OUT (a JSON file written as it goes).
import { writeFileSync } from 'node:fs';
import { install } from './lib/elite-bot.mjs';

export default async function (page, { sleep, shot }) {
  const rounds = Number(process.env.PLAY_ROUNDS ?? 3);
  const max = Number(process.env.PLAY_MAX ?? 420);
  const style = process.env.PLAY_STYLE ?? 'mixed';
  const every = Number(process.env.PLAY_SHOT_EVERY ?? 45);
  const shots = process.env.PLAY_SHOTS !== '0';
  const out = process.env.PLAY_OUT;
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', e => errors.push(String(e.stack ?? e.message).slice(0, 600)));
  await install(page, { style, ...(process.env.PLAY_CFG ? JSON.parse(process.env.PLAY_CFG) : {}) });
  const read = () => page.evaluate(() => {
    const { ctx, game } = window.__op2;
    const b = window.__eb;
    const o = ctx.enemies.outpost;
    const loop = o.waves.overtimeLoop;
    const r = b.cur;
    return {
      state: game.state, wave: ctx.waves.wave, phase: ctx.waves.phase, hostile: o.hostile, alive: ctx.enemies.alive.length,
      queued: ctx.enemies.queued, inbound: loop.inbound, elites: o.elite.soldiers.length, t: r ? Math.round(ctx.time.elapsed - r.t0) : 0,
      done: b.rounds.filter(x => x.t1 !== null).length, deaths: r?.deaths.length ?? 0, frames: b.frames,
      vehicles: (ctx.enemies.vehicles?.live ?? []).filter(v => v.alive && !v.retired).length, now: ctx.time.elapsed,
    };
  });
  const dump = async () => {
    const data = await page.evaluate(() => {
      const b = window.__eb;
      return { rounds: b.rounds, adapt: b.adaptLog, warnings: b.warnings, cheats: b.cheats, notes: b.notes, aborts: b.aborts, flashes: b.flashes };
    });
    data.errors = errors;
    if (out) writeFileSync(out, JSON.stringify(data, null, 1));
    return data;
  };
  let lastShot = Date.now() - every * 1000 + 15000;
  const eliteShots = Number(process.env.PLAY_ELITE_SHOTS ?? 10);
  let nElite = 0, lastElite = 0;
  const seenDoing = new Set();
  let lastLog = 0, nShot = 0, idle = 0, lastNow = 0;
  const t0 = Date.now();
  for (;;) {
    await sleep(500);
    const at = await read();
    if (at.done >= rounds) break;
    if (at.now === lastNow) idle++; else idle = 0;
    lastNow = at.now;
    if (idle > 60) { await shot('frozen'); errors.push(`[play] game time stopped at wave ${at.wave} in state ${at.state}`); break; }
    if (Date.now() - lastLog > 20000) {
      lastLog = Date.now();
      if (at.phase !== 'intermission' && at.t > 150 && at.hostile > 0 && at.hostile <= 6) {
        const left = await page.evaluate(() => ({ men: window.__eb.describeAll().filter(s => !s.surrendered), me: window.__op2.ctx.player.position.toArray().map(v => Math.round(v * 10) / 10) }));
        console.error(`[left] t=${at.t} me=${left.me} ${JSON.stringify(left.men)}`);
        if (out) writeFileSync(out.replace(/\.json$/, '-left.json'), JSON.stringify(left, null, 1));
      }
      console.error(`[play] wall ${Math.round((Date.now() - t0) / 1000)}s wave ${at.wave} ${at.phase} t=${at.t}s hostile ${at.hostile} queued ${at.queued} inbound ${at.inbound} elites ${at.elites} deaths ${at.deaths} veh ${at.vehicles}`);
      await dump();
    }
    // Pictures when Elites are close and in front: how the bodies read in a real fight.
    if (eliteShots > nElite && Date.now() - lastElite > 4000) {
      const view = await page.evaluate(() => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const p = ctx.player;
        const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
        let n = 0, near = 99;
        const doing = new Set();
        for (const s of o.elite.soldiers) {
          const dx = s.e.position.x - p.position.x, dz = s.e.position.z - p.position.z;
          const d = Math.hypot(dx, dz);
          if (d > 14 || (dx * fx + dz * fz) / (d || 1) < 0.8) continue;
          const eye = s.e.center.clone().sub(p.eye);
          const len = eye.length();
          if (ctx.physics.raycast(p.eye, eye.normalize(), len - 0.3)) continue;
          n++;
          near = Math.min(near, d);
          const job = s.elite.survival?.job;
          if (job && job !== 'none') doing.add(job);
          if (s.elite.special) doing.add(s.elite.special);
          if (s.downed) doing.add('downed');
          if (s.surrendered) doing.add('surrendered');
          if (s.elite.id === 'elite_advisor') doing.add('advisor');
        }
        return { n, near, doing: [...doing] };
      });
      const rare = view.doing.find(d => !seenDoing.has(d));
      if (view.n >= 3 || (view.n >= 1 && rare)) {
        lastElite = Date.now();
        nElite++;
        for (const d of view.doing) seenDoing.add(d);
        await shot(`elite${nElite}-w${at.wave}-${view.doing.join('_') || 'team'}`);
      }
    }
    if (shots && Date.now() - lastShot > every * 1000 && at.phase !== 'intermission') { lastShot = Date.now(); await shot(`w${at.wave}-${++nShot}`); }
    if (at.phase !== 'intermission' && at.t > max) {
      // Stuck, or far too long: write down who is left, then clear them so the next round can be played.
      await shot(`w${at.wave}-stuck`);
      await page.evaluate(info => {
        const { ctx } = window.__op2;
        const b = window.__eb;
        const o = ctx.enemies.outpost;
        const loop = o.waves.overtimeLoop;
        b.cur.forced = {
          ...info, left: b.describeAll(),
          vehicles: (ctx.enemies.vehicles?.live ?? []).filter(v => v.alive && !v.retired).map(v => ({ kind: v.constructor.name, at: v.root?.position?.toArray?.().map(Math.round) ?? null })),
          holds: { tank: loop.tankDrops.holdsClear, bossDying: !!ctx.enemies.bossDying, hooks: loop.hooks.map((h, i) => h.holdsClear?.() ? i : -1).filter(i => i >= 0), allIn: loop.allIn },
        };
        b.cheats.push(`wave ${b.cur.wave}: cleared by force after ${info.t}s`);
        ctx.enemies.killAll('play-force');
      }, at);
      await sleep(8000);
      const after = await read();
      if (after.phase !== 'intermission' && after.t > max) {
        await page.evaluate(() => { const { ctx } = window.__op2; window.__eb.cheats.push('killAll twice'); ctx.enemies.killAll('play-force'); });
        await sleep(15000);
        if ((await read()).phase !== 'intermission') { errors.push(`[play] wave ${at.wave} would not end even after clearing the field`); await dump(); break; }
      }
    }
  }
  const data = await dump();
  await page.evaluate(() => window.__eb.stop());
  const brief = data.rounds.map(r => ({
    wave: r.wave, seconds: r.t1 === null ? null : Math.round(r.t1 - r.t0), forced: r.forced ? r.forced.left.length : 0, deaths: r.deaths.length,
    hurt: Math.round(r.hurtTotal), shots: Object.values(r.shots).reduce((a, b) => a + b, 0), teams: r.teams.map(t => t.type).join(','), peakElites: r.peakElites,
    specials: r.specials, events: r.events, stalls: r.stalls.length, offNav: r.offNav.length,
  }));
  return { brief, adapt: data.adapt, cheats: data.cheats, errors: errors.slice(0, 30), warnings: data.warnings };
}
