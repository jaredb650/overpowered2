// Co-op: the flamethrower and grenades sent back (2026-12-04) with a guest. The guest holds a rifle, then the flamethrower with
// thermite; the host's own fear numbers are read, never set: with the rifle no hose and no man facing one, with the flamethrower
// the guest's hose listed at level 2, men facing it and morale taken by the sight (outpost/fireFear.ts reads the guest's watcher).
// The host's men then talk (their own begging and rushes, and a man catching fire, "Kill him now!" and a kicked grenade made to
// happen, rolls pinned); every line is an ordinary row (2819 on), so the guest must hear every one: same row, same words, same
// man, same order, with its clip.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-chatter-fire.mjs --wait 0 --timeout 400 --out tools/out/<you>/coop-chatter-fire.png
//   (or through coop-all.mjs: --only chatter)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'chatter-fire';
/** Rows before this job: the new ones are appended after these. */
const BASE_ROWS = 2819;

async function listen() {
  const { ctx } = window.__op2;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [] };
  ctx.events.on('comms:line', l => {
    if (l.row === undefined || l.row < 0) return;
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy?.uid ?? 0, kind: l.kind, row: l.row, id: RULES[l.row]?.id ?? null, text: l.text, voice: l.voice, clip: l.clip ?? null });
  });
  window.__cf = log;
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
    // Both players at the biggest squad: the guest 6 m in front of it, the host 45 m off, so the men are after the guest.
    const at = await host.evaluate(() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      let squad = null;
      for (const q of o.squads) if (q.members.filter(m => m.fighting && m.e.alive).length >= 2 && (!squad || q.members.length > squad.members.length)) squad = q;
      if (!squad) return null;
      const m = squad.members.find(x => x.fighting) ?? squad.members[0];
      const stand = m.e.position.clone().add(new m.e.position.constructor(6, 0.1, 6));
      ctx.player.teleport(stand.clone().add(new stand.constructor(-32, 0, -32)), 0);
      window.__cfsquad = squad;
      return stand.toArray();
    });
    check(at !== null, 'The host has a squad of two or more', { at });
    await guest.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(p[0], p[1], p[2]), 0); }, at);
    // The host's own fear numbers, read and never set: the morale the sight of a hose has taken, and the men facing one.
    const fear = () => host.evaluate(() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const list = [];
      for (let i = 0; i < o.hoses.n; i++) list.push({ level: o.hoses.list[i].level, at: o.hoses.list[i].pos.toArray().map(v => +v.toFixed(1)) });
      const men = o.soldiers.filter(s => s.fighting && s.e.alive);
      return {
        hoses: list, sight: +o.fireStats.sightMorale.toFixed(1), facing: men.filter(s => s.fireLevel === 2).length,
        morale: +(men.reduce((a, s) => a + s.morale, 0) / Math.max(1, men.length)).toFixed(1), host: ctx.weapons.current,
        squad: window.__cfsquad.members.map(s => ({
          sees: s.sees, los: s.e.hasLos, fighting: s.fighting, level: s.fireLevel, morale: +s.morale.toFixed(1),
          quarry: s.e.quarry?.position ? s.e.quarry.position.toArray().map(v => +v.toFixed(1)) : null,
          hose: o.hoses.n ? +s.e.position.distanceTo(o.hoses.list[0].pos).toFixed(1) : null, seenAgo: +(ctx.enemies.outpost.w.now - s.squad.seenAt).toFixed(1),
        })),
      };
    });
    // Holding a rifle first: nothing.
    await guest.evaluate(() => window.__op2.ctx.weapons.setLoadout(['harrow'], 2));
    await sleep(4000);
    out.before = await fear();
    // The guest takes up the flamethrower with thermite in the fuel.
    progress('guest flamethrower');
    await guest.evaluate(() => {
      const w = window.__op2.ctx.weapons;
      w.setLoadout(['kiln'], 2);
      w.grantMod('kilnThermite');
      w.fitMod('kilnThermite', true);
    });
    // The men must first notice the guest (perception builds up over a few seconds): read every second, up to 20 s.
    // The game is live: the squad moves. Each second the guest is put back 6 m in front of it and the host 45 m behind it.
    const close = async () => {
      const spot = await host.evaluate(() => {
        const { ctx } = window.__op2;
        const m = window.__cfsquad.members.find(x => x.fighting && x.e.alive);
        if (!m) return null;
        const p = m.e.position;
        ctx.player.teleport(p.clone().add(new p.constructor(-32, 0.1, -32)), 0);
        return p.clone().add(new p.constructor(6, 0.1, 6)).toArray();
      });
      if (spot) await guest.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(p[0], p[1], p[2]), 0); }, spot);
    };
    let seen = await fear();
    for (let i = 0; i < 20 && !(seen.facing > 0 && seen.sight > out.before.sight); i++) {
      if (i % 3 === 0) await close();
      await sleep(1000);
      seen = await fear();
    }
    out.seen = seen;
    check(out.before.hoses.length === 0 && out.before.facing === 0, 'With the guest holding a rifle, the host lists no hose and no man faces one', out.before);
    check(seen.hoses.length === 1 && seen.hoses[0].level === 2, 'The host sees one hose, the guest\'s, with thermite', seen);
    check(seen.facing > 0 && seen.sight > out.before.sight, `The guest's flamethrower frightens the host's men: ${seen.facing} facing it, ${(seen.sight - out.before.sight).toFixed(1)} morale taken by the sight`, { before: out.before, after: seen });
    // The talk, rolls pinned: a man catches fire, "Kill him now!", a grenade kicked back.
    // Each one is retried while the squad is busy with something of its own (the game's own "Kill him now!", with the guest's
    // hose in front of it, and its own begging and burning talk, hold the squad for seconds at a time): up to 15 tries, 2 s apart.
    out.forced = {};
    for (const what of ['watch', 'rush', 'returned']) {
      progress(what);
      let ok = false;
      for (let tries = 0; tries < 15 && !ok; tries++) {
        ok = await host.evaluate(what => {
          const { ctx } = window.__op2;
          const o = ctx.enemies.outpost;
          const squad = window.__cfsquad;
          const men = squad.members.filter(m => m.fighting && m.e.alive);
          if (men.length === 0 || o.comms.talk.busy(squad)) return false;
          const random = Math.random;
          Math.random = () => 0.1;
          try {
            if (what === 'watch') return o.comms.talk.fire.watch(men[men.length - 1], true);
            // Whoever is frightened is the game's own reading of the guest's hose (`fireLevel`), never set here.
            if (what === 'rush') return o.comms.talk.fire.rush(squad, 2);
            const s = men[0];
            ctx.events.emit('grenade:returned', { how: 'kick', thrower: s.e.uid, kind: 'frag', pos: s.e.position.clone() });
            return o.comms.talk.returns.stats.said > 0;
          } finally {
            Math.random = random;
          }
        }, what);
        if (!ok) await sleep(2000);
      }
      out.forced[what] = ok;
      await sleep(what === 'rush' ? 12000 : 7000);
    }
    await sleep(2000);
    const logs = { host: await host.evaluate(() => window.__cf), guest: await guest.evaluate(() => window.__cf) };
    out.logs = logs;
    const fresh = l => l.row >= BASE_ROWS;
    const said = logs.host.lines.filter(fresh);
    const heard = logs.guest.lines.filter(fresh);
    const key = l => `${l.uid}|${l.id}|${l.text}`;
    const guestKeys = heard.map(key);
    const missing = said.filter(l => !guestKeys.includes(key(l)));
    const order = said.map(key).filter(k => guestKeys.includes(k));
    const guestOrder = guestKeys.filter(k => order.includes(k));
    out.summary = { hostNew: said.length, guestNew: heard.length, missing: missing.length, texts: said.map(l => `${l.kind}: ${l.text}`) };
    const kinds = new Set(said.map(l => l.kind));
    // The guest's hose drives the host's men's own talk too (begging, "Kill him now!"), which can take the squad's turn before a
    // scripted exchange: three kinds of fire talk at least, and below, every line the host said reaching the guest.
    const fireKinds = [...kinds].filter(k => k.startsWith('fire'));
    out.summary.fireKinds = fireKinds;
    out.summary.grenadeBack = kinds.has('grenadeBack');
    check(fireKinds.length >= 3, `The host's men talk about it (${out.summary.texts.join(' | ')})`, { said });
    check(missing.length === 0, 'The guest gets every new-row line, the same row and words from the same man', { missing });
    check(JSON.stringify(order) === JSON.stringify(guestOrder), 'In the same order', { order, guestOrder });
    const clips = said.map(l => l.clip);
    const guestHas = await guest.evaluate(async list => {
      const { VOICED } = await import('/src/enemies/outpost/chatter/voices.ts');
      return list.map(c => !!c && VOICED.clips.has(c));
    }, clips);
    check(guestHas.every(Boolean), 'Every new-row line has its clip, on the guest\'s clip list too', { clips, guestHas });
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
