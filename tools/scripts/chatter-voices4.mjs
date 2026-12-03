// Squad chatter 2, the four voices in a real round: Endless Humans on the Kill House played by the same bot as chatter-tune.mjs
// (aims at the nearest man it can see and fires, moves station every 30 s; the player cannot be hurt) for P4_SECONDS (default 360).
// Logs every line with its row, voice and clip key, and every chatter file an audio element played, then checks:
//   - lines heard in all four voices t2 to t5 (an audio element really began playing a clip with each suffix),
//   - every personality row said by a man whose voice carries that personality (personalities.json),
//   - an ask answered (a *Ask row followed within 8 s by its *Answer/*Reply) by a different man in a different voice.
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1" --script tools/scripts/chatter-voices4.mjs \
//     --wait 500 --timeout 600 --w 1280 --h 720 --out tools/out/chatter2/final/voices4.png
//
// Writes voices4.json and voices4.txt next to --out.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const seconds = Number(process.env.P4_SECONDS ?? 360);

/** Before the page loads: every chatter file an audio element starts, and whether it really began playing or failed. */
export async function before(page) {
  await page.addInitScript(() => {
    window.__played = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const m = /\/audio\/chatter\/([^/?]+)\.mp3/.exec(this.src);
      if (m) {
        const rec = { key: decodeURIComponent(m[1]), state: 'asked' };
        window.__played.push(rec);
        this.addEventListener('playing', () => { rec.state = 'playing'; }, { once: true });
        this.addEventListener('error', () => { rec.state = 'error'; }, { once: true });
      }
      return play.call(this);
    };
  });
}

export default async function voices4(page, h) {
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
    const { VOICES, VOICED } = await import('/src/enemies/outpost/chatter/voices.ts');
    const { PERSONALITY_OF_SUFFIX } = await import('/src/enemies/outpost/chatter/personality.ts');
    window.__p4 = { PERSONALITY_OF_SUFFIX, voiced: () => VOICED.clips.size };
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    ctx.weapons.modifiers.bottomlessMag = true;
    const log = [];
    const t0 = ctx.time.elapsed;
    ctx.events.on('comms:line', l => {
      const r = RULES[l.row];
      log.push({ t: +(ctx.time.elapsed - t0).toFixed(2), kind: l.kind, row: r?.id ?? null, text: l.text, personality: r?.personality ?? null,
        voice: l.voice ?? -1, suffix: VOICES[l.voice] ?? null, clip: l.clip ?? null, radio: !!r?.radio, uid: l.enemy?.uid ?? -1, speaker: l.speaker });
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
    return { log: window.__tune.log, waves: window.__tune.waves, pers: window.__p4.PERSONALITY_OF_SUFFIX, manifest: window.__p4.voiced(), played: window.__played };
  });
  const fetched = new Map(data.played.map(p => [p.key, p.state]));
  const { log, pers } = data;
  const got = [...fetched.entries()].filter(([, s]) => s === 'playing').map(([k]) => k);
  const bySuffix = {};
  for (const l of log) if (l.clip) bySuffix[l.suffix] = (bySuffix[l.suffix] ?? 0) + 1;
  const playedBySuffix = {};
  for (const k of got) { const s = k.slice(k.lastIndexOf('.') + 1); playedBySuffix[s] = (playedBySuffix[s] ?? 0) + 1; }
  const personal = log.filter(l => l.personality);
  const wrongVoice = personal.filter(l => pers[l.suffix] !== l.personality);
  const pairs = [];
  for (let i = 0; i < log.length; i++) {
    const a = log[i];
    if (!/Ask$/.test(a.kind)) continue;
    const stem = a.kind.slice(0, -3);
    const b = log.slice(i + 1).find(x => x.t - a.t <= 8 && (x.kind === `${stem}Answer` || x.kind === `${stem}Reply`));
    if (b) pairs.push({ t: a.t, ask: `${a.row} (${a.suffix}, uid ${a.uid}): ${a.text}`, answer: `${b.row} (${b.suffix}, uid ${b.uid}): ${b.text}`, differentVoice: a.voice !== b.voice && a.uid !== b.uid });
  }
  const summary = {
    seconds, waves: data.waves.length, lines: log.length, withClip: log.filter(l => l.clip).length, manifestClips: data.manifest,
    clipsBySuffix: bySuffix, playedBySuffix, playFailed: [...fetched.entries()].filter(([, s]) => s === 'error').slice(0, 10), played: data.played.length,
    allFourHeard: ['t2', 't3', 't4', 't5'].every(s => (playedBySuffix[s] ?? 0) > 0),
    personalityRows: personal.length, personalityBy: Object.entries(personal.reduce((m, l) => ((m[`${l.personality}/${l.suffix}`] = (m[`${l.personality}/${l.suffix}`] ?? 0) + 1), m), {})),
    personalityWrongVoice: wrongVoice.map(l => `${l.row} by ${l.suffix}`),
    askAnswered: pairs.length, askAnsweredByAnotherVoice: pairs.filter(p => p.differentVoice).length, examplePairs: pairs.slice(0, 6),
  };
  writeFileSync(join(h.outDir, 'voices4.json'), JSON.stringify({ summary, log, fetched: [...fetched.entries()] }, null, 1));
  writeFileSync(join(h.outDir, 'voices4.txt'), JSON.stringify(summary, null, 1));
  return summary;
}
