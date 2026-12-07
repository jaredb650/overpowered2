// Are soldiers' pain grunts heard in a real fight? (docs/notes/audio.md, "Soldier pain grunts".) Endless Humans with the AI on,
// the player invulnerable and firing his own gun (a real trigger: `input.simulate('fire')`) at a living trooper from 5, 10, 20 and
// 30 m, with the HARROW rifle then the SMG. Every hit is followed down the chain: the player's hit (`enemy:hit` from his gun),
// `enemy:pained`, the grunt HitGrunts asked for (`audio.play('pain_…')`), and whether the engine started a voice for it (and why
// not: culled, thinned, family or id cap, per frame, budget), with the voice's level at the listener (`gain * attenuation`) next to
// the player's own shot's level (2D, so its gain). Writes fight.json next to --out.
//
//   node tools/shot.mjs --port <yours> --url "/?contract=outpost&autostart=1&dev=1" --script tools/scripts/pain-grunts-fight.mjs \
//     --wait 0 --timeout 400 --w 1280 --h 720 --out tools/out/<you>/fight.png
//   PG_RANGES=10,25 PG_GUNS=harrow PG_SECONDS=6: other ranges, guns, seconds a range.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RANGES = (process.env.PG_RANGES ?? '5,10,20,30').split(',').map(Number);
const GUNS = (process.env.PG_GUNS ?? 'harrow,smg').split(',');
const SECONDS = Number(process.env.PG_SECONDS ?? 6);

export default async function painFight(page, h) {
  const started = Date.now();
  while (Date.now() - started < 120000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && (window.__op2.ctx.enemies.outpost?.soldiers.filter(s => s.e.alive).length ?? 0) >= 3)) break;
    await h.sleep(1000);
  }
  await h.sleep(2000);
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const P = ctx.player;
    P.modifiers.invulnerable = true;
    P.maxHealth = P.health = 1e6;
    const A = ctx.audio;
    const t = () => +ctx.time.realElapsed.toFixed(3);
    const L = { hits: [], pained: [], asked: [], started: [], refused: [], shots: [], phase: '' };
    const mine = new Set();
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (damage.source !== window.__gun) return;
      L.hits.push({ t: t(), phase: L.phase, uid: enemy.uid, dealt: +result.dealt.toFixed(1), killed: !!result.killed, blocked: !!result.blocked });
    });
    ctx.events.on('enemy:pained', ({ enemy, damage, result }) => {
      L.pained.push({ t: t(), phase: L.phase, uid: enemy.uid, source: damage.source, killed: !!result.killed, killSoon: !!result.killSoon,
        doomed: !!result.doomed, sure: !!result.sure, blocked: !!result.blocked, dealt: result.dealt });
    });
    // What the grunt system asked for.
    const play = A.play.bind(A);
    A.play = (id, o) => {
      if (id.startsWith('pain_') || id === 'vox_pain') {
        L.asked.push({ t: t(), phase: L.phase, id, volume: o?.volume, dist: o?.position ? +P.position.distanceTo(o.position).toFixed(1) : null });
        mine.add(L.asked.length - 1);
      }
      return play(id, o);
    };
    // What the engine started: wrap the private startVoice and read the counters around it to name a refusal.
    const { loudness } = await import('/src/audio/analyze.ts');
    const loudCache = new Map();
    // The sound's own loudness (the bank's measure, mean over its takes), so `heard` = what reaches the ear on one scale.
    const own = sound => {
      let v = loudCache.get(sound.def.id);
      if (v === undefined) {
        const bs = sound.buffers ?? [];
        v = bs.length ? bs.reduce((s, b) => s + loudness(Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c)), b.sampleRate), 0) / bs.length : 0;
        loudCache.set(sound.def.id, v);
      }
      return v;
    };
    const sv = A.startVoice.bind(A);
    const keys = ['culled', 'thinnedQuiet', 'thinnedRepeat', 'droppedFamily', 'droppedBudget', 'collapsed', 'missed', 'notRunning', 'invalid'];
    A.startVoice = (sound, options, layer, when) => {
      const id = sound.def.id;
      const watch = id.startsWith('pain_') || id === 'vox_pain' || /_shot|_fire/.test(id);
      const before = watch ? keys.map(k => A.counts[k]) : null;
      const v = sv(sound, options, layer, when);
      if (!watch) return v;
      if (v) {
        const row = { t: t(), phase: L.phase, id, uid: options.position ? ctx.enemies.alive.find(x => x.center === options.position)?.uid ?? -1 : -1, loud: +(v.loudness * own(sound)).toFixed(4), dist: options.position ? +P.position.distanceTo(options.position).toFixed(1) : 0, gain: +(sound.def.volume * sound.trim * (options.volume ?? 1)).toFixed(4), active: A.active, budget: A.governor.budget };
        if (/_shot|_fire/.test(id) && !options.position) L.shots.push(row); else if (!/_shot|_fire/.test(id)) L.started.push(row);
      } else if (!/_shot|_fire/.test(id)) {
        const why = keys.filter((k, i) => A.counts[k] !== before[i]);
        L.refused.push({ t: t(), phase: L.phase, id, why: why.join(',') || 'claim', active: A.active, budget: A.governor.budget });
      }
      return v;
    };
    // Why HitGrunts dropped a pained hit: its own tests, read in the same order (hit, then cry at the end of the frame).
    L.drop = [];
    L.cried = [];
    const hg = A.reactions?.hitGrunts;
    const { painfulHit } = await import('/src/enemies/hitVoice.ts');
    const { burnHuman, burnMuted } = await import('/src/enemies/burnt.ts');
    if (hg) {
      const hit = hg.hit.bind(hg);
      hg.hit = ev => {
        const { damage, result } = ev;
        const why = !painfulHit(damage, result) ? `notPainful:${damage.type}${result.blocked ? ':blocked' : ''}` : result.killed ? 'killed' : result.killSoon ? 'killSoon' : result.doomed ? 'doomed' : result.sure ? 'sure' : null;
        if (why) L.drop.push({ t: t(), phase: L.phase, why, uid: ev.enemy.uid });
        return hit(ev);
      };
      const cry = hg.cry.bind(hg);
      hg.cry = (e, now, kind, gap) => {
        // Labels in the order the code tests (since 2026-12-05 a mute man is not held back, by voice or dying line).
        const muted = hg.who.voiceless(e);
        let why = !e.alive ? 'dead' : !burnHuman(e) ? 'notHuman' : burnMuted(e) ? 'burnMuted' : !muted && hg.who.dying?.(e) ? 'dying' : null;
        if (!why) {
          const was = hg.last.get(e.uid);
          if (was !== undefined && now - was < gap) why = 'gap';
          else if (P.position.distanceTo(e.center) > 55) why = 'range';
        }
        const n = hg.played;
        cry(e, now, kind, gap);
        if (hg.played === n) L.drop.push({ t: t(), phase: L.phase, why: why ?? 'cap', uid: e.uid });
        else L.cried.push({ t: t(), phase: L.phase, uid: e.uid, kind: hg.lastId });
      };
    }
    window.__pg = { ctx, L, t };
  });

  const results = {};
  for (const gun of GUNS) {
    for (const d of RANGES) {
      const phase = `${gun}@${d}`;
      await page.evaluate(({ gun, phase }) => {
        const { ctx, L } = window.__pg;
        window.__gun = gun;
        const w = ctx.weapons;
        w.give(gun);
        w.switchTo(gun);
        w.refillMagazines?.();
        L.phase = phase;
      }, { gun, phase });
      await h.sleep(600);
      const t0 = Date.now();
      let target = null;
      while (Date.now() - t0 < SECONDS * 1000) {
        target = await page.evaluate(({ d, target }) => {
          const { ctx } = window.__op2;
          const P = ctx.player;
          const V = P.position.constructor;
          const men = ctx.enemies.alive.filter(e => !e.isBoss && !e.machine && e.alive);
          men.sort((a, b) => a.center.distanceTo(P.position) - b.center.distanceTo(P.position));
          const cur = men.find(m => m.uid === target);
          if (cur) men.unshift(cur);
          // A spot `d` m from him with a clear line from the eye to his chest; the next man if he has none.
          let best = null, e = null;
          for (const m of men.slice(0, 24)) {
            for (let k = 0; k < 48 && !best; k++) {
              const a = (k / 24) * Math.PI * 2;
              const r = k < 24 ? d : d * 0.85;
              const spot = new V(m.center.x + Math.sin(a) * r, m.position.y + 0.1, m.center.z + Math.cos(a) * r);
              const eye = spot.clone(); eye.y += 1.6;
              const dir = m.center.clone().sub(eye);
              const len = dir.length();
              dir.divideScalar(len);
              const hit = ctx.physics.raycast(eye, dir, len - 0.6);
              const ground = ctx.physics.raycast(eye, new V(0, -1, 0), 4);
              if (!hit && ground) best = spot;
            }
            if (best) { e = m; break; }
          }
          if (!best) { window.__pg.L.nospot = (window.__pg.L.nospot ?? 0) + 1; return null; }
          P.teleport(best, 0);
          P.velocity.set(0, 0, 0);
          const dx = e.center.x - P.eye.x, dy = e.center.y + 0.15 - P.eye.y, dz = e.center.z - P.eye.z;
          P.yaw = Math.atan2(-dx, -dz);
          P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
          ctx.weapons.refillMagazines?.();
          ctx.input.simulate('fire', true);
          return e.uid;
        }, { d, target });
        await h.sleep(gun === 'harrow' ? 220 : 120);
        await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
        await h.sleep(gun === 'harrow' ? 250 : 120);
      }
      await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
      await h.sleep(800);
      results[phase] = await page.evaluate(phase => {
        const { L } = window.__pg;
        const f = a => a.filter(x => x.phase === phase);
        const hits = f(L.hits), pained = f(L.pained), asked = f(L.asked), started = f(L.started), refused = f(L.refused), shots = f(L.shots);
        const mean = a => (a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(4) : null);
        const db = x => (x ? +(20 * Math.log10(x)).toFixed(1) : null);
        const shot = mean(shots.map(s => s.loud));
        const grunt = mean(started.map(s => s.loud));
        return {
          hits: hits.length, kills: hits.filter(x => x.killed).length, blocked: hits.filter(x => x.blocked).length,
          pained: pained.length, asked: asked.length, started: started.length,
          refused: refused.map(r => r.why), askedDist: asked.map(a => a.dist),
          gruntLoud: grunt, shotLoud: shot, gruntUnderShotDb: grunt && shot ? +(db(grunt) - db(shot)).toFixed(1) : null,
          voicesActive: mean(started.map(s => s.active)), nospot: L.nospot ?? 0,
          // Each man's first painful hit in this phase: did he cry out?
          firstHit: (() => { const seen = new Map(); for (const p of pained) if (!seen.has(p.uid)) seen.set(p.uid, p.t);
            let cried = 0; for (const [uid, t0] of seen) if (f(L.cried).some(c => c.uid === uid && Math.abs(c.t - t0) < 0.05)) cried++;
            return { men: seen.size, cried }; })(),
          share: (() => {
            // Non-lethal hits from the player's gun that got through (no plate, not killing, not a guess that kills).
            const nl = pained.filter(p => p.source === window.__gun && !p.killed && !p.killSoon && !p.doomed && !p.sure && !p.blocked && p.dealt > 0);
            const floor = (shot ?? 0.28) * Math.pow(10, -10 / 20);
            const heard = started.filter(s => s.uid >= 0 && s.loud >= floor);
            const anyStart = started.filter(s => s.uid >= 0);
            const perHit = nl.filter(h => heard.some(s => s.uid === h.uid && Math.abs(s.t - h.t) < 0.05)).length;
            const perHitAny = nl.filter(h => anyStart.some(s => s.uid === h.uid && Math.abs(s.t - h.t) < 0.05)).length;
            // A moment: a man's first such hit after 0.9 s without one (the gap rule allows one grunt a moment).
            const moments = []; const lastM = new Map();
            for (const h of nl) { const l = lastM.get(h.uid); if (l === undefined || h.t - l >= 0.9) { moments.push(h); lastM.set(h.uid, h.t); } }
            const momentsHeard = moments.filter(m => heard.some(s => s.uid === m.uid && s.t >= m.t - 0.05 && s.t < m.t + 0.9)).length;
            return { nonLethalHits: nl.length, startedAudible: perHit, startedAny: perHitAny, moments: moments.length, momentsHeard };
          })(),
          drops: f(L.drop).reduce((m, x) => ((m[x.why] = (m[x.why] ?? 0) + 1), m), {}),
        };
      }, phase);
      console.log(phase, JSON.stringify(results[phase]));
    }
  }
  const stats = await page.evaluate(() => window.__op2.ctx.audio.stats?.());
  const raw = await page.evaluate(() => window.__pg.L);
  writeFileSync(join(h.outDir ?? '.', 'fight.json'), JSON.stringify({ results, stats, raw }, null, 1));
  return { results, stats: { played: stats?.played, culled: stats?.culled, thinnedQuiet: stats?.thinnedQuiet, thinnedRepeat: stats?.thinnedRepeat, droppedFamily: stats?.droppedFamily, droppedBudget: stats?.droppedBudget, missed: stats?.missed } };
}
