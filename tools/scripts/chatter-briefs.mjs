// The wave briefing over ten rounds of Endless Humans: which briefing each wave gets, and whether any repeats (owner,
// 2026-12-04: "Every round they're like 'last shift didn't clock in'"). The men are kept from seeing the player (their notice zeroed
// each frame) so every wave's first squad briefs, the wave is killed off once its briefing has been said (or after 25 s), and the
// break is skipped. Writes briefs-<map>.json and .txt next to --out.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&map=office&autostart=1" --script tools/scripts/chatter-briefs.mjs \
//     --wait 500 --timeout 900 --w 1280 --h 720 --out tools/out/chatter-fire/briefs/office.png
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WAVES = Number(process.env.BRIEF_WAVES ?? 10);

function setup() {
  const { ctx } = window.__op2;
  const p = ctx.player;
  p.modifiers.invulnerable = true;
  p.maxHealth = p.health = 1e6;
  const log = { lines: [], waves: [], stop: false };
  window.__briefs = log;
  ctx.events.on('wave:start', e => log.waves.push({ wave: e.wave, t: ctx.time.elapsed }));
  ctx.events.on('comms:line', l => {
    if (!l.kind.startsWith('waveBrief')) return;
    log.lines.push({ wave: ctx.waves.wave, kind: l.kind, text: l.text, voice: l.voice, t: ctx.time.elapsed });
  });
  const o = ctx.enemies.outpost;
  // Why a briefing was not said: every trace of the 'brief' conversation (opened, refused, dropped, skipped).
  log.trace = [];
  const prev = o.comms.trace;
  o.comms.trace = (what, id, why, serial) => {
    if (id === 'brief') log.trace.push({ wave: ctx.waves.wave, t: +ctx.time.elapsed.toFixed(1), what, why });
    prev?.(what, id, why, serial);
  };
  ctx.events.on('wave:start', e => log.trace.push({ wave: e.wave, t: +ctx.time.elapsed.toFixed(1), what: 'wave:start', squads: o.lastSquadId }));
  const blind = () => {
    if (log.stop) return;
    for (const s of o.soldiers) {
      s.notice = 0;
      s.sees = false;
    }
    for (const q of o.squads) q.seenAt = -99;
    requestAnimationFrame(blind);
  };
  requestAnimationFrame(blind);
  return { map: new URLSearchParams(location.search).get('map'), contract: new URLSearchParams(location.search).get('contract') };
}

export default async function briefs(page, h) {
  for (let i = 0; i < 400; i++) {
    const ok = await page.evaluate(() => {
      const g = window.__op2?.game;
      if (g?.state === 'paused') g.setState('playing');
      return g?.state === 'playing' && !!window.__op2?.ctx?.enemies?.outpost?.comms;
    }).catch(() => false);
    if (ok) break;
    await h.sleep(300);
  }
  const where = await page.evaluate(setup);
  for (let w = 1; w <= WAVES; w++) {
    // Wait for wave w to start (skip the break), then for its briefing.
    for (let i = 0; i < 240; i++) {
      const at = await page.evaluate(() => {
        const { ctx, game } = window.__op2;
        if (game.state === 'shop' || game.state === 'paused') game.setState('playing');
        if (ctx.waves.phase === 'intermission' && ctx.waves.nextWaveIn > 1) ctx.waves.nextWaveIn = 1;
        return ctx.waves.wave;
      }).catch(() => 0);
      if (at >= w) break;
      await h.sleep(500);
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 25000) {
      const said = await page.evaluate(n => window.__briefs.lines.filter(l => l.wave === n).length, w);
      // The report and its answers: a few seconds after the first line.
      if (said > 0) { await h.sleep(9000); break; }
      await h.sleep(500);
    }
    // Kill the wave off until it clears.
    for (let i = 0; i < 120; i++) {
      const phase = await page.evaluate(() => {
        const { ctx, game } = window.__op2;
        if (game.state === 'shop' || game.state === 'paused') game.setState('playing');
        ctx.enemies.killAll('lab');
        return ctx.waves.phase;
      }).catch(() => '');
      if (phase === 'intermission' || phase === 'done' || phase === 'victory') break;
      await h.sleep(1000);
    }
    await h.sleep(1500);
  }
  const log = await page.evaluate(() => { window.__briefs.stop = true; return window.__briefs; });
  const per = [];
  for (let w = 1; w <= WAVES; w++) {
    const ls = log.lines.filter(l => l.wave === w);
    per.push({ wave: w, opener: ls.find(l => l.kind === 'waveBrief')?.text ?? null, rest: ls.filter(l => l.kind !== 'waveBrief').map(l => `${l.kind}: ${l.text}`) });
  }
  const openers = per.map(p => p.opener).filter(Boolean);
  const repeats = openers.filter((t, i) => openers.indexOf(t) !== i);
  const all = log.lines.map(l => l.text);
  const anyRepeats = all.filter((t, i) => all.indexOf(t) !== i);
  const name = where.map ?? 'default';
  const out = { where, waves: WAVES, briefed: openers.length, openerRepeats: repeats, anyLineRepeats: anyRepeats, per, trace: log.trace };
  writeFileSync(join(h.outDir, `briefs-${name}.json`), JSON.stringify(out, null, 1));
  writeFileSync(join(h.outDir, `briefs-${name}.txt`), per.map(p => `wave ${p.wave}: ${p.opener ?? '(none)'}\n${p.rest.map(r => `        ${r}`).join('\n')}`).join('\n') + `\n\nopener repeats: ${repeats.length}; any line repeated: ${anyRepeats.length}\n`);
  return { briefed: openers.length, openerRepeats: repeats.length, anyLineRepeats: anyRepeats.length };
}
