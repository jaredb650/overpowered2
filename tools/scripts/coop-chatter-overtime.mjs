// Co-op: Endless Humans Overtime's rows (lines.json 3198 on, piece 1D) reach a guest by index, like every chatter row. On the host:
// General Whitcombe's order to a squad on the net (his own voice, `gwhit`, with the squad's callsign), a troop arriving (a synthetic
// `overtime:troop` on a real man: the General's order to it, then that man's answer), and two trooper rows (a troop's near line, the
// fear of the General). The guest must hear every one: same row, same words, same man, same voice, in the same order, with its clip.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-chatter-overtime.mjs --wait 0 --timeout 400 --out tools/out/<you>/coop-chatter-overtime.png
//   (or through coop-all.mjs: --only chatter-overtime)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'chatter-overtime';
/** The Overtime rows start here (after chatter-fire's). */
const BASE_ROWS = 3198;

async function listen() {
  const { ctx } = window.__op2;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [] };
  ctx.events.on('comms:line', l => {
    if (l.row === undefined || l.row < 0) return;
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy?.uid ?? 0, kind: l.kind, row: l.row, id: RULES[l.row]?.id ?? null, text: l.text, voice: l.voice, clip: l.clip ?? null });
  });
  window.__ot = log;
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress } = kit(outDir, prefix, out, sleep);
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
    }
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.update = () => {};
      // No grenades/flashes during the proof so urgent frag/flash calls do not starve idle Overtime lines.
      for (const s of ctx.enemies.outpost.soldiers) { s.grenades = 0; s.flashes = 0; }
    });
    for (const page of party.pages) await page.evaluate(listen);
    // Each line, retried while the net or the squad is busy (up to 15 tries, 2 s apart), then a pause for it to be said.
    const steps = [
      ['order', () => {
        const o = window.__op2.ctx.enemies.outpost;
        const q = o.squads.find(s => s.members.some(m => m.fighting && m.e.alive));
        return !!q && o.overtimeNet.order(q.name, 'flank') > 0;
      }],
      ['arrival', () => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const m = o.soldiers.find(s => s.fighting && s.e.alive && o.comms.canSay('otAuthReply', s));
        if (!m) return false;
        ctx.events.emit('overtime:troop', { troop: 'flameTrooper', id: m.e.uid, state: 'arrived' });
        return true;
      }],
      ['near', () => {
        const o = window.__op2.ctx.enemies.outpost;
        if (window.__ot.lines.some(l => l.kind === 'otTroopNear')) return true;
        if (!o.comms.hasPending('otTroopNear')) o.overtimeNet.voice.trooper('otTroopNear', { any: true }, { flameTrooper: true, near: true });
        return window.__ot.lines.some(l => l.kind === 'otTroopNear');
      }],
      ['fear', () => {
        const o = window.__op2.ctx.enemies.outpost;
        if (window.__ot.lines.some(l => l.kind === 'otFear')) return true;
        if (!o.comms.hasPending('otFear')) o.overtimeNet.voice.trooper('otFear', { any: true }, { theatreHeard: true });
        return window.__ot.lines.some(l => l.kind === 'otFear');
      }],
    ];
    out.forced = {};
    for (const [what, fn] of steps) {
      progress(what);
      let ok = false;
      for (let tries = 0; tries < 40 && !ok; tries++) {
        ok = await host.evaluate(fn);
        if (!ok) await sleep(500);
      }
      out.forced[what] = ok;
      await sleep(what === 'arrival' ? 9000 : 5000);
    }
    await sleep(2000);
    const logs = { host: await host.evaluate(() => window.__ot), guest: await guest.evaluate(() => window.__ot) };
    out.logs = logs;
    const fresh = l => l.row >= BASE_ROWS;
    const said = logs.host.lines.filter(fresh);
    const heard = logs.guest.lines.filter(fresh);
    const key = l => `${l.uid}|${l.id}|${l.text}|${l.voice}`;
    const guestKeys = heard.map(key);
    const missing = said.filter(l => !guestKeys.includes(key(l)));
    const order = said.map(key).filter(k => guestKeys.includes(k));
    const guestOrder = guestKeys.filter(k => order.includes(k));
    out.summary = { hostNew: said.length, guestNew: heard.length, missing: missing.length, texts: said.map(l => `${l.kind}: ${l.text}`) };
    const kinds = new Set(said.map(l => l.kind));
    check(Object.values(out.forced).every(Boolean), 'Every line was made to happen on the host', out.forced);
    check(['otOrder', 'otAuthOrder', 'otAuthReply', 'otTroopNear', 'otFear'].every(k => kinds.has(k)), `The host's net says them (${out.summary.texts.join(' | ')})`, { said });
    check(said.filter(l => l.kind === 'otOrder' || l.kind === 'otAuthOrder').every(l => l.voice === 14), 'The General speaks in his own voice (gwhit)', { said });
    check(missing.length === 0, 'The guest gets every Overtime line, the same row, words and voice from the same man', { missing });
    check(JSON.stringify(order) === JSON.stringify(guestOrder), 'In the same order', { order, guestOrder });
    // The host's own clip names (the guest's player looks the row up the same way), on the guest's clip list too.
    const clips = said.map(l => l.clip);
    const guestHas = await guest.evaluate(async list => {
      const { VOICED } = await import('/src/enemies/outpost/chatter/voices.ts');
      return list.map(c => !!c && VOICED.clips.has(c));
    }, clips);
    check(said.length > 0 && guestHas.every(Boolean), 'Every Overtime line has its clip, on the guest\'s clip list too', { clips, guestHas });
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
