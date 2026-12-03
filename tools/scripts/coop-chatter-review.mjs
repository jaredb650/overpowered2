// Co-op: squad chatter 2, the review fixes that cross the wire (src/enemies/outpost/chatter/review.test.ts has the rest).
//   "Where is he?"  a squad asks while another squad's man has the GUEST in sight: the answer's bearing is the guest's (east of
//                   the asker), not the host's (west), and the guest hears the same row and words.
//   stim, slam      the guest stims and slams in front of a squad: the host's men remark on both (they used to hear only the
//                   host's own), and the guest hears those lines too.
//   prisoner        a prisoner gives his squads up while his squad is mid-line: said once, as a row, on both screens (no hand-
//                   written copy a guest drops, no second copy when the turn comes round).
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-chatter-review.mjs --wait 0 --timeout 500 --out tools/out/<you>/coop-chatter-review.png
//   (or through coop-all.mjs: --only chatter-review)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'chatter-review';

async function listen() {
  const { ctx } = window.__op2;
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [] };
  ctx.events.on('comms:line', l => {
    const r = l.row !== undefined && l.row >= 0 ? RULES[l.row] : null;
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy?.uid ?? 0, kind: l.kind, row: l.row ?? -1, id: r?.id ?? null, criteria: r?.criteria ?? null, text: l.text, slots: l.slots ?? null });
  });
  window.__crv = log;
}

const key = l => `${l.uid}|${l.row}|${l.text}`;

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players: 2, net: process.env.COOP_SIM ?? '', out, progress, sleep });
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
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.update = () => {};
      const disarm = () => { for (const s of ctx.enemies.outpost.soldiers) { s.grenades = 0; s.flashes = 0; } };
      disarm();
      window.__crvDisarm = setInterval(disarm, 500);
    });
    // The guest's clock is not the host's (each counts from its own start): a host time is moved onto the guest's by the gap now.
    const guestFrom = async from => {
      const [h, g] = await Promise.all([host.evaluate(() => window.__op2.ctx.time.elapsed), guest.evaluate(() => window.__op2.ctx.time.elapsed)]);
      return from + (g - h);
    };
    const guestHeardNow = async (line, from = 0) => {
      const at = await guestFrom(from);
      return (await guest.evaluate(() => window.__crv.lines)).filter(l => l.t >= at - 1.5 && key(l) === key(line));
    };
    // A line reaches the guest with the next world message: look for up to 3 s, then once more after half a second for a double.
    const guestHeard = async (line, from = 0) => {
      for (let i = 0; i < 6 && (await guestHeardNow(line, from)).length === 0; i++) await sleep(500);
      await sleep(500);
      return guestHeardNow(line, from);
    };

    // --- "Where is he?" about the guest ------------------------------------------------------------------------------------
    progress('where is he: the guest east of the asker, the host west');
    let asked = null;
    for (let i = 0; i < 8 && !asked; i++) {
      const plan = await host.evaluate(i => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const able = q => q.members.filter(m => m.fighting && m.e.alive && o.comms.canSay('whereIsHe', m));
        const squads = o.squads.filter(q => able(q).length > 0);
        if (squads.length < 2) return null;
        // Any squad's able man with walkable ground well east and west of him (the spawn decides where the squads are: on a small
        // map 45 m either side of one man can be off the map, so nearer distances and every man are tried).
        const V = ctx.player.position.constructor;
        const east = new V();
        const west = new V();
        for (let k = 0; k < squads.length; k++) {
          const q = squads[(i + k) % squads.length];
          for (const asker of able(q)) {
            for (const d of [45, 35, 25]) {
              if (!ctx.world.nav.nearest(asker.e.position.clone().add(new V(d, 0, 0)), 8, east)) continue;
              if (!ctx.world.nav.nearest(asker.e.position.clone().add(new V(-d, 0, 0)), 8, west)) continue;
              if (east.x - asker.e.position.x < 15 || asker.e.position.x - west.x < 15) continue;
              ctx.player.teleport(west, 0);
              return { squad: q.name, east: [east.x, east.y + 0.1, east.z], at: [asker.e.position.x, asker.e.position.z], d };
            }
          }
        }
        return null;
      }, i);
      if (!plan) {
        await sleep(1000);
        continue;
      }
      await guest.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(...p.east), 0); }, plan);
      await sleep(1200);
      asked = await host.evaluate(name => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        const q = o.squads.find(s => s.name === name);
        const them = o.crowd?.players().find(p => !p.own)?.player;
        if (!q || !them) return null;
        // The seer: the farthest fighting man of another squad who can answer, with the guest in sight (the AI turns it back on
        // its next look, which is the point: the answer keeps the player that was seen when it was asked).
        let seer = null;
        for (const s of o.soldiers) {
          if (s.squad === q || !s.fighting || !s.e.alive || !o.comms.canSay('hereHeIs', s)) continue;
          if (!seer || s.e.position.distanceTo(q.members[0].e.position) > seer.e.position.distanceTo(q.members[0].e.position)) seer = s;
        }
        if (!seer) return null;
        seer.sees = true;
        seer.e.quarry = them;
        if (seer.squad.radioman && seer.squad.radioman !== seer) seer.squad.radioman = seer;
        const talk = o.comms.talk;
        for (const c of talk.pool) if (c.live && (c.squad === q || c.squad === seer.squad)) c.clear();
        talk.lineTimes.fill(-Infinity);
        const t = ctx.time.elapsed;
        return talk.where(q, seer, t) ? { t, seer: seer.e.uid, guestAt: [them.position.x, them.position.z], hostAt: [ctx.player.position.x, ctx.player.position.z] } : null;
      }, plan.squad);
      if (asked) asked.plan = plan;
      else await sleep(1000);
    }
    check(asked !== null, 'A squad asked "Where is he?" with another squad\'s man seeing the guest', { asked });
    let answer = null;
    for (let i = 0; i < 12 && !answer; i++) {
      await sleep(1000);
      answer = await host.evaluate(t => window.__crv.lines.find(l => l.kind === 'hereHeIs' && l.t >= t - 0.1) ?? null, asked.t);
    }
    out.where = { asked, answer };
    check(!!answer, `The answer came ("${answer?.text ?? ''}")`, { answer });
    if (answer.slots?.cardinal) check(/east/.test(answer.slots.cardinal), `Its bearing is the guest's, east of the asker (${answer.slots.cardinal})`, { answer, asked });
    else check(!/behind you/i.test(answer.text), 'A shouted answer, read from the guest (no cardinal slot in the row)', { answer });
    check((await guestHeard(answer, answer.t)).length === 1, 'The guest heard the same answer, once', { answer });

    // --- the guest's stim and slam ---------------------------------------------------------------------------------------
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
        if (!ctx.world.nav.nearest(s.e.position.clone().addScaledVector(fwd, 11), 5, spot)) return null;
        const far = new V();
        if (!ctx.world.nav.nearest(s.e.position.clone().addScaledVector(fwd, -70), 25, far)) far.copy(s.e.position).addScaledVector(fwd, -70);
        ctx.player.teleport(far, 0);
        return { squad: q.name, spot: [spot.x, spot.y + 0.1, spot.z], face: Math.atan2(-(s.e.position.x - spot.x), -(s.e.position.z - spot.z)) };
      }, i);
      if (!stood) await sleep(1000);
    }
    check(stood !== null, 'Found a squad to stand the guest before', { stood });
    const place = () => guest.evaluate(s => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(...s.spot), s.face); }, stood);
    await place();
    progress('the guest stims');
    let stim = null;
    for (let i = 0; i < 8 && !stim; i++) {
      await host.evaluate(() => window.__op2.ctx.enemies.outpost.comms.talk.lineTimes.fill(-Infinity));
      await guest.evaluate(() => window.__op2.ctx.events.emit('stim:inject', {}));
      for (let k = 0; k < 7 && !stim; k++) {
        await sleep(1000);
        stim = await host.evaluate(() => window.__crv.lines.find(l => l.kind === 'momentSeen' && l.criteria?.stim) ?? null);
      }
      if (!stim) await place();
    }
    out.stim = stim;
    check(!!stim, `The host's men saw the guest stim ("${stim?.text ?? ''}")`, { stim });
    check((await guestHeard(stim, stim.t)).length === 1, 'The guest heard it too, once');
    if (stim) await shot(guest, 'guest-stim').catch(() => {});

    progress('the guest slams');
    let slam = null;
    for (let i = 0; i < 6 && !slam; i++) {
      await place();
      await host.evaluate(() => window.__op2.ctx.enemies.outpost.comms.talk.lineTimes.fill(-Infinity));
      await guest.evaluate(() => {
        const { ctx } = window.__op2;
        ctx.events.emit('player:slam', { impact: 14, position: ctx.player.position.clone(), radius: 6, big: true });
      });
      for (let k = 0; k < 6 && !slam; k++) {
        await sleep(1000);
        slam = await host.evaluate(() => {
          const knows = window.__op2.ctx.enemies.outpost.comms.talk.notice.knows('slam');
          const line = window.__crv.lines.find(l => l.kind === 'notice' && l.criteria?.slam) ?? null;
          return knows ? { line } : null;
        });
      }
    }
    out.slam = slam;
    check(!!slam, 'The host\'s men noticed the guest\'s slam (the side knows it)', { slam });
    if (slam?.line) {
      const heard = await guestHeard(slam.line, slam.line.t);
      const near = heard.length === 1 ? null : (await guest.evaluate(() => window.__crv.lines)).filter(l => Math.abs(l.t - slam.line.t) < 4);
      check(heard.length === 1, `The guest heard "${slam.line.text}" too`, { line: slam.line, guestAround: near });
    }

    // --- a prisoner talks while his squad is mid-line ----------------------------------------------------------------------
    progress('a prisoner gives them up');
    const told = await host.evaluate(() => {
      const { ctx } = window.__op2;
      const o = ctx.enemies.outpost;
      const q = o.squads.find(x => x.members.filter(m => m.fighting && m.e.alive).length >= 2);
      if (!q) return null;
      const [s, mate] = q.members.filter(m => m.fighting && m.e.alive);
      s.surrendered = true;
      o.comms.say('frag', mate);
      const t = ctx.time.elapsed;
      o.captives.tell(s);
      return { t, uid: s.e.uid };
    });
    check(told !== null, 'A prisoner was questioned', { told });
    await sleep(8000);
    const hostLines = (await host.evaluate(() => window.__crv.lines)).filter(l => l.uid === told.uid && l.t >= told.t - 0.05);
    const guestLines = (await guest.evaluate(() => window.__crv.lines)).filter(l => l.uid === told.uid);
    out.prisoner = { told, hostLines, guestLines };
    const said = hostLines.filter(l => l.kind === 'captiveTell' || l.kind === 'captiveNone' || l.row < 0);
    check(said.length === 1 && said[0].row >= 0, `He said it once, as a row ("${said[0]?.text ?? ''}")`, { said });
    check(guestLines.filter(l => key(l) === key(said[0])).length === 1, 'The guest heard the same words, once', { guestLines });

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
