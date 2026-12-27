// Co-op: "talking to each other 2" (2026-12-04) on a guest's screen. The host decides every answer and third turn; they are
// ordinary rows appended to lines.json (2579 on), so they reach the guest by the chatter path that carries every row, and the
// guest rebuilds the same words (and the callsign in "Bravo copies. Moving.") and finds the same clip. Endless Humans: the host's
// men are made to call (a hit, a reload, a panic, a man dying, Command's fix) with the answers' rolls pinned; both screens log
// every line; the guest must have every new-row line the host said, same row, same words, same man, same order, with a clip;
// and no answer is in the voice of its call.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-chatter-talk2.mjs --wait 0 --timeout 400 --out tools/out/<you>/coop-chatter-talk2.png
//   (or through coop-all.mjs: --only chatter)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'chatter-talk2';
/** Rows before talking to each other 2: the new ones are appended after these. */
const BASE_ROWS = 2579;
const LAST_ANSWER = 2838;

async function listen() {
  const { ctx } = window.__op2;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [] };
  ctx.events.on('comms:line', l => {
    if (l.row === undefined || l.row < 0) return;
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy?.uid ?? 0, kind: l.kind, row: l.row, id: RULES[l.row]?.id ?? null, text: l.text, voice: l.voice, clip: l.clip ?? null });
  });
  window.__ct2 = log;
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
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    for (const page of party.pages) await page.evaluate(listen);
    // Both players beside the biggest squad, so the shouted answers are in both players' earshot.
    const at = await host.evaluate(() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      let squad = null;
      for (const q of o.squads) if (q.members.filter(m => m.fighting && m.e.alive).length >= 2 && (!squad || q.members.length > squad.members.length)) squad = q;
      if (!squad) return null;
      const m = squad.members.find(x => x.fighting) ?? squad.members[0];
      const stand = m.e.position.clone().add(new m.e.position.constructor(6, 0.1, 6));
      ctx.player.teleport(stand, 0);
      window.__ct2squad = squad;
      return stand.toArray();
    });
    check(at !== null, 'The host has a squad of two or more', { at });
    await guest.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(p[0] + 1.5, p[1], p[2]), 0); }, at);
    // Command's fix three times: the fight goes on round it, and a squad with something of its own to say may take the air first.
    const calls = [['hit'], ['reloading'], ['panic', 'panicked'], ['dying', 'mortal'], ['fix'], ['fix'], ['fix']];
    for (const [kind, state] of calls) {
      progress(kind);
      await host.evaluate(([kind, state]) => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const squad = window.__ct2squad;
        const men = squad.members.filter(m => m.fighting && m.e.alive);
        const s = kind === 'fix' ? null : men[men.length - 1];
        if (s && state === 'panicked') s.state = 'panicked';
        if (s && state === 'mortal') s.injuries.condition = 'mortal';
        // The answer's roll and its third turn's, pinned for this one call: everything after runs on the game's own numbers.
        // (0.3 for Command's fix, past its own chance of silence, lines.ts NOTHING.)
        const random = Math.random;
        Math.random = () => (kind === 'fix' ? 0.3 : 0.1);
        try {
          // Said now (`force`), past the line gap and the squad's turn: the call is the proof's, its answer the game's.
          o.comms.say(kind, s, null, { force: true });
        } finally {
          Math.random = random;
        }
      }, [kind, state]);
      await sleep(9000);
    }
    await sleep(2000);
    const logs = { host: await host.evaluate(() => window.__ct2), guest: await guest.evaluate(() => window.__ct2) };
    out.logs = logs;
    const fresh = l => l.row >= BASE_ROWS;
    const said = logs.host.lines.filter(fresh);
    const heard = logs.guest.lines.filter(fresh);
    const key = l => `${l.uid}|${l.id}|${l.text}`;
    const guestKeys = heard.map(key);
    const missing = said.filter(l => !guestKeys.includes(key(l)));
    const order = said.map(key).filter(k => guestKeys.includes(k));
    const guestOrder = guestKeys.filter(k => order.includes(k));
    // Each answer against the line before it on the host: never another man in the same voice. (The same man saying two things in a
    // row is not answering himself, and the rows added after these, for the squads and the new troops, are not answers.)
    const same = [];
    for (let i = 1; i < logs.host.lines.length; i++) {
      const l = logs.host.lines[i];
      if (fresh(l) && l.row <= LAST_ANSWER && logs.host.lines[i - 1].uid !== l.uid && logs.host.lines[i - 1].voice === l.voice && l.t - logs.host.lines[i - 1].t < 6) same.push([logs.host.lines[i - 1].text, l.text]);
    }
    out.summary = { hostNew: said.length, guestNew: heard.length, missing: missing.length, kinds: said.map(l => l.kind), texts: said.map(l => l.text) };
    check(said.length >= 5, `The host's men answer in new rows (${said.map(l => `${l.kind}: ${l.text}`).join(' | ')})`, { said });
    check(said.some(l => l.kind === 'fixAck'), 'Command\'s fix is acknowledged on the net with a callsign', { said });
    check(missing.length === 0, 'The guest gets every new-row line, the same row and words from the same man', { missing });
    check(JSON.stringify(order) === JSON.stringify(guestOrder), 'In the same order', { order, guestOrder });
    // The clip each line plays (the host's lookup, `voices.ts clipFor`), and the guest's own clip list has it.
    const clips = said.map(l => l.clip);
    const guestHas = await guest.evaluate(async list => {
      const { VOICED } = await import('/src/enemies/outpost/chatter/voices.ts');
      return list.map(c => !!c && VOICED.clips.has(c));
    }, clips);
    check(guestHas.every(Boolean), 'Every new-row line has its clip, on the guest\'s clip list too', { clips, guestHas });
    check(same.length === 0, 'No answer in the voice of the line before it', { same });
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
