// Squad chatter 2, stages 1 and 2 (docs/proposals/squad-chatter-2.md) in a real run: a rescue conversation played by the game's
// own aid code, and a helmet hit that brings a dazed line, with the F4 readout (each line's row and why it won) on screen.
//
//   node tools/shot.mjs --port <yours> --url "/?map=killhouse&autostart=1&dev=1" --script tools/scripts/chatter2.mjs \
//     --wait 0 --timeout 300 --dpr 2 --w 1440 --h 900 --out tools/out/chatter2/proof.png
//
// Phases (the player cannot be hurt):
//   rescue   a man in a squad of three or more is put on the floor the way bleeding out does it (wounds `bledOut`), with the
//            player 25 m off; the Outpost sends a helper and the conversation runs: the call, his answer, the drag, the work,
//            back on his feet and the thanks (or patched but unable to stand). Screenshots at each line.
//   helmet   a light round fired at a helmeted man's head: the helmet stops it, his bell rings, and he says a helmet line
//            (dazed), never a plate line. Repeated on a few men until one is heard.
// Writes chatter2.json (every line: time, kind, text, speaker, row id, why) and chatter2.txt (the two sequences) next to --out.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function chatter2(page, h) {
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
    const { conditionOf } = await import('/src/enemies/outpost/chatter/condition.ts');
    const p = ctx.player;
    p.modifiers.invulnerable = true;
    p.maxHealth = p.health = 1e6;
    const log = [];
    const t = () => +ctx.time.elapsed.toFixed(2);
    ctx.events.on('comms:line', l => {
      const s = l.enemy ? window.__c2.soldierOf(l.enemy) : null;
      log.push({ t: t(), kind: l.kind, text: l.text, speaker: l.speaker, uid: l.enemy?.uid ?? -1, row: RULES[l.row]?.id ?? null, why: l.why,
        cond: s ? conditionOf(s, ctx.enemies.outpost.w.now) : null, emotion: RULES[l.row]?.emotion ?? null });
    });
    const { soldierOf } = await import('/src/enemies/outpost/soldier.ts');
    window.__c2 = { ctx, log, soldierOf, conditionOf, hits: [] };
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (enemy.uid !== window.__c2.helmetUid) return;
      window.__c2.hits.push({ t: t(), uid: enemy.uid, region: damage.region ?? null, source: damage.source, armour: result.armour ?? null, helmet: result.helmet ?? false, dealt: +result.dealt.toFixed(1), killed: result.killed });
    });
  });
  // The F4 readout: the last six lines and why their rows won.
  await page.keyboard.press('F4');

  // ---------------------------------------------------------------- rescue
  const rescue = await page.evaluate(() => {
    const { ctx, soldierOf } = window.__c2;
    const o = ctx.enemies.outpost;
    const p = ctx.player;
    // A squad of three or more, all on their feet; the patient is not the leader.
    let squad = null;
    for (const q of o.squads) if (q.members.filter(m => m.fighting && m.e.alive).length >= 3 && (!squad || q.members.length > squad.members.length)) squad = q;
    if (!squad) return { ok: false, why: 'no squad of three' };
    const men = squad.members.filter(m => m.fighting && m.e.alive);
    const patient = men.find(m => m !== squad.leader) ?? men[0];
    // Stand 25 m off, out of the way: no rescuer is sent while the player is within 5 m, and the player must not be bait-close.
    const V = p.position.constructor;
    const away = p.position.clone().sub(patient.e.position).setY(0);
    if (away.lengthSq() < 0.01) away.set(0, 0, 1);
    const stand = patient.e.position.clone().add(away.normalize().multiplyScalar(25));
    stand.y = patient.e.position.y + 0.1;
    p.teleport(stand, Math.atan2(-(patient.e.position.x - stand.x), -(patient.e.position.z - stand.z)));
    window.__c2.patient = patient.e.uid;
    window.__c2.squad = squad.name;
    window.__c2.rescueFrom = window.__c2.log.length;
    // Down the way bleeding out does it: on the floor, a clock running, a call for help.
    patient.injuries.bleedsOutAt = Infinity;
    o.wounds.bledOut(patient, patient.injuries);
    patient.injuries.bleedsOutAt = ctx.enemies.outpost.w.now + 60;
    patient.calledAt = ctx.enemies.outpost.w.now;
    return { ok: true, squad: squad.name, patient: patient.e.uid, men: men.length, dist: +p.position.distanceTo(patient.e.position).toFixed(1) };
  });
  let shots = 0;
  let seen = 0;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const st = await page.evaluate(() => {
      const { ctx, log, soldierOf } = window.__c2;
      const o = ctx.enemies.outpost;
      const patient = o.soldiers.find(s => s.e.uid === window.__c2.patient) ?? null;
      const lines = log.slice(window.__c2.rescueFrom).filter(l => ['medic', 'downed', 'rescue', 'rescueReply', 'rescueBait', 'escortGo', 'dragStart', 'dragYelp', 'treating', 'revived', 'thanks', 'cantStandLie', 'dontLie', 'rescuerKilled', 'patientDied'].includes(l.kind));
      return {
        n: lines.length, last: lines.at(-1)?.kind ?? null,
        done: lines.some(l => ['thanks', 'dontLie', 'rescuerKilled', 'patientDied'].includes(l.kind)),
        alive: !!patient, downed: patient?.downed ?? null, stage: patient?.rescuer?.aidStage ?? null,
      };
    });
    if (st.n > seen) {
      seen = st.n;
      await h.sleep(250);
      await h.shot(`rescue-${++shots}-${st.last}`);
    }
    if (st.done) break;
    await h.sleep(200);
  }
  await h.sleep(1500);

  // ---------------------------------------------------------------- helmet
  const helmet = { tries: 0, heard: null };
  for (let i = 0; i < 12 && !helmet.heard; i++) {
    helmet.tries++;
    const shot = await page.evaluate(i => {
      const { ctx } = window.__c2;
      const o = ctx.enemies.outpost;
      const p = ctx.player;
      const V = p.position.constructor;
      const isHelmet = pl => pl.hp > 0 && pl.spec.regions.includes('head');
      const men = o.soldiers.filter(s => s.fighting && s.e.alive && s.e.plates.some(isHelmet) && !s.injuries.concussed(o.w.now));
      if (men.length === 0) return { ok: false };
      const s = men[i % men.length];
      const e = s.e;
      // The crown of the head bone (4), where the helmet sits.
      const head = e.char.bones?.[4]?.localToWorld(new V(0, 0.1, 0)) ?? new V(e.position.x, e.position.y + 1.72, e.position.z);
      // From 6 m in front of his face, level, straight at the head.
      const fwd = new V(Math.sin(e.yaw), 0, Math.cos(e.yaw));
      const from = head.clone().addScaledVector(fwd, 6);
      const stand = from.clone();
      stand.y = e.position.y + 0.1;
      p.teleport(stand, Math.atan2(-(head.x - from.x), -(head.z - from.z)));
      window.__c2.helmetFrom = window.__c2.log.length;
      window.__c2.helmetUid = e.uid;
      const dir = head.clone().sub(from).normalize();
      ctx.combat.fireRay(from, dir, { damage: 9, source: 'pistol', team: 'player', maxDistance: 12 });
      return { ok: true, uid: e.uid, rung: s.injuries.ringingUntil > o.w.now };
    }, i);
    if (!shot.ok) break;
    await h.sleep(1200);
    helmet.heard = await page.evaluate(() => {
      const { log } = window.__c2;
      return log.slice(window.__c2.helmetFrom).find(l => l.uid === window.__c2.helmetUid && /^(helmet|plate|pierced)/.test(l.kind)) ?? null;
    });
    if (helmet.heard) await h.shot('helmet');
    else await h.sleep(800);
  }
  await h.sleep(600);
  const result = await page.evaluate(() => {
    const { log } = window.__c2;
    return { log, rescueLines: log.slice(window.__c2.rescueFrom), hits: window.__c2.hits };
  });
  const rescueSeq = result.rescueLines.filter(l => l.kind !== 'contact' && l.kind !== 'contactReport' && l.kind !== 'copy');
  const txt = [
    `rescue: ${JSON.stringify(rescue)}`,
    ...rescueSeq.map(l => `  ${l.t.toFixed(2).padStart(7)}  ${l.kind.padEnd(13)} ${String(l.cond).padEnd(8)} ${(l.speaker ?? '').padEnd(22)} ${l.text}   [${l.row}]`),
    '',
    `hits on the helmet targets: ${JSON.stringify(result.hits)}`,
    `helmet: ${helmet.tries} tries, heard: ${helmet.heard ? `${helmet.heard.kind} (${helmet.heard.cond}, ${helmet.heard.emotion}) "${helmet.heard.text}" [${helmet.heard.row}]` : 'nothing'}`,
  ].join('\n');
  writeFileSync(join(h.outDir, 'chatter2.json'), JSON.stringify({ rescue, helmet, hits: result.hits, log: result.log }, null, 1));
  writeFileSync(join(h.outDir, 'chatter2.txt'), txt + '\n');
  return { rescue, helmet: helmet.heard, lines: result.log.length, rescueKinds: rescueSeq.map(l => l.kind) };
}
