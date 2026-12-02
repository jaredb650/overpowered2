// Squad chatter 2, stage 5 (docs/proposals/squad-chatter-2.md) in a real run: the wave briefing as the first squad comes in, then
// a lull, two men making small talk, and one of them killed mid-sentence, with his friend's reaction in place of "Man down".
// The F4 readout (each line's row and why it won) is on screen.
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" --script tools/scripts/chatter56.mjs \
//     --wait 0 --timeout 400 --dpr 2 --w 1440 --h 900 --out tools/out/chatter2/stage56/proof.png
//
// Phases (the player cannot be hurt):
//   brief    the log starts before wave 1; the first squad's briefing on the net ("Command says one man." -> "One?" -> ...).
//   lull     from the first frame the player has the Ghost powerup (so the Commander's fix cannot find him and the squads are
//            not sent at him), stands still, never fires, and the men are kept from seeing him (their notice is zeroed each
//            frame: the Outpost's eyes do not read the player's cloak), so after 20 quiet seconds a squad that has never seen
//            him may chat. Nothing else is touched: the chance, the gaps, the casting and the lines are the game's.
//   cut      the moment the second line of the chat is in the air, its speaker is shot dead (a real 400-damage head hit
//            through EnemyManager.applyDamage): his words stop mid-word (`comms:cut`) and the other man reacts.
// Writes chatter56.json (every line: time, kind, text, speaker, row id, why; and the cuts) next to --out.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function chatter56(page, h) {
  const out = h.outDir;
  const started = Date.now();
  // Hook the feed as early as the game allows, so wave 1's briefing is in the log.
  while (Date.now() - started < 60000) {
    const ok = await page.evaluate(() => !!window.__op2?.ctx?.events);
    if (ok) break;
    await h.sleep(200);
  }
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
    const log = [];
    const cuts = [];
    const t = () => +ctx.time.elapsed.toFixed(2);
    ctx.events.on('comms:line', l => log.push({ t: t(), kind: l.kind, text: l.text, speaker: l.speaker, uid: l.enemy?.uid ?? -1, row: RULES[l.row]?.id ?? null, why: l.why, radio: !!RULES[l.row]?.radio }));
    ctx.events.on('comms:cut', c => cuts.push({ t: t(), uid: c.enemy?.uid ?? -1, at: c.at }));
    window.__c56 = { ctx, log, cuts, blind: false };
    // The Ghost powerup, from the start: the Commander's fix cannot find him, so the squads are not sent at him.
    const prog = ctx.progression;
    const isActive = prog.isActive?.bind(prog);
    prog.isActive = id => (window.__c56.blind && id === 'ghost') || (isActive ? isActive(id) : false);
    const tick = () => {
      if (window.__c56.blind) {
        for (const s of ctx.enemies.outpost?.soldiers ?? []) {
          s.notice = 0;
          s.sees = false;
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__c56.blind = true;
  });
  while (Date.now() - started < 90000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing')) break;
    await h.sleep(500);
  }
  await page.evaluate(() => {
    const p = window.__op2.ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    window.__c56.blind = true;
  });
  await page.keyboard.press('F4');

  // ---------------------------------------------------------------- brief
  let briefShot = false;
  for (let i = 0; i < 60 && !briefShot; i++) {
    await h.sleep(500);
    const n = await page.evaluate(() => window.__c56.log.filter(l => l.kind.startsWith('waveBrief')).length);
    if (n >= 3) {
      await h.sleep(600);
      await h.shot('brief');
      briefShot = true;
    }
  }

  // ---------------------------------------------------------------- lull, then cut
  let cut = null;
  const lullFrom = Date.now();
  while (!cut && Date.now() - lullFrom < 240000) {
    await h.sleep(100);
    cut = await page.evaluate(() => {
      const { ctx, log } = window.__c56;
      const talk = log.filter(l => l.kind.startsWith('smallTalk') && l.kind !== 'smallTalkCut');
      if (talk.length < 2) return null;
      const last = talk[talk.length - 1];
      // The second line, still in the air (said under half a second ago): shoot its speaker.
      if (+ctx.time.elapsed.toFixed(2) - last.t > 0.5) return null;
      const e = ctx.enemies.alive.find(x => x.uid === last.uid);
      if (!e) return null;
      window.__c56.blind = true;
      const at = e.center ?? e.position;
      ctx.enemies.applyDamage(e, { amount: 400, source: 'smg', type: 'bullet', region: 'head', point: at.clone(), dir: { x: 0, y: 0, z: 1 } });
      return { victim: last.uid, line: last.text, at: last.t };
    });
  }
  if (cut) {
    await h.sleep(900);
    await h.shot('cut');
    await h.sleep(2500);
    await h.shot('after');
  }
  const result = await page.evaluate(() => ({ log: window.__c56.log, cuts: window.__c56.cuts, stats: { quiet: window.__op2.ctx.enemies.outpost.comms.talk.quiet.stats, arrivals: window.__op2.ctx.enemies.outpost.comms.talk.arrivals.stats } }));
  writeFileSync(join(out, 'chatter56.json'), JSON.stringify({ cut, ...result }, null, 1));
  const brief = result.log.filter(l => l.kind.startsWith('waveBrief')).map(l => `${l.t}  ${l.kind}  ${l.speaker}: ${l.text}  [${l.row}]`);
  const chat = result.log.filter(l => l.kind.startsWith('smallTalk')).map(l => `${l.t}  ${l.kind}  ${l.speaker}: ${l.text}  [${l.row}]`);
  const cutLines = result.cuts.map(c => `${c.t}  cut uid ${c.uid} at char ${c.at}`);
  writeFileSync(join(out, 'chatter56.txt'), ['BRIEFING', ...brief, '', 'SMALL TALK', ...chat, '', 'CUTS', ...cutLines, '', `victim: ${JSON.stringify(cut)}`, `stats: ${JSON.stringify(result.stats)}`].join('\n'));
  return { brief: brief.length, chat: chat.length, cut: !!cut };
}
