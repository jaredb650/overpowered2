// A burnt man's words in a real run (gore overhaul 2, stage 3d, docs/proposals/burn-lines-script.md): what burning, burnt and
// dying men say between their screams and sobs, how often, and that no more than three are heard at once.
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" --script tools/scripts/burn-lines.mjs \
//     --wait 0 --timeout 400 --out tools/out/<you>/burn-lines.png
//
// Phases, each on the squad in front of the player (who cannot be hurt):
//   napalm   six men coated in napalm, as in play: they scream, burn through, go down and die (three rounds)
//   held     three men kept burning with napalm for 60 s (their burn-through held back), to count words between screams
//   wp       three men kept burning with white phosphorus for 40 s
//   down     three men burnt, the fire out, downed, for 80 s: sobs and words
//   deaths   eight burning men shot dead one by one: last words or a dying take
// Writes burn-lines.json (every take, line and sample) and burn-lines.txt (the counts) next to --out.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SPEED = Number(process.env.BL_SCALE ?? 1);

export default async function burnLines(page, h) {
  const started = Date.now();
  while (Date.now() - started < 100000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && window.__op2.ctx.audio.stats().ready)) break;
    await h.sleep(1000);
  }
  await h.sleep(6000);
  const setup = await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const audio = ctx.audio;
    audio.unlock?.();
    await audio.context?.resume?.();
    const burnt = await import('/src/enemies/burnt.ts');
    const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    audio.music('menu');
    // The waves keep bringing squads, so every phase has fresh men; the player cannot be hurt.
    const log = { takes: [], admits: [], lines: [], samples: [] };
    const t = () => +ctx.time.elapsed.toFixed(2);
    const byCenter = new Map();
    const who = pos => {
      let e = byCenter.get(pos);
      if (!e) for (const x of ctx.enemies.alive) if (x.center === pos) { e = x; byCenter.set(pos, x); }
      return e;
    };
    const startLoop = audio.startLoop.bind(audio);
    audio.startLoop = (id, o) => {
      if (/^burn_/.test(id)) log.takes.push({ t: t(), id, uid: o?.position ? (who(o.position)?.uid ?? -1) : -1 });
      return startLoop(id, o);
    };
    const admit = burnt.burnVoiceGate.admit;
    burnt.burnVoiceGate.admit = (e, concept, hold) => {
      const ok = admit(e, concept, hold);
      log.admits.push({ t: t(), uid: e.uid, concept, hold, ok, alive: e.alive });
      return ok;
    };
    ctx.events.on('comms:line', l => {
      if (!l.enemy) return;
      const e = l.enemy;
      log.lines.push({ t: t(), kind: l.kind, text: l.text, row: RULES[l.row]?.id ?? null, uid: e.uid, voice: l.voice, clip: l.clip,
        burning: +e.burning.toFixed(2), burnt: !!e.burnt, muted: burnt.burnMuted(e), alive: e.alive, burnKind: e.burnKind });
    });
    window.__bl = { ctx, log, burnt };
    return { men: ctx.enemies.alive.filter(e => !e.isBoss && !e.machine).length, voices: ctx.hud?.voices?.pool?.length ?? null };
  });

  /** Samples what is heard every 100 ms for `seconds`, running `each` in the page first (to hold burns). */
  async function watch(phase, seconds, each = null) {
    const end = Date.now() + seconds * 1000 / SPEED;
    while (Date.now() < end) {
      await page.evaluate(([phase, each]) => {
        const { ctx, log } = window.__bl;
        if (each) (0, eval)(each)(ctx);
        const audio = ctx.audio;
        let takes = 0;
        for (const v of audio.pool3d.all) if (v.soundId !== null && !v.releasing && /^burn_/.test(v.soundId)) takes++;
        const pool = ctx.hud?.voices?.pool ?? [];
        const words = pool.filter(p => p.playing && p.fade === 0 && /\.burn[A-Z]/.test(p.clip ?? '')).length;
        const slots = audio.reactions.burnVoices.voices();
        log.samples.push({ t: +ctx.time.elapsed.toFixed(2), phase, takes, words, slots });
      }, [phase, each]);
      await h.sleep(100);
    }
  }

  /** The nearest `n` living soldiers to the player, moved into a row 10 to 16 m in front, held still. */
  /** Waits (up to 60 s) for `n` fresh men, then picks them. */
  const pick = async n => {
    for (let i = 0; i < 60; i++) {
      const have = await page.evaluate(() => {
        const { ctx, burnt } = window.__bl;
        if (ctx.waves?.phase === 'intermission' && ctx.waves.nextWaveIn > 0.2) ctx.waves.nextWaveIn = 0.2;
        return ctx.enemies.alive.filter(e => burnt.burnHuman(e) && e.burning <= 0 && !e.burnt).length;
      });
      if (have >= n) break;
      await h.sleep(1000);
    }
    return pickNow(n);
  };
  const pickNow = n => page.evaluate(n => {
    const { ctx, burnt } = window.__bl;
    const p = ctx.player;
    const men = ctx.enemies.alive.filter(e => burnt.burnHuman(e) && e.burning <= 0 && !e.burnt);
    men.sort((a, b) => a.position.distanceTo(p.position) - b.position.distanceTo(p.position));
    const chosen = men.slice(0, n);
    if (chosen.length) {
      // Stand 12 m off them, facing them, so they are the nearest and in earshot.
      const V = p.position.constructor;
      const at = chosen.reduce((s, e) => s.add(e.position), new V()).multiplyScalar(1 / chosen.length);
      const away = p.position.clone().sub(at).setY(0);
      if (away.lengthSq() < 0.01) away.set(0, 0, 1);
      const stand = at.clone().add(away.normalize().multiplyScalar(12));
      stand.y = at.y + 0.1;
      p.teleport(stand, Math.atan2(-(at.x - stand.x), -(at.z - stand.z)));
    }
    return chosen.map(e => e.uid);
  }, n);

  const phases = {};
  // 1. Napalm, as in play: they burn through and die.
  for (let round = 0; round < 3; round++) {
    const ids = await pick(6);
    await page.evaluate(ids => {
      const { ctx } = window.__bl;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) {
        ctx.world.objects.fire.spillFuel(e.position, new e.position.constructor(0, 1, 0), 2.2, 'napalm', 1.4);
        ctx.enemies.afflict(e, 'burn', 9, 'sticky');
      }
    }, ids);
    phases[`napalm${round}`] = ids;
    await watch('napalm', 14);
  }
  // 2. Held burns: napalm, then white phosphorus, kept going.
  const hold = kind => `ctx => { for (const e of ctx.enemies.alive) if (window.__bl.held?.includes(e.uid)) { e.burnCooked = 0; e.burnCollapseAt = 0; e.health = e.maxHealth; e.burning = Math.max(e.burning, 5); ${kind === 'wp' ? "e.burnKind = 'wp';" : ''} } }`;
  for (const [phase, kind, seconds] of [['held', 'napalm', 60], ['wp', 'wp', 40]]) {
    const ids = await pick(3);
    await page.evaluate(([ids, kind]) => {
      const { ctx } = window.__bl;
      window.__bl.held = ids;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) {
        if (kind === 'wp') e.burnKind = 'wp';
        ctx.enemies.afflict(e, 'burn', 9, 'sticky');
        if (kind === 'wp') e.burnKind = 'wp';
      }
    }, [ids, kind]);
    phases[phase] = ids;
    await watch(phase, seconds, hold(kind));
    // Let them go: kill them quietly (a headshot leaves no voice), so the next phase starts clean.
    await page.evaluate(ids => {
      const { ctx } = window.__bl;
      window.__bl.held = null;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) ctx.enemies.applyDamage(e, { amount: 99999, type: 'bullet', point: e.center.clone(), dir: new e.center.constructor(0, 0, -1), force: 1, source: 'lab', region: 'head', bone: 0 });
    }, ids);
    await watch(`${phase}-end`, 6);
  }
  // 3. Burnt and down, the fire out.
  {
    const ids = await pick(3);
    await page.evaluate(ids => {
      const { ctx } = window.__bl;
      window.__bl.down = ids;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) {
        e.burnt = true;
        e.burning = 0;
        e.health = e.maxHealth;
        // As the wound system says it when a man goes down: out of the fight.
        ctx.events.emit('enemy:condition', { enemy: e, condition: 'downed' });
      }
    }, ids);
    phases.down = ids;
    await watch('down', 80, `ctx => { for (const e of ctx.enemies.alive) if (window.__bl.down?.includes(e.uid)) { e.burning = 0; e.health = e.maxHealth; } }`);
    await page.evaluate(ids => {
      const { ctx } = window.__bl;
      window.__bl.down = null;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) ctx.enemies.applyDamage(e, { amount: 99999, type: 'bullet', point: e.center.clone(), dir: new e.center.constructor(0, 0, -1), force: 1, source: 'lab', region: 'head', bone: 0 });
    }, ids);
    await watch('down-end', 6);
  }
  // 4. Deaths: burning men shot through the chest one at a time.
  {
    const ids = await pick(8);
    phases.deaths = ids;
    for (const uid of ids) {
      await page.evaluate(uid => {
        const { ctx } = window.__bl;
        const e = ctx.enemies.alive.find(x => x.uid === uid);
        if (e) ctx.enemies.afflict(e, 'burn', 9, 'sticky');
      }, uid);
      await watch('deaths', 1.2);
      await page.evaluate(uid => {
        const { ctx } = window.__bl;
        const e = ctx.enemies.alive.find(x => x.uid === uid);
        if (e) ctx.enemies.applyDamage(e, { amount: 99999, type: 'bullet', point: e.center.clone(), dir: new e.center.constructor(0, 0, -1), force: 6, source: 'rifle', region: 'chest', bone: 2 });
      }, uid);
      await watch('deaths', 5);
    }
  }
  const log = await page.evaluate(() => window.__bl.log);
  const base = join(h.outDir, `burn-lines${process.env.BL_TAG ? `-${process.env.BL_TAG}` : ''}`);
  writeFileSync(`${base}.json`, JSON.stringify({ setup, phases, ...log }, null, 1));

  // The counts.
  const out = [];
  const share = (uids, from, to) => {
    const takes = log.takes.filter(x => uids.includes(x.uid) && x.t >= from && x.t <= to && x.id !== 'burn_death');
    const words = log.admits.filter(x => uids.includes(x.uid) && x.ok && x.t >= from && x.t <= to && x.concept !== 'burnLast');
    return { takes: takes.length, words: words.length, share: +(words.length / Math.max(1, takes.length + words.length)).toFixed(3), concepts: [...new Set(words.map(w => w.concept))] };
  };
  const span = phase => {
    const s = log.samples.filter(x => x.phase === phase);
    return s.length ? [s[0].t - 0.5, s.at(-1).t + 0.5] : [0, 0];
  };
  const res = {};
  for (const [name, phase] of [['napalm', 'napalm'], ['held', 'held'], ['wp', 'wp'], ['down', 'down']]) {
    const [a, b] = span(phase);
    const uids = name === 'napalm' ? [phases.napalm0, phases.napalm1, phases.napalm2].flat() : phases[name];
    res[name] = share(uids, a, b);
  }
  // Never two lines running for a man, and the gaps between his lines.
  const gaps = { fire: Infinity, down: Infinity };
  const twice = [];
  for (const uid of new Set(log.admits.map(a => a.uid))) {
    const seq = [...log.takes.filter(x => x.uid === uid).map(x => ({ k: 't', t: x.t })), ...log.admits.filter(x => x.uid === uid && x.ok).map(x => ({ k: 'w', t: x.t, end: x.t + x.hold, c: x.concept }))].sort((p, q) => p.t - q.t);
    let lastEnd = -Infinity;
    for (let i = 0; i < seq.length; i++) {
      if (seq[i].k !== 'w') continue;
      if (seq[i - 1]?.k === 'w' && seq[i].c !== 'burnLast') twice.push({ uid, t: seq[i].t });
      if (seq[i].c !== 'burnLast') {
        const g = seq[i].t - lastEnd;
        if (seq[i].c === 'burnDown') gaps.down = Math.min(gaps.down, g); else gaps.fire = Math.min(gaps.fire, g);
      }
      lastEnd = seq[i].end;
    }
  }
  // Deaths: last words or a dying take, per man who died burning and had a voice slot.
  const deathIds = phases.deaths;
  const deaths = deathIds.map(uid => {
    const killedAt = log.samples.find(() => true) && null;
    const last = log.admits.find(a => a.uid === uid && a.concept === 'burnLast' && a.ok);
    const dying = log.takes.filter(x => x.uid === uid && x.id === 'burn_death');
    return { uid, last: !!last, dyingTakes: dying.length, killedAt };
  });
  const napalmDeaths = [phases.napalm0, phases.napalm1, phases.napalm2].flat().map(uid => ({ uid, last: log.admits.some(a => a.uid === uid && a.concept === 'burnLast' && a.ok) }));
  const normalByBurnt = log.lines.filter(l => (l.muted || l.burnt || l.burning > 0) && !/^burn[A-Z]/.test(l.kind));
  const burnLinesSaid = log.lines.filter(l => /^burn[A-Z]/.test(l.kind));
  const maxVoices = Math.max(...log.samples.map(s => s.takes + s.words));
  const maxSlots = Math.max(...log.samples.map(s => s.slots));
  const notAdmitted = log.admits.filter(a => !a.ok).length;
  const summary = {
    shares: res, twiceInARow: twice.length, shortestGap: gaps, deaths, napalmDeaths: napalmDeaths.filter(d => d.last).length + '/' + napalmDeaths.length,
    lastWordsDeathsPhase: `${deaths.filter(d => d.last).length}/${deaths.length}`, maxVoicesHeard: maxVoices, maxSlots, notAdmitted,
    burnLines: burnLinesSaid.length, normalLinesByBurnt: normalByBurnt.length, radioBurnLines: burnLinesSaid.filter(l => /radio|burnLast\.[1-46]$/.test(l.row ?? '')).length,
  };
  out.push(JSON.stringify(summary, null, 1));
  out.push('', 'Burn lines said:');
  for (const l of burnLinesSaid) out.push(`${l.t}s #${l.uid} ${l.kind} "${l.text}" ${l.clip}${l.alive ? '' : ' (dead)'}`);
  out.push('', `Normal lines by burning or burnt men: ${normalByBurnt.length}`);
  for (const l of normalByBurnt) out.push(`${l.t}s #${l.uid} ${l.kind} "${l.text}"`);
  writeFileSync(`${base}.txt`, out.join('\n'));
  return summary;
}
