// Squad chatter 2, stages 3 and 4 (docs/proposals/squad-chatter-2.md, parts C and D) in a real run: the men notice the sword,
// then its glow (the correction), then the howitzer (and its "...Amend that." once it goes off), then react to a call-in, with
// the F4 readout (each line's row and why it won) on screen.
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" --script tools/scripts/chatter34.mjs \
//     --wait 0 --timeout 400 --dpr 2 --w 1440 --h 900 --out tools/out/chatter2/stage34/proof.png
//
// Phases (the player cannot be hurt, and never fires at the men):
//   sword      the sword with the energy blade, standing in view of a squad 14 m off: the first sighting conversation, then
//              (after the 25 s gap between light conversations) "Correction: the sword is glowing."
//   howitzer   the howitzer in hand: "He's swapped to artillery!" -> the question -> the answer; then a shot into the sky and
//              the last word that waited for it
//   callin     the sentry dropped in front of the squad (its key, then a click): the shouted reaction near where it lands
// Writes chatter34.json (every line: time, kind, text, speaker, row id, why) and chatter34.txt next to --out.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NOTICE = ['notice', 'noticeAsk', 'noticeAnswer', 'noticeAfter', 'gearSwitch', 'gearBack', 'radioNotice', 'radioNoticeReply', 'radioNoticeMore',
  'callinSeen', 'callinAsk', 'callinAnswer', 'callinRadio', 'callinRadioReply', 'deathSeen', 'deathSeenReply', 'hazardWarn', 'contact', 'hereHeIs'];

export default async function chatter34(page, h) {
  const started = Date.now();
  while (Date.now() - started < 100000) {
    await page.evaluate(() => { const g = window.__op2?.game; if (g?.state === 'paused') g.setState('playing'); });
    if (await page.evaluate(() => window.__op2?.game?.state === 'playing' && (window.__op2.ctx.enemies.outpost?.soldiers.length ?? 0) >= 6)) break;
    await h.sleep(1000);
  }
  await h.sleep(3000);
  await page.evaluate(async () => {
    const { ctx } = window.__op2;
    const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    const log = [];
    const t = () => +ctx.time.elapsed.toFixed(2);
    ctx.events.on('comms:line', l => {
      const r = RULES[l.row];
      log.push({ t: t(), kind: l.kind, text: l.text, speaker: l.speaker, row: r?.id ?? null, criteria: r?.criteria ?? null, personality: r?.personality ?? null, why: l.why });
    });
    const used = [];
    ctx.events.on('callin:used', c => used.push({ t: t(), id: c.id, at: c.position.toArray().map(n => +n.toFixed(1)) }));
    const kills = [];
    ctx.events.on('enemy:killed', k => kills.push({ t: t(), source: k.damage?.source ?? null }));
    window.__c34 = { ctx, log, used, kills, RULES };
    // A quieter fight: no grenades, so the men's own "Frag out!" (urgent) does not cut every conversation. Re-armed men too.
    const disarm = () => { for (const s of ctx.enemies.outpost.soldiers) { s.grenades = 0; s.flashes = 0; } };
    disarm();
    window.__c34.disarm = setInterval(disarm, 500);
  });
  await page.keyboard.press('F4');

  /** Stands the player `dist` m in front of the best-placed man of the fullest squad, facing him. */
  const standBefore = (dist) => page.evaluate(dist => {
    const { ctx } = window.__c34;
    const o = ctx.enemies.outpost;
    const p = ctx.player;
    let squad = null;
    for (const q of o.squads) if (q.members.filter(m => m.fighting && m.e.alive).length >= 3 && (!squad || q.fighters() > squad.fighters())) squad = q;
    if (!squad) return { ok: false };
    const V = p.position.constructor;
    const men = squad.members.filter(m => m.fighting && m.e.alive);
    const s = men[0];
    const fwd = new V(Math.sin(s.e.yaw), 0, Math.cos(s.e.yaw));
    const want = s.e.position.clone().addScaledVector(fwd, dist);
    const spot = new V();
    if (!ctx.world.nav.nearest(want, 6, spot)) spot.copy(want);
    spot.y += 0.1;
    p.teleport(spot, Math.atan2(-(s.e.position.x - spot.x), -(s.e.position.z - spot.z)));
    window.__c34.squad = squad.name;
    return { ok: true, squad: squad.name, men: men.length, dist: +spot.distanceTo(s.e.position).toFixed(1) };
  }, dist);

  const lines = (from, kinds = NOTICE) => page.evaluate(([from, kinds]) => window.__c34.log.slice(from).filter(l => kinds.includes(l.kind)), [from, kinds]);
  const mark = () => page.evaluate(() => window.__c34.log.length);
  let shots = 0;
  /** Waits until `done(lines)` or the time is up, a screenshot at each new noticing line. */
  const watch = async (tag, from, ms, done) => {
    const end = Date.now() + ms;
    let seen = 0;
    while (Date.now() < end) {
      const got = await lines(from);
      if (got.length > seen) {
        seen = got.length;
        await h.sleep(300);
        await h.shot(`${tag}-${++shots}-${got.at(-1).kind}`);
      }
      if (done(got)) return got;
      await h.sleep(250);
      // Keep him in view of the squad.
      if (seen === 0 && Date.now() % 9000 < 260) await standBefore(14);
    }
    return lines(from);
  };

  // ---------------------------------------------------------------- the sword, then its glow
  const swordAt = await mark();
  await page.evaluate(() => {
    const w = window.__c34.ctx.weapons;
    w.give('sword');
    w.grantMod('swordEnergy');
    w.fitMod('swordEnergy', true);
    w.switchTo('sword');
  });
  await h.sleep(600);
  const swordStand = await standBefore(14);
  const crit = (l, k) => !!l.criteria && l.criteria[k] === true;
  const sword = await watch('sword', swordAt, 110000, got => got.some(l => l.kind === 'notice' && crit(l, 'energyBlade')) && got.filter(l => crit(l, 'energyBlade')).length >= 2);
  await h.sleep(2500);

  // ---------------------------------------------------------------- the howitzer, and the shot it waits for
  const howAt = await mark();
  await page.evaluate(() => {
    const w = window.__c34.ctx.weapons;
    w.give('howitzer');
    w.switchTo('howitzer');
    w.refillMagazines?.();
  });
  await h.sleep(800);
  await standBefore(16);
  let fired = false;
  let swAt;
  let firedAt = 0;
  const how = await watch('howitzer', howAt, 80000, got => {
    const sw = got.find(l => (l.kind === 'gearSwitch' || l.kind === 'notice') && crit(l, 'howitzer'));
    const answered = got.some(l => l.kind === 'noticeAnswer' && crit(l, 'howitzer'));
    if (sw && swAt === undefined) swAt = Date.now();
    if (!fired && sw && (answered || Date.now() - swAt > 20000)) {
      fired = true;
      firedAt = Date.now();
      page.evaluate(async () => {
        const { ctx } = window.__c34;
        // Turned away from the men and up: the shell lands far off.
        ctx.player.yaw += Math.PI;
        ctx.player.pitch = 0.45;
        ctx.input.simulate('fire', true);
        await new Promise(r => setTimeout(r, 250));
        ctx.input.simulate('fire', false);
      });
    }
    return got.some(l => l.kind === 'noticeAfter') || (fired && Date.now() - firedAt > 15000);
  });
  await h.sleep(2500);

  // ---------------------------------------------------------------- a call-in on the squad
  const callAt = await mark();
  await page.evaluate(() => { window.__c34.ctx.player.pitch = -0.1; });
  await standBefore(16);
  await standBefore(30);
  // The real call-in: granted, aimed at the squad with its key, confirmed with a click (as callins-live.mjs does).
  const aim = await page.evaluate(() => {
    const { ctx } = window.__c34;
    const o = ctx.enemies.outpost;
    const q = o.squads.find(x => x.name === window.__c34.squad) ?? o.squads[0];
    const at = (q.members.find(m => m.fighting) ?? q.members[0]).e.position.clone();
    const p = ctx.player;
    const dx = at.x - p.position.x, dz = at.z - p.position.z;
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = -Math.atan2(p.eye.y - at.y, Math.hypot(dx, dz));
    ctx.progression.grantCallIn('sentry');
    return at.toArray().map(n => +n.toFixed(1));
  });
  await h.sleep(500);
  await h.press('KeyI'); // the sentry's key
  await h.sleep(700);
  // Only with the call-in's marker up: a click otherwise would fire the gun in hand at the men.
  const targeting = await page.evaluate(() => !!window.__op2.ctx.progression.targeting);
  if (targeting) await h.click();
  await h.sleep(1500);
  const call = await page.evaluate(at => {
    const { ctx, used } = window.__c34;
    const real = used.length > 0;
    // The event alone if this build would not take the order (no target under the crosshair): the lines are the proof here.
    if (!real) ctx.events.emit('callin:used', { id: 'sentry', position: new ctx.player.position.constructor(...at) });
    return { real, at, used: used.slice() };
  }, aim);
  call.targeting = targeting;
  const callLines = await watch('callin', callAt, 25000, got => got.some(l => l.kind === 'callinAnswer') || got.filter(l => l.kind.startsWith('callin')).length >= 3);
  await h.sleep(1500);

  const log = await page.evaluate(() => window.__c34.log);
  const talk = await page.evaluate(() => {
    const t = window.__c34.ctx.enemies.outpost.comms.talk;
    return { opened: t.opened.slice(-30), log: t.log.slice(-40), kills: window.__c34.kills, known: [...t.notice.known] };
  });
  const fmt = l => `  ${l.t.toFixed(2).padStart(7)}  ${l.kind.padEnd(16)} ${(l.speaker ?? '').padEnd(24)} ${l.text}   [${l.row}${l.personality ? `, ${l.personality}` : ''}]`;
  const keep = l => l.kind !== 'contact' && l.kind !== 'contactReport' && l.kind !== 'copy';
  const txt = [
    `sword: stood ${JSON.stringify(swordStand)}`,
    ...sword.filter(keep).map(fmt),
    '',
    `howitzer: fired ${fired}`,
    ...how.filter(keep).map(fmt),
    '',
    `call-in: ${JSON.stringify(call)}`,
    ...callLines.filter(keep).map(fmt),
  ].join('\n');
  writeFileSync(join(h.outDir, 'chatter34.json'), JSON.stringify({ swordStand, call, fired, log, talk }, null, 1));
  writeFileSync(join(h.outDir, 'chatter34.txt'), txt + '\n');
  return {
    sword: sword.filter(keep).map(l => l.kind),
    glow: sword.some(l => l.kind === 'notice' && l.criteria?.energyBlade),
    howitzer: how.filter(keep).map(l => l.kind),
    callin: callLines.filter(keep).map(l => l.kind),
    real: call.real,
  };
}
