// The showcase film: real Overtime fighting against the Elites from the player's own view, with the game's sound, for
// tools/clip.mjs. Setup (not filmed) starts the fighting bot and waits until the Elites are on the field and close; the
// film then is whatever happens. Every notable moment is written down with its time, so short clips can be cut out.
//
//   node tools/clip.mjs --port <yours> --url "/?contract=outpost&map=killhouse&dev=1&cmdwave=11&ot=1&autostart=1" \
//     --w 1440 --h 900 --seconds 90 --timeout 900 --script tools/scripts/elite-showcase.mjs --out <...>.mp4
//
// SHOW_NEAR (2: this many Elites within SHOW_RANGE (26) m before the film starts), SHOW_STYLE (mixed), SHOW_WAIT (150 s),
// SHOW_MARKS (a JSON file for the moments), SHOW_CFG (bot settings as JSON), SHOW_BEFORE (JS run when the wait begins).
import { writeFileSync } from 'node:fs';
import { install } from './lib/elite-bot.mjs';

export default async function (page, { sleep }) {
  const near = Number(process.env.SHOW_NEAR ?? 2);
  const range = Number(process.env.SHOW_RANGE ?? 26);
  await install(page, { style: process.env.SHOW_STYLE ?? 'mixed', turn: 5, ease: 8, error: 0.5, react: 0.32, eliteBias: 14, armour: 100, ...(process.env.SHOW_CFG ? JSON.parse(process.env.SHOW_CFG) : {}) });
  // The developer link's own hint is not part of the game.
  await page.addStyleTag({ content: '.lab-hint, .lab-tip { display: none !important; }' });
  if (process.env.SHOW_BEFORE) await page.evaluate(process.env.SHOW_BEFORE);
  const t0 = Date.now();
  const limit = Number(process.env.SHOW_WAIT ?? 150) * 1000;
  let seen = null;
  while (Date.now() - t0 < limit) {
    await sleep(250);
    seen = await page.evaluate(([range, need]) => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const p = ctx.player;
      let n = 0;
      for (const s of o.elite.soldiers) {
        if (s.surrendered || s.e.position.distanceTo(p.position) > range) continue;
        const d = s.e.center.clone().sub(p.eye);
        const len = d.length();
        if (ctx.physics.raycast(p.eye, d.normalize(), len - 0.3)) continue;
        n++;
      }
      return { n, need, elites: o.elite.soldiers.length };
    }, [range, near]);
    if (seen.n >= near) break;
  }
  await page.evaluate(() => {
    const { ctx } = window.__op2;
    const marks = window.__marks = [];
    const mark = (what, extra) => marks.push({ what, wall: performance.timeOrigin + performance.now(), ...extra });
    ctx.events.on('elite:team', t => mark('team', { team: t.team }));
    ctx.events.on('elite:teamWiped', t => mark('teamWiped', { team: t.team }));
    ctx.events.on('elite:rescue', r => mark(`rescue:${r.what}`));
    ctx.events.on('elite:roll', () => mark('roll'));
    ctx.events.on('elite:foam', () => mark('foam'));
    ctx.events.on('elite:fire', f => mark(`fire:${f.what ?? ''}`));
    ctx.events.on('elite:mercy', () => mark('mercy'));
    ctx.events.on('elite:deserter', d => mark(`deserter:${d.what}`));
    ctx.events.on('elite:advisorMove', m => mark(`advisor:${m.move ?? m.what ?? ''}`));
    ctx.events.on('elite:minigun', m => mark(`minigun:${m.phase}`));
    ctx.events.on('enemy:killed', k => { if (String(k.enemy.def?.id ?? k.enemy.id).startsWith('elite_')) mark(`kill:${k.enemy.def?.id ?? k.enemy.id}`, { by: k.damage.source }); });
    ctx.events.on('wave:start', w => mark('wave', { wave: w.wave }));
  });
  return { waited: Math.round((Date.now() - t0) / 1000), seen };
}

export async function during(page, { sleep }) {
  const start = await page.evaluate(() => performance.timeOrigin + performance.now());
  // The marks are read out near the end of the film; clip.mjs stops the recording after this returns.
  const seconds = Number(process.env.SHOW_SECONDS ?? 88);
  await sleep(seconds * 1000);
  const out = await page.evaluate(() => ({ marks: window.__marks, deaths: window.__eb.rounds.map(r => r.deaths.length) }));
  const marks = out.marks.map(m => ({ ...m, at: +((m.wall - start) / 1000).toFixed(1) }));
  if (process.env.SHOW_MARKS) writeFileSync(process.env.SHOW_MARKS, JSON.stringify({ start, marks, deaths: out.deaths }, null, 1));
  return { marks: marks.length, deaths: out.deaths };
}
