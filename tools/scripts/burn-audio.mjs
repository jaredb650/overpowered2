// The burn sounds of gore overhaul 2 (stages 3d and 3e) in a real run: what plays, how loud, and that a burning or burnt man
// says nothing of his own. Records the game's master output to a file and prints a level line every quarter second.
//
//   BURN_CASE=napalm node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" --script tools/scripts/burn-audio.mjs \
//     --wait 0 --timeout 170 --out tools/out/<you>/napalm.png
//   BURN_CASE=wp       ... same URL           a white phosphorus cloud on the squad
//   BURN_CASE=building ... --url "/?map=fort&autostart=1&dev=1"   a shack set alight
//
// Env: BURN_CASE (napalm | wp | building), BURN_SECONDS (default 16), BURN_DIST metres from the player to the fire (default 14),
// BURN_TAG a suffix for the file names (e.g. `old` for a run with ?burnaudio=0). Music is turned off for the run.
// Writes next to --out: burn-<case>.webm (the recording), .json (every sample and every line spoken) and .txt (the table).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CASE = process.env.BURN_CASE ?? 'napalm';
const SECONDS = Number(process.env.BURN_SECONDS ?? 16);
const DIST = Number(process.env.BURN_DIST ?? 14);

export default async function burnAudio(page, h) {
  const started = Date.now();
  while (Date.now() - started < 100000) {
    // Headless has no pointer lock, and some maps start paused for it.
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.audio.stats().ready)) break;
    await h.sleep(1000);
  }
  // Let the squad arrive and see the player.
  await h.sleep(CASE === 'building' ? 3000 : 9000);
  const setup = await page.evaluate(async ([CASE, DIST]) => {
    const { ctx } = window.__op2;
    const audio = ctx.audio;
    const { burnMuted } = await import('/src/enemies/burnt.ts');
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    // No music, so the level is the world's.
    audio.music('menu');
    audio.setVolumes(1, 1, 0);
    const V = p.position.constructor;
    const men = ctx.enemies.alive.filter(e => !e.isBoss && !e.machine);
    // The recording and the meter: both off the master, after the limiter.
    const ac = audio.context;
    const mixer = audio.mixerForTests;
    const out = mixer.clipper;
    const meter = ac.createAnalyser();
    meter.fftSize = 32768;
    out.connect(meter);
    const dest = ac.createMediaStreamDestination();
    out.connect(dest);
    const chunks = [];
    const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 160000 });
    rec.ondataavailable = ev => { if (ev.data.size) chunks.push(ev.data); };
    // Every enemy line said, and by whom, with his state then.
    const lines = [];
    const state = e => ({ uid: e.uid, id: e.id, burning: +e.burning.toFixed(2), burnt: !!e.burnt, muted: burnMuted(e), alive: e.alive });
    ctx.events.on('comms:line', l => { if (l.enemy) lines.push({ t: +ctx.time.elapsed.toFixed(2), kind: l.kind, text: l.text, ...state(l.enemy) }); });
    // Every voice line played from an enemy's own body (`say`/`shout` pass his `center`).
    const centers = new Map();
    const voiceLines = [];
    const play = audio.play.bind(audio);
    audio.play = (id, o) => {
      if (o?.position && /^vox_/.test(id)) {
        if (centers.size === 0 || Math.random() < 0.05) for (const e of ctx.enemies.alive) centers.set(e.center, e);
        const e = centers.get(o.position);
        if (e) voiceLines.push({ t: +ctx.time.elapsed.toFixed(2), sound: id, ...state(e) });
      }
      return play(id, o);
    };
    // Where the fire goes: the middle of the nearest men, DIST metres in front of the player.
    let at = null;
    let note = '';
    if (CASE === 'building') note = `structures: ${ctx.world.objects.walls?.all?.length ?? 0}`;
    if (men.length) {
      // The densest knot of men: the one with the most others within 8 m, and the middle of them.
      let best = men[0], most = -1;
      for (const e of men) {
        const n = men.filter(o => o.position.distanceTo(e.position) < 8).length;
        if (n > most) { most = n; best = e; }
      }
      const group = men.filter(o => o.position.distanceTo(best.position) < 8).slice(0, 6);
      at = group.reduce((s, e) => s.add(e.position), new V()).multiplyScalar(1 / group.length);
    }
    window.__burn = { ctx, meter, rec, chunks, lines, voiceLines, at, group: [], t0: ctx.time.elapsed };
    return { men: men.length, at: at?.toArray().map(v => +v.toFixed(1)) ?? null, note };
  }, [CASE, DIST]);

  // Stand DIST metres off the fire, facing it, and light it.
  const lit = await page.evaluate(async ([CASE, DIST]) => {
    const b = window.__burn;
    const { ctx } = b;
    const p = ctx.player;
    const V = p.position.constructor;
    const UP = new V(0, 1, 0);
    let at = b.at;
    let what = '';
    if (CASE === 'building') {
      // The nearest wooden shack or stall: heat it until it burns.
      const st = ctx.world.objects.walls;
      const pieces = [...(st?.all ?? [])].filter(q => q.kind === 'shack' || q.kind === 'stall');
      pieces.sort((a, b2) => a.toWorld(0, 0, 0, new V()).distanceTo(p.position) - b2.toWorld(0, 0, 0, new V()).distanceTo(p.position));
      const q = pieces[0];
      if (!q) return { error: 'no shack', keys: Object.keys(st ?? {}) };
      at = q.toWorld(0, 0, 0, new V());
      for (let i = 0; i < 6; i++) ctx.world.objects.fire.addHeat(q.toWorld(0, q.height * 0.4, 0, new V()), 3, 4, 'proof');
      what = `${q.kind} at ${at.toArray().map(v => v.toFixed(1))}`;
    }
    if (!at) return { error: 'nothing to burn' };
    const away = p.position.clone().sub(at).setY(0);
    if (away.lengthSq() < 0.01) away.set(0, 0, 1);
    away.normalize().multiplyScalar(DIST);
    const stand = at.clone().add(away);
    stand.y = at.y + 0.1;
    p.teleport(stand, Math.atan2(-(at.x - stand.x), -(at.z - stand.z)));
    if (CASE === 'napalm') {
      const near = ctx.enemies.alive.filter(e => !e.machine && e.position.distanceTo(at) < 10).slice(0, 6);
      for (const e of near) {
        ctx.world.objects.fire.spillFuel(e.position, UP, 2.2, 'napalm', 1.4);
        ctx.enemies.afflict(e, 'burn', 9, 'sticky');
      }
      b.group = near.map(e => e.uid);
      what = `napalm on ${near.length} men`;
    } else if (CASE === 'wp') {
      ctx.combat.projectiles.wp.spawn(at.clone().setY(at.y + 1.2), 'rocket_wp');
      b.group = ctx.enemies.alive.filter(e => e.position.distanceTo(at) < 6).map(e => e.uid);
      what = `white phosphorus cloud over ${b.group.length} men`;
    }
    b.rec.start(250);
    b.t0 = ctx.time.elapsed;
    return { what, stand: stand.toArray().map(v => +v.toFixed(1)) };
  }, [CASE, DIST]);
  if (lit.error) return { setup, lit };

  // A sample every quarter second: the master's level, the fire loops heard and the burning men's voices.
  const samples = [];
  const end = Date.now() + SECONDS * 1000;
  while (Date.now() < end) {
    await h.sleep(250);
    samples.push(await page.evaluate(async () => {
      const b = window.__burn;
      const { ctx, meter } = b;
      const audio = ctx.audio;
      const { attenuation } = await import('/src/audio/voices.ts');
      const { lookup } = await import('/src/audio/catalog.ts');
      const buf = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(buf);
      const n = Math.floor(audio.context.sampleRate * 0.25);
      let sum = 0, peak = 0;
      for (let i = buf.length - n; i < buf.length; i++) { sum += buf[i] * buf[i]; peak = Math.max(peak, Math.abs(buf[i])); }
      const db = v => (v > 1e-6 ? +(20 * Math.log10(v)).toFixed(1) : -120);
      const l = ctx.player.position;
      const loops = [];
      for (const kind of ['wp', 'napalm', 'fire', 'flesh']) {
        const id = { wp: 'wp_sizzle_loop', napalm: 'napalm_burning_loop', fire: 'fire_burning_loop', flesh: 'flesh_burning_loop' }[kind];
        const def = lookup(id);
        const stats = audio.fireBeds.stats(kind);
        for (const s of audio.fireBeds.heardOf(kind)) {
          const d = Math.hypot(s.x - l.x, s.y - l.y, s.z - l.z);
          loops.push({ kind, d: +d.toFixed(1), level: +s.level.toFixed(2), gainAtEar: +(audio.levelOf(id) * s.level * attenuation(d, def.near, def.far)).toFixed(3) });
        }
        loops.push({ kind, sources: stats.sources, heard: stats.heard });
      }
      const voices = audio.reactions?.burnVoices?.heard?.() ?? null;
      const playing = [];
      for (const v of audio.pool3d.all) {
        if (v.soundId === null || v.releasing) continue;
        if (!/^(wp_|napalm_|fire_|flesh_|burn_|flame_|char_)/.test(v.soundId)) continue;
        playing.push({ id: v.soundId, d: +Math.hypot(v.x - l.x, v.y - l.y, v.z - l.z).toFixed(1) });
      }
      const burning = ctx.enemies.alive.filter(e => e.burning > 0).length;
      const burnt = ctx.enemies.alive.filter(e => e.burnt).length;
      return {
        t: +(ctx.time.elapsed - b.t0).toFixed(2), rmsDb: db(Math.sqrt(sum / n)), peakDb: db(peak), loops, voices, playing,
        burning, burnt, alive: ctx.enemies.alive.length, corpses: ctx.gore.fire?.stats?.() ?? null,
      };
    }));
  }
  const done = await page.evaluate(async () => {
    const b = window.__burn;
    await new Promise(resolve => { b.rec.onstop = resolve; b.rec.stop(); });
    const blob = new Blob(b.chunks, { type: 'audio/webm' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { webm: btoa(s), lines: b.lines, voiceLines: b.voiceLines, group: b.group };
  });
  const base = join(h.outDir, `burn-${CASE}${process.env.BURN_TAG ? `-${process.env.BURN_TAG}` : ''}`);
  writeFileSync(`${base}.webm`, Buffer.from(done.webm, 'base64'));
  const bad = done.lines.filter(l => l.muted || l.burning > 0 || l.burnt);
  const badVoice = done.voiceLines.filter(l => (l.muted || l.burning > 0 || l.burnt) && l.sound !== 'vox_choke');
  writeFileSync(`${base}.json`, JSON.stringify({ CASE, setup, lit, samples, lines: done.lines, voiceLines: done.voiceLines, bad, badVoice }, null, 1));
  const rows = samples.filter((_, i) => i % 2 === 1).map(s => {
    const heard = s.loops.filter(x => x.d !== undefined).map(x => `${x.kind}@${x.d}m(${x.gainAtEar})`).join(' ');
    const voices = (s.voices ?? []).map(v => `${v.state}:${v.id ?? '-'}`).join(' ');
    return `${String(s.t).padStart(5)}s  ${String(s.rmsDb).padStart(6)} dBFS rms ${String(s.peakDb).padStart(6)} peak | burning ${s.burning} burnt ${s.burnt} | loops ${heard || '-'} | voices ${voices || '-'}`;
  });
  const lineRows = done.lines.map(l => `${l.t}s ${l.kind} "${l.text}" by #${l.uid}${l.burning > 0 ? ' BURNING' : ''}${l.burnt ? ' BURNT' : ''}`);
  writeFileSync(`${base}.txt`, [`${CASE}: ${lit.what}`, ...rows, '', `lines said (${done.lines.length}), by burning/burnt men: ${bad.length}`, ...lineRows,
    `voice sounds from enemies' bodies: ${done.voiceLines.length}, from burning/burnt men: ${badVoice.length}`].join('\n'));
  return {
    what: lit.what, samples: samples.length, lines: done.lines.length, linesByBurnt: bad.length, voiceLines: done.voiceLines.length, voiceByBurnt: badVoice.length,
    maxLoops: Math.max(...samples.map(s => s.playing.filter(p => /_loop$/.test(p.id)).length)),
    maxVoices: Math.max(...samples.map(s => s.playing.filter(p => /^burn_/.test(p.id)).length)),
    file: `${base}.webm`,
  };
}
