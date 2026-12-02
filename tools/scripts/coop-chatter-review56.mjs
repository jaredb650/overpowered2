// Co-op: squad chatter 2, the review of stages 5 and 6, the fixes that cross the wire (src/enemies/outpost/chatter/review56.test.ts
// has every case alone). Endless Humans on the Office, host and one guest, the men's minds frozen (only their talk runs) so
// nothing but the case at hand is said.
//   Office      a guard watching the GUEST in Records calls Records (the host is in the cubicles), on both screens.
//   small talk  the guest's suppressed shots leave the host's men chatting; the guest's loud shots end it (and its line in the
//               air is cut on both screens).
//   once-ever   a once-ever gag the guest's profile has heard already is not shown on the guest's feed when the host's men say
//               it; the host (who never heard it) shows it, and a plain row reaches both feeds.
//   the cut     the guest takes a man off its drawn ones as its own predicted kill does, while his line is in the air; the host's
//               cut of that line still reaches the guest.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-chatter-review56.mjs --wait 0 --timeout 500 --out tools/out/<you>/coop-chatter-review56.png
//   (or through coop-all.mjs: --only chatter-review56)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'chatter-review56';

async function listen() {
  const { ctx } = window.__op2;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [], cuts: [] };
  ctx.events.on('comms:line', l => {
    const r = l.row !== undefined && l.row >= 0 ? RULES[l.row] : null;
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy?.uid ?? 0, kind: l.kind, row: l.row ?? -1, id: r?.id ?? null, criteria: r?.criteria ?? null, text: l.text });
  });
  ctx.events.on('comms:cut', c => log.cuts.push({ t: +ctx.time.elapsed.toFixed(2), uid: c.enemy?.uid ?? 0, at: c.at }));
  window.__crv = log;
}

const key = l => `${l.uid}|${l.row}|${l.text}`;

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', map: process.env.COOP_MAP || 'office', players: 2, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await live(party, { enemies: 6 });
    const { guest } = party;
    for (const page of party.pages) {
      await page.evaluate(() => {
        const { ctx } = window.__op2;
        ctx.player.modifiers.invulnerable = true;
        ctx.player.maxHealth = ctx.player.health = 1e6;
      });
      await page.evaluate(listen);
    }
    // The men's minds stop (no sight, no orders, no calls of their own); their talk runs on.
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      ctx.waves.update = () => {};
      o.update = function () { this.comms.update(); };
      for (const s of o.soldiers) { s.grenades = 0; s.flashes = 0; s.sees = false; }
      window.__notes = [];
      const told = o.told.bind(o);
      o.told = (who, note) => { window.__notes.push({ kind: note.kind, left: note.left, t: ctx.time.elapsed }); told(who, note); };
      // Every conversation slot free, the minute's count and the light-line gap spent.
      window.__crvFree = () => {
        const talk = o.comms.talk;
        for (const c of talk.pool) if (c.live) c.clear();
        talk.lineTimes.fill(-Infinity);
        talk.nextFunnyAt = 0;
      };
    });
    const guestHeard = async (line, from = 0) => (await guest.evaluate(() => window.__crv.lines)).filter(l => l.t >= from - 1 && key(l) === key(line));

    // --- the Office: the room is the guest's --------------------------------------------------------------------------------
    progress('the Office: a guard watches the guest in Records, the host in the cubicles');
    const placed = await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const V = ctx.player.position.constructor;
      const records = new V();
      const cubicles = new V();
      if (!ctx.world.nav.nearest(new V(-9, 0, 3), 3, records) || !ctx.world.nav.nearest(new V(21, 0, 0), 4, cubicles)) return null;
      ctx.player.teleport(cubicles, 0);
      const them = o.crowd?.players().find(p => !p.own)?.player;
      const s = o.soldiers.find(m => m.fighting && m.e.alive && o.comms.canSay('officeSpot', m));
      if (!them || !s) return null;
      // He stands in the corridor outside, a few metres off, with the guest in his sights.
      const at = new V();
      if (!ctx.world.nav.nearest(new V(-9, 0, -4.5), 3, at)) at.copy(records);
      s.e.position.copy(at);
      s.sees = true;
      s.e.quarry = them;
      const mate = s.squad.members.find(m => m !== s && m.fighting && m.e.alive);
      if (mate) mate.e.position.copy(at).add(new V(1.5, 0, 0));
      window.__crvFree();
      o.comms.talk.arrivals.roomsSaid.clear();
      o.comms.talk.arrivals.officeAt = -99;
      return { records: [records.x, records.y + 0.1, records.z], uid: s.e.uid, t: ctx.time.elapsed };
    });
    check(placed !== null, 'Placed a guard by Records with the guest in his sights', { placed });
    await guest.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(...p.records), 0); }, placed);
    let spot = null;
    for (let i = 0; i < 10 && !spot; i++) {
      await sleep(1000);
      spot = await host.evaluate(t => window.__crv.lines.find(l => l.kind === 'officeSpot' && l.t >= t) ?? null, placed.t);
    }
    out.office = { placed, spot };
    check(!!spot, `The guard called the room ("${spot?.text ?? ''}")`, { spot });
    check(spot.criteria?.records === true, 'It is Records, the guest\'s room, not the host\'s cubicles', { spot });
    // The guest's clock is its own: matched by man, row and words, whenever it came.
    let onGuestSpot = [];
    for (let i = 0; i < 6 && onGuestSpot.length === 0; i++) {
      onGuestSpot = await guestHeard(spot);
      if (onGuestSpot.length === 0) await sleep(500);
    }
    out.office.guest = await guest.evaluate(() => window.__crv.lines.filter(l => l.kind.startsWith('office')));
    check(onGuestSpot.length === 1, 'The guest heard the same line, once', out.office.guest);
    await shot(guest, 'office').catch(() => {});

    // --- small talk and the guest's shots ---------------------------------------------------------------------------------
    progress('small talk: suppressed shots leave it, loud ones end it');
    const startChat = () => host.evaluate(() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const quiet = o.comms.talk.quiet;
      quiet.calm = () => true;
      quiet.endChat();
      window.__crvFree();
      for (const q of o.squads) {
        const fine = q.members.filter(m => m.fighting && m.e.alive && o.comms.canSay('smallTalk', m, true));
        if (fine.length < 2) continue;
        for (let i = 1; i < fine.length; i++) fine[i].e.position.copy(fine[0].e.position).add(new fine[0].e.position.constructor(1.5 * i, 0, 0));
        if (quiet.start(q, ctx.time.elapsed)) return { squad: q.name, t: ctx.time.elapsed, uids: fine.map(m => m.e.uid) };
      }
      return null;
    });
    const chatLive = () => host.evaluate(() => window.__op2.ctx.enemies.outpost.comms.talk.pool.some(c => c.live && c.id === 'smallTalk'));
    const fire = (suppressed, n) => guest.evaluate(([suppressed, n]) => {
      const { ctx } = window.__op2;
      for (let i = 0; i < n; i++) ctx.events.emit('weapon:fired', { weapon: 'smg', origin: ctx.player.position.clone(), dir: new ctx.player.position.constructor(0, 0, -1), suppressed });
    }, [suppressed, n]);
    const noteAfter = async t => {
      for (let i = 0; i < 20; i++) {
        const n = await host.evaluate(t => window.__notes.find(x => x.kind === 'shots' && x.t >= t) ?? null, t);
        if (n) return n;
        await sleep(150);
      }
      return null;
    };

    let chat = await startChat();
    check(chat !== null, 'Small talk started on the host', { chat });
    let t0 = await host.evaluate(() => window.__op2.ctx.time.elapsed);
    await fire(true, 3);
    const quietNote = await noteAfter(t0);
    check(quietNote !== null && quietNote.left === 0, 'The guest\'s suppressed shots reached the host as quiet ones (left 0)', { quietNote });
    check(await chatLive(), 'The chat goes on through suppressed shots');

    // Fired while a line of it is in the air (a fresh chat, its opener just started), so the cut can be seen.
    let inAir = null;
    for (let i = 0; i < 4 && !inAir; i++) {
      chat = await startChat();
      for (let k = 0; k < 30 && !inAir; k++) {
        inAir = await host.evaluate(() => {
          const now = window.__op2.ctx.time.elapsed;
          const c = window.__op2.ctx.enemies.outpost.comms.talk.pool.find(x => x.live && x.id === 'smallTalk');
          return c?.lastBy && c.lastUntil - now > 1.2 ? { uid: c.lastUid, until: c.lastUntil, now } : null;
        });
        if (!inAir) await sleep(100);
      }
    }
    check(chat !== null && inAir !== null, 'Small talk started again, a line of it in the air', { chat, inAir });
    t0 = await host.evaluate(() => window.__op2.ctx.time.elapsed);
    await fire(false, 2);
    const loudNote = await noteAfter(t0);
    check(loudNote !== null && loudNote.left > 0, 'The guest\'s loud shots reached the host as loud ones', { loudNote });
    await sleep(300);
    check(!(await chatLive()), 'The chat ended at the guest\'s loud shot');
    const guestFrom = await guest.evaluate(() => window.__crv.lines.length);
    const hostCuts = (await host.evaluate(() => window.__crv.cuts)).filter(c => c.t >= t0 - 0.05);
    const guestCuts = await guest.evaluate(() => window.__crv.cuts);
    out.smallTalk = { chat, inAir, quietNote, loudNote, hostCuts };
    check(loudNote.t < inAir.until, 'The loud shot came while the line was still in the air', { inAir, loudNote });
    check(hostCuts.some(c => c.uid === inAir.uid), 'Its line in the air was cut mid-word on the host', { inAir, hostCuts });
    check(guestCuts.some(c => c.uid === inAir.uid), 'and on the guest', { guestCuts });
    await sleep(4000);
    const after = (await guest.evaluate(() => window.__crv.lines)).slice(guestFrom).filter(l => l.kind.startsWith('smallTalk'));
    check(after.length === 0, 'No more small talk reached the guest after the shot', { after });

    // --- a once-ever gag the guest has heard ------------------------------------------------------------------------------
    progress('once-ever: the guest has heard "...Wheels optional, apparently."');
    const gag = await guest.evaluate(async () => {
      const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
      const { heardRows } = await import('/src/enemies/outpost/chatter/heard.ts');
      const row = RULES.findIndex(r => r.once === 'ever' && !r.radio && !/\{/.test(r.text));
      const plain = RULES.findIndex(r => r.id === 'ch.garrison.officeSpot.breakRoom.2');
      heardRows().hear(row);
      return { row, plain, text: RULES[row].text, plainText: RULES[plain].text };
    });
    const said = await host.evaluate(g => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const s = o.soldiers.find(m => m.fighting && m.e.alive);
      const say = (row, text) => ctx.events.emit('comms:line', {
        kind: 'noticeAfter', row, text, squad: s.squad.name, speaker: 'TROOPER', enemy: s.e, position: s.e.center.clone(), name: s.name,
        dead: -1, slots: null, why: 'proof', voice: s.voice, clip: null, radio: false, ally: false,
      });
      say(g.row, g.text);
      return { uid: s.e.uid, t: ctx.time.elapsed };
    }, gag);
    await sleep(800);
    await host.evaluate(g => {
      const { ctx } = window.__op2;
      const s = ctx.enemies.outpost.soldiers.find(m => m.e.uid === g.uid);
      ctx.events.emit('comms:line', {
        kind: 'officeSpot', row: g.plain, text: g.plainText, squad: s.squad.name, speaker: 'TROOPER', enemy: s.e, position: s.e.center.clone(), name: s.name,
        dead: -1, slots: null, why: 'proof', voice: s.voice, clip: null, radio: false, ally: false,
      });
    }, { ...gag, uid: said.uid });
    await sleep(1200);
    const feed = page => page.evaluate(g => ({
      arrived: window.__crv.lines.some(l => l.row === g.row),
      gag: document.body.textContent.includes(g.text),
      plain: document.body.textContent.includes(g.plainText),
    }), gag);
    const onGuest = await feed(guest);
    const onHost = await feed(host);
    const hostHeard = await host.evaluate(async row => (await import('/src/enemies/outpost/chatter/heard.ts')).heardRows()?.ever[row] === 1, gag.row);
    out.onceEver = { gag, onGuest, onHost, hostHeard };
    check(onGuest.arrived, 'The gag reached the guest (the host chose it)', onGuest);
    check(!onGuest.gag, 'The guest, who had heard it, did not show it again', onGuest);
    check(onGuest.plain, 'A plain row reached the guest\'s feed', onGuest);
    check(onHost.gag && hostHeard, 'The host, who never had, showed it, and it is now heard there', { onHost, hostHeard });
    await shot(guest, 'once-ever').catch(() => {});

    // --- the guest's own kill, then the host's cut -------------------------------------------------------------------------
    progress('the cut: a line, the guest\'s predicted kill, the host\'s cut');
    const speak = await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      window.__crvFree();
      const s = o.soldiers.find(m => m.fighting && m.e.alive && o.comms.canSay('smallTalk', m, true));
      if (!s) return null;
      // The longest opener a Fine man has: seconds in the air.
      const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
      let best = null;
      for (const r of RULES) if (r.concept === 'smallTalk' && !r.personality && !r.council && (!best || r.text.length > best.text.length)) best = r;
      const fact = Object.keys(best.criteria)[0];
      const until = o.comms.say('smallTalk', s, null, { flags: { [fact]: true }, force: true, quiet: true });
      return until > 0 ? { uid: s.e.uid, t: ctx.time.elapsed, until } : null;
    });
    check(speak !== null, 'A man is mid-sentence on the host', { speak });
    let got = false;
    for (let i = 0; i < 10 && !got; i++) {
      await sleep(100);
      got = await guest.evaluate(uid => window.__crv.lines.some(l => l.uid === uid && l.kind === 'smallTalk'), speak.uid);
    }
    check(got, 'The guest has his line');
    const gone = await guest.evaluate(uid => {
      const r = window.__op2.ctx.coop.world.enemies;
      if (!r.map.has(uid)) return false;
      // What the guest's own sure kill does to its copy (net/world/hits.ts foretell).
      r.dead.add(uid);
      r.keepBody(uid);
      r.map.delete(uid);
      return r.enemy(uid) === undefined && r.body(uid) !== undefined;
    }, speak.uid);
    check(gone, 'The guest took him off its drawn ones, keeping his body');
    const cutAt = await host.evaluate(uid => {
      const { ctx } = window.__op2;
      const s = ctx.enemies.outpost.soldiers.find(m => m.e.uid === uid);
      ctx.enemies.outpost.comms.silence(s.e);
      return ctx.time.elapsed;
    }, speak.uid);
    check(cutAt < speak.until, 'The host cut his line while it was still in the air', { cutAt, speak });
    await sleep(1500);
    const cut = (await guest.evaluate(() => window.__crv.cuts)).find(c => c.uid === speak.uid) ?? null;
    out.cut = { speak, cutAt, cut };
    check(!!cut, 'The guest got the cut for the man it had taken off', { cut });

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
