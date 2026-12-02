// Squad chatter 2, stage 6: the noise check. Endless Humans on the Kill House, played by a bot for TUNE_SECONDS (default 480):
// it aims at the nearest man it can see and fires, and moves to the next station every 30 s, so the waves come and go. The
// player cannot be hurt and never runs dry. Every line on the feed is logged with its row, and the numbers that say whether
// the chatter is too much or too little are worked out at the end:
//
//   lines a minute (mean, and the busiest 60 s), conversations opened / played to the end / cut by something urgent / dropped,
//   rows (and sentences) said again within 2 minutes, how often a funny conversation's line held up a tactical call, and lines
//   by kind and by priority.
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1" --script tools/scripts/chatter-tune.mjs \
//     --wait 500 --timeout 700 --w 1280 --h 720 --out tools/out/chatter2/stage56/tune.png
//
// Writes tune.json and tune.txt next to --out (TUNE_TAG=<name> names them tune-<name>.*).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const seconds = Number(process.env.TUNE_SECONDS ?? 480);
const tag = process.env.TUNE_TAG ? `-${process.env.TUNE_TAG}` : '';

export default async function tune(page, h) {
  const started = Date.now();
  let ready = false;
  while (!ready && Date.now() - started < 90000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    ready = await page.evaluate(() => window.__op2?.game?.state === 'playing' && !!window.__op2?.ctx?.enemies?.outpost);
    if (!ready) await h.sleep(500);
  }
  if (!ready) return { booted: false };
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    ctx.weapons.modifiers.bottomlessMag = true;
    const log = [];
    const t0 = ctx.time.elapsed;
    ctx.events.on('comms:line', l => {
      const r = RULES[l.row];
      log.push({ t: +(ctx.time.elapsed - t0).toFixed(2), kind: l.kind, row: r?.id ?? null, text: l.text, priority: r?.priority ?? 'relay', radio: !!r?.radio, uid: l.enemy?.uid ?? -1 });
    });
    const waves = [];
    ctx.events.on('wave:start', w => waves.push({ wave: w.wave, t: +(ctx.time.elapsed - t0).toFixed(1) }));
    const at = (x, y, z) => { const v = p.position.clone(); v.set(x, y, z); return v; };
    const stations = [at(-6.6, 0.1, 2.6), at(14.5, 4.6, 14.5), at(19, 0.1, 8), at(-20, 0.1, 31), at(-17, 0.1, 17), at(-23, 0.1, -17.6), at(8, 0.1, -19), at(11.7, 0.1, -11.7)];
    const eye = p.eye.clone(), dir = p.eye.clone();
    const clearLine = target => {
      eye.copy(p.eye);
      dir.subVectors(target, eye);
      const d = dir.length();
      dir.divideScalar(d);
      return ctx.physics.raycast(eye, dir, d) === null;
    };
    let last = performance.now(), stationT = 0, k = 0;
    window.__tune = { log, waves, stop: false };
    const tick = now => {
      if (window.__tune.stop) {
        ctx.input.simulate('fire', false);
        return;
      }
      requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      stationT += dt;
      if (stationT > 30) {
        stationT = 0;
        p.position.copy(stations[++k % stations.length]);
      }
      let best = null, bestD = Infinity;
      for (const e of ctx.enemies.alive) {
        if (e.dying) continue;
        const d = e.position.distanceToSquared(p.position);
        if (d < bestD && clearLine(e.center)) { bestD = d; best = e; }
      }
      if (best) {
        const dx = best.center.x - p.eye.x, dy = best.center.y - p.eye.y, dz = best.center.z - p.eye.z;
        p.yaw = Math.atan2(-dx, -dz);
        p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      }
      ctx.input.simulate('fire', best !== null);
    };
    requestAnimationFrame(tick);
  });
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    await h.sleep(5000);
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
  }
  await h.shot('end').catch(() => {});
  const data = await page.evaluate(() => {
    window.__tune.stop = true;
    const o = window.__op2.ctx.enemies.outpost;
    const talk = o.comms.talk;
    return {
      log: window.__tune.log, waves: window.__tune.waves, wave: window.__op2.ctx.waves?.wave ?? 0,
      comms: { ...o.comms.stats }, convo: { ...talk.stats }, quiet: { ...talk.quiet.stats }, arrivals: { ...talk.arrivals.stats },
      opened: talk.opened.map(e => e.id),
    };
  });
  const { log } = data;
  const span = Math.max(1, log.length ? log[log.length - 1].t : 1);
  const minutes = span / 60;
  let busiest = 0;
  for (let i = 0, j = 0; i < log.length; i++) {
    while (log[i].t - log[j].t > 60) j++;
    busiest = Math.max(busiest, i - j + 1);
  }
  const lastRow = new Map();
  const lastText = new Map();
  let rowRepeats = 0;
  let textRepeats = 0;
  const repeated = new Map();
  for (const l of log) {
    if (l.row) {
      const prev = lastRow.get(l.row);
      if (prev !== undefined && l.t - prev < 120) {
        rowRepeats++;
        repeated.set(l.row, (repeated.get(l.row) ?? 0) + 1);
      }
      lastRow.set(l.row, l.t);
    }
    const key = l.text.toLowerCase();
    const prevT = lastText.get(key);
    if (prevT !== undefined && l.t - prevT < 120) textRepeats++;
    lastText.set(key, l.t);
  }
  const by = (f) => { const m = {}; for (const l of log) m[f(l)] = (m[f(l)] ?? 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const summary = {
    seconds: +span.toFixed(0), waveReached: data.wave, waves: data.waves.length, lines: log.length,
    perMinute: +(log.length / minutes).toFixed(1), busiest60s: busiest,
    radioPerMinute: +(log.filter(l => l.radio).length / minutes).toFixed(1),
    convo: data.convo, openedById: Object.entries(data.opened.reduce((m, id) => ((m[id] = (m[id] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]),
    repeatsWithin2Min: { rows: rowRepeats, sentences: textRepeats, worst: [...repeated.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8) },
    funnyBeatTactical: data.comms.funnyBeatTactical, saidByComms: data.comms.lines,
    quiet: data.quiet, arrivals: data.arrivals,
    byPriority: by(l => l.priority), byKind: by(l => l.kind).slice(0, 25),
  };
  writeFileSync(join(h.outDir, `tune${tag}.json`), JSON.stringify({ summary, log, waves: data.waves }, null, 1));
  writeFileSync(join(h.outDir, `tune${tag}.txt`), JSON.stringify(summary, null, 1));
  return summary;
}
