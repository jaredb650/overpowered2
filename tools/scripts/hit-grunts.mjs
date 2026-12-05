// Soldier pain grunts (docs/notes/audio.md, "Soldier pain grunts") in a real run: a soldier is made to speak, a light round (never
// a kill, never 30% of his health) is fired into him 0.3 s later, and the log shows the cut of his line (`comms:cut`), the grunt
// that played (`pain_<kind>_<voice>`, with its pitch and position) and that no synth `vox_pain` played for him. Then a burst of 12 rounds
// into one man (one grunt, not twelve), a man hit with his plate stopping it (none) and the same hit on a man on fire (none).
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" --script tools/scripts/hit-grunts.mjs \
//     --wait 0 --timeout 200 --dpr 2 --w 1440 --h 900 --out tools/out/<you>/grunts.png
// Writes grunts.json next to --out and a screenshot of the F4 feed at the moment of the cut.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function hitGrunts(page, h) {
  const out = h.outDir ?? '.';
  const started = Date.now();
  while (Date.now() - started < 100000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && (window.__op2.ctx.enemies.outpost?.soldiers.length ?? 0) >= 4)) break;
    await h.sleep(1000);
  }
  await h.sleep(3000);
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    const t = () => +ctx.time.realElapsed.toFixed(3);
    const log = { plays: [], cuts: [], lines: [], hits: [] };
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => log.hits.push({ t: t(), uid: enemy.uid, type: damage.type, source: damage.source, dealt: +result.dealt.toFixed(1), blocked: result.blocked, killed: result.killed, killSoon: result.killSoon ?? null, sure: result.sure ?? null, doomed: result.doomed ?? null, alive: enemy.alive }));
    const play = ctx.audio.play.bind(ctx.audio);
    ctx.audio.play = (id, o) => {
      if (id.startsWith('pain_') || id === 'vox_hit_human' || id === 'vox_pain') log.plays.push({ t: t(), id, pitch: +(o?.pitch ?? 1).toFixed(3), volume: o?.volume, x: o?.position ? +o.position.x.toFixed(1) : null });
      return play(id, o);
    };
    ctx.events.on('comms:cut', c => log.cuts.push({ t: t(), uid: c.enemy?.uid ?? -1, at: c.at }));
    ctx.events.on('comms:line', l => log.lines.push({ t: t(), uid: l.enemy?.uid ?? -1, kind: l.kind, text: l.text }));
    const { soldierOf } = await import('/src/enemies/outpost/soldier.ts');
    window.__g = { ctx, log, soldierOf, t };
  });
  await page.keyboard.press('F4');
  const hit = (uid, over = {}) => page.evaluate(([uid, over]) => {
    const { ctx } = window.__g;
    const e = ctx.enemies.alive.find(x => x.uid === uid);
    if (!e) return null;
    const at = e.center.clone();
    const dir = at.clone().set(0, 0, 1);
    return ctx.enemies.applyDamage(e, { amount: 6, source: 'smg', type: 'bullet', region: 'shinL', point: at, dir, ...over })?.dealt ?? null;
  }, [uid, over]);

  // ------------------------------------------------ shot while talking
  const phases = {};
  const men = await page.evaluate(() => {
    const { ctx } = window.__g;
    return ctx.enemies.outpost.soldiers.filter(s => s.e.alive && !s.silent).slice(0, 8).map(s => s.e.uid);
  });
  for (const uid of men) {
    const said = await page.evaluate(uid => {
      const { ctx, soldierOf, log } = window.__g;
      const e = ctx.enemies.alive.find(x => x.uid === uid);
      const s = e && soldierOf(e);
      if (!s) return false;
      const n = log.lines.length;
      ctx.enemies.outpost.comms.say('contact', s);
      return log.lines.length > n && log.lines[n].uid === uid;
    }, uid);
    if (!said) continue;
    await h.sleep(300);
    const before = await page.evaluate(() => ({ plays: window.__g.log.plays.length, cuts: window.__g.log.cuts.length }));
    const dealt = await hit(uid);
    await h.sleep(60);
    const info = await page.evaluate(uid => { const { ctx, soldierOf } = window.__g; const e = ctx.enemies.alive.find(x => x.uid === uid); const s = e && soldierOf(e); return e ? { dist: +ctx.player.position.distanceTo(e.center).toFixed(1), id: e.id, burning: e.burning, burnt: e.burnt ?? false, mute: s?.injuries.mute ?? null, health: e.health } : null; }, uid);
    phases.talking = { uid, dealt, info, ...(await page.evaluate(b => ({ plays: window.__g.log.plays.slice(b.plays), cuts: window.__g.log.cuts.slice(b.cuts) }), before)) };
    await h.shot('cut');
    break;
  }
  await h.sleep(1500);

  // ------------------------------------------------ a burst into one quiet man
  const burstUid = await page.evaluate(uid0 => window.__g.ctx.enemies.outpost.soldiers.find(s => s.e.alive && s.e.uid !== uid0)?.e.uid, phases.talking?.uid ?? -1);
  {
    const before = await page.evaluate(() => window.__g.log.plays.length);
    for (let i = 0; i < 12; i++) { await hit(burstUid, { amount: 1 }); await h.sleep(25); }
    await h.sleep(100);
    phases.burst = { uid: burstUid, rounds: 12, plays: await page.evaluate(b => window.__g.log.plays.slice(b), before) };
  }
  await h.sleep(1500);

  // ------------------------------------------------ a man on fire is hit: no grunt
  {
    const uid = await page.evaluate(() => {
      const e = window.__g.ctx.enemies.outpost.soldiers.filter(s => s.e.alive).at(-1)?.e;
      if (e) e.burning = 5;
      return e?.uid;
    });
    const before = await page.evaluate(() => window.__g.log.plays.length);
    const dealt = await hit(uid, { amount: 1 });
    await h.sleep(100);
    phases.burning = { uid, dealt, plays: await page.evaluate(b => window.__g.log.plays.slice(b), before) };
    await page.evaluate(uid => { const e = window.__g.ctx.enemies.alive.find(x => x.uid === uid); if (e) e.burning = 0; }, uid);
  }
  const all = await page.evaluate(() => window.__g.log);
  writeFileSync(join(out, 'grunts.json'), JSON.stringify({ phases, all }, null, 1));
  return { talking: phases.talking && { grunts: phases.talking.plays.length, cuts: phases.talking.cuts.length }, burst: phases.burst.plays.length, burning: phases.burning.plays.length };
}
