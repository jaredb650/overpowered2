// Co-op: squad chatter 2 (docs/proposals/squad-chatter-2.md) on a guest's screen. The host decides every line; a conversation's
// lines are ordinary rows appended to lines.json, so they reach the guest by the chatter path that carries every row
// (net/world/chatter.ts sends the row's index), and the guest rebuilds the same words from its own copy. Endless Humans: one of
// the host's soldiers is put on the floor (as bleeding out does it) for the rescue conversation, then a helmet is shot for a
// dazed helmet line; both screens log every line; the guest must have every new-row line the host said, same row, same words,
// same man, in the same order.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-chatter2.mjs --wait 0 --timeout 400 --out tools/out/<you>/coop-chatter2.png
//   (or through coop-all.mjs: --only chatter)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'chatter2';
/** Rows before squad chatter 2: the new ones are appended after these. */
const BASE_ROWS = 1062;

async function listen() {
  const { ctx } = window.__op2;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [] };
  ctx.events.on('comms:line', l => {
    if (l.row === undefined || l.row < 0) return;
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy?.uid ?? 0, kind: l.kind, row: l.row, id: RULES[l.row]?.id ?? null, text: l.text });
  });
  window.__c2 = log;
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players: 2, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await live(party, { enemies: 4 });
    const { guest } = party;
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.update = () => {};
      ctx.player.modifiers.invulnerable = true;
      ctx.player.maxHealth = ctx.player.health = 1e6;
    });
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = true;
      ctx.player.maxHealth = ctx.player.health = 1e6;
    });
    for (const page of party.pages) await page.evaluate(listen);
    progress('rescue');
    const down = await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      let squad = null;
      for (const q of o.squads) if (q.members.filter(m => m.fighting && m.e.alive).length >= 2 && (!squad || q.members.length > squad.members.length)) squad = q;
      if (!squad) return null;
      const patient = squad.members.find(m => m !== squad.leader && m.fighting) ?? squad.members[0];
      const V = ctx.player.position.constructor;
      const away = ctx.player.position.clone().sub(patient.e.position).setY(0);
      if (away.lengthSq() < 0.01) away.set(0, 0, 1);
      const stand = patient.e.position.clone().add(away.normalize().multiplyScalar(25));
      stand.y = patient.e.position.y + 0.1;
      ctx.player.teleport(stand, Math.atan2(-(patient.e.position.x - stand.x), -(patient.e.position.z - stand.z)));
      patient.injuries.bleedsOutAt = Infinity;
      o.wounds.bledOut(patient, patient.injuries);
      patient.injuries.bleedsOutAt = o.w.now + 60;
      patient.calledAt = o.w.now;
      return { uid: patient.e.uid, stand: stand.toArray() };
    });
    check(down !== null, 'The host has a squad to rescue a man from', { down });
    // The guest stands next to the host, so the shouted lines are in its earshot too.
    await guest.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(p[0] + 1.5, p[1], p[2]), 0); }, down.stand);
    await sleep(30000);
    progress('helmet');
    for (let i = 0; i < 8; i++) {
      const done = await host.evaluate(i => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const V = ctx.player.position.constructor;
        if (window.__c2.lines.some(l => l.kind === 'helmetHeld' || l.kind === 'helmetGone')) return true;
        const men = o.soldiers.filter(s => s.fighting && s.e.alive && s.e.plates.some(p => p.hp > 0 && p.spec.regions.includes('head')) && !s.injuries.concussed(o.w.now));
        if (!men.length) return true;
        const e = men[i % men.length].e;
        const head = e.char.bones?.[4]?.localToWorld(new V(0, 0.1, 0)) ?? new V(e.position.x, e.position.y + 1.72, e.position.z);
        const from = head.clone().addScaledVector(new V(Math.sin(e.yaw), 0, Math.cos(e.yaw)), 6);
        ctx.combat.fireRay(from, head.clone().sub(from).normalize(), { damage: 9, source: 'pistol', team: 'player', maxDistance: 12 });
        return false;
      }, i);
      if (done) break;
      await sleep(1500);
    }
    await sleep(3000);
    const logs = { host: await host.evaluate(() => window.__c2), guest: await guest.evaluate(() => window.__c2) };
    out.logs = logs;
    const fresh = l => l.row >= BASE_ROWS;
    const said = logs.host.lines.filter(fresh);
    const heard = logs.guest.lines.filter(fresh);
    const key = l => `${l.uid}|${l.id}|${l.text}`;
    const guestKeys = heard.map(key);
    const missing = said.filter(l => !guestKeys.includes(key(l)));
    // The order the guest heard them in is the host's.
    const order = said.map(key).filter(k => guestKeys.includes(k));
    const guestOrder = guestKeys.filter(k => order.includes(k));
    out.summary = { hostNew: said.length, guestNew: heard.length, missing: missing.length, kinds: said.map(l => l.kind) };
    check(said.some(l => ['rescueReply', 'rescueBait', 'escortGo', 'dragStart', 'treating', 'revived', 'thanks', 'cantStandLie', 'dontLie'].includes(l.kind)),
      `The host's men hold a rescue conversation in new rows (${said.map(l => l.kind).join(', ')})`, { said });
    check(missing.length === 0, 'The guest gets every new-row line, the same row and words from the same man', { missing });
    check(JSON.stringify(order) === JSON.stringify(guestOrder), 'In the same order', { order, guestOrder });
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/${prefix}-evidence.json`, JSON.stringify(out, null, 2));
    for (const g of party?.guests ?? []) await g.close().catch(() => {});
  }
}
