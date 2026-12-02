// Co-op: squad chatter 2, stages 3 and 4 (docs/proposals/squad-chatter-2.md, parts C and D). A guest's gear is noticed by the
// host's men: the host learns what a guest holds from the guest's own `held` word (weapons/watch.ts Watcher.holding), and its
// men see the guest they are after (Enemy.quarry). The guest stands in front of a squad with a shovel, the host far off with a
// plain gun; the host's men must say the shovel's first sighting, and the guest must get every new-row line the host said (same
// row, words, man and order), as for any row.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-chatter34.mjs --wait 0 --timeout 400 --out tools/out/<you>/coop-chatter34.png
//   (or through coop-all.mjs: --only chatter34)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'chatter34';
/** Rows before stages 3 and 4 of squad chatter 2: theirs are appended after these. */
const BASE_ROWS = 1409;

async function listen() {
  const { ctx } = window.__op2;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [] };
  ctx.events.on('comms:line', l => {
    if (l.row === undefined || l.row < 0) return;
    const r = RULES[l.row];
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy?.uid ?? 0, kind: l.kind, row: l.row, id: r?.id ?? null, criteria: r?.criteria ?? null, text: l.text });
  });
  window.__c34 = log;
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players: 2, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await live(party, { enemies: 4 });
    const { guest } = party;
    for (const page of party.pages) {
      await page.evaluate(() => {
        const { ctx } = window.__op2;
        ctx.player.modifiers.invulnerable = true;
        ctx.player.maxHealth = ctx.player.health = 1e6;
      });
      await page.evaluate(listen);
    }
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.update = () => {};
      // A quiet fight: no grenades, so a frag call does not cut the conversation.
      const disarm = () => { for (const s of ctx.enemies.outpost.soldiers) { s.grenades = 0; s.flashes = 0; } };
      disarm();
      window.__c34disarm = setInterval(disarm, 500);
    });
    progress('guest takes the shovel');
    await guest.evaluate(() => {
      const w = window.__op2.ctx.weapons;
      w.give('shovel');
      w.switchTo('shovel');
    });
    await sleep(1500);
    const held = await host.evaluate(() => [...window.__op2.ctx.coop.remotes.values()].map(r => ({ held: r.watcher.held, holding: r.watcher.holding })));
    check(held.some(r => r.held && r.holding === 'shovel'), 'The host knows the guest is holding the shovel (Watcher.holding)', { held });
    progress('stand the guest before a squad');
    let stood = null;
    for (let i = 0; i < 6 && !stood; i++) {
      stood = await host.evaluate(i => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const squads = o.squads.filter(q => q.members.filter(m => m.fighting && m.e.alive).length >= 2);
        if (!squads.length) return null;
        const q = squads[i % squads.length];
        const s = q.members.find(m => m.fighting && m.e.alive);
        const V = ctx.player.position.constructor;
        const fwd = new V(Math.sin(s.e.yaw), 0, Math.cos(s.e.yaw));
        const spot = new V();
        if (!ctx.world.nav.nearest(s.e.position.clone().addScaledVector(fwd, 13), 6, spot)) return null;
        // The host well away on the other side, out of the men's way.
        const far = new V();
        if (!ctx.world.nav.nearest(s.e.position.clone().addScaledVector(fwd, -70), 25, far)) far.copy(s.e.position).addScaledVector(fwd, -70);
        ctx.player.teleport(far, 0);
        return { squad: q.name, spot: [spot.x, spot.y + 0.1, spot.z], face: Math.atan2(-(s.e.position.x - spot.x), -(s.e.position.z - spot.z)) };
      }, i);
      if (!stood) await sleep(1000);
    }
    check(stood !== null, 'Found a squad to stand the guest before', { stood });
    await guest.evaluate(s => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(...s.spot), s.face); }, stood);
    let noticed = null;
    for (let i = 0; i < 50 && !noticed; i++) {
      await sleep(1000);
      noticed = await host.evaluate(() => window.__c34.lines.find(l => (l.kind === 'notice' || l.kind === 'radioNotice' || l.kind === 'gearSwitch') && l.criteria?.shovel) ?? null);
      // Keep the guest in their view.
      if (!noticed && i % 12 === 11) await guest.evaluate(s => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(...s.spot), s.face); }, stood);
    }
    if (noticed) await shot(guest, 'guest-noticed').catch(() => {});
    await sleep(9000);
    const logs = { host: await host.evaluate(() => window.__c34), guest: await guest.evaluate(() => window.__c34) };
    const knows = await host.evaluate(() => window.__op2.ctx.enemies.outpost.comms.talk.notice.knows('shovel'));
    const hostOwn = await host.evaluate(() => window.__op2.ctx.weapons.current);
    out.logs = logs;
    const fresh = l => l.row >= BASE_ROWS;
    const said = logs.host.lines.filter(fresh);
    const heard = logs.guest.lines.filter(fresh);
    const key = l => `${l.uid}|${l.id}|${l.text}`;
    const guestKeys = heard.map(key);
    const missing = said.filter(l => !guestKeys.includes(key(l)));
    const order = said.map(key).filter(k => guestKeys.includes(k));
    const guestOrder = guestKeys.filter(k => order.includes(k));
    out.summary = { hostOwn, noticed, knows, hostNew: said.length, guestNew: heard.length, missing: missing.length, kinds: said.map(l => `${l.kind}:${l.text}`) };
    check(hostOwn !== 'shovel', `The host itself holds something else (${hostOwn})`, { hostOwn });
    check(!!noticed && knows, `The host's men notice the guest's shovel ("${noticed?.text ?? ''}")`, { noticed, knows });
    check(missing.length === 0, 'The guest gets every stage 3 and 4 line, the same row and words from the same man', { missing });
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
