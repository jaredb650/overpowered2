// Co-op: soldier pain grunts (docs/notes/audio.md, "Soldier pain grunts") on both screens. Endless Humans, two players standing
// together. The host makes one of its soldiers speak and shoots his leg 0.3 s later: both screens must play one pain grunt (`pain_<kind>_<voice>`)
// from him and the guest must get the cut of his line (`chatcut`). Then the guest shoots another man's leg: the guest hears one
// grunt (not two: its own hit and the host's answer share the gap) and so does the host. Nothing new goes on the wire.
//
//   (through coop-all.mjs: --only hit-grunts)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'hit-grunts';

async function listen() {
  const { ctx } = window.__op2;
  const log = { plays: [], cuts: [], hits: [] };
  ctx.events.on('enemy:hit', ({ enemy, damage, result }) => log.hits.push({ t: +ctx.time.realElapsed.toFixed(3), uid: enemy.uid, id: enemy.id, type: damage.type, source: damage.source, dealt: +result.dealt.toFixed(2), blocked: result.blocked, killed: result.killed, killSoon: result.killSoon ?? null, sure: result.sure ?? null, doomed: result.doomed ?? null, alive: enemy.alive, burning: enemy.burning }));
  const t = () => +ctx.time.realElapsed.toFixed(3);
  const play = ctx.audio.play.bind(ctx.audio);
  ctx.audio.play = (id, o) => {
    if (id.startsWith('pain_') || id === 'vox_hit_human' || id === 'vox_pain') log.plays.push({ t: t(), id, x: o?.position ? +o.position.x.toFixed(1) : null, z: o?.position ? +o.position.z.toFixed(1) : null });
    return play(id, o);
  };
  ctx.events.on('comms:cut', c => log.cuts.push({ t: t(), uid: c.enemy?.uid ?? 0, at: c.at }));
  log.shows = [];
  const sd = ctx.enemies.showDamage?.bind(ctx.enemies);
  if (sd) ctx.enemies.showDamage = (e, d, t, eye) => { const r = sd(e, d, t, eye); log.shows.push({ uid: e.uid, dealt: r?.dealt ?? null, blocked: r?.blocked ?? null }); return r; };
  window.__hg = log;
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
      await page.evaluate(listen);
    }
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    // Both players beside the first soldier, 12 m off.
    const spot = await host.evaluate(() => {
      const { ctx } = window.__op2;
      const s = ctx.enemies.outpost.soldiers.find(x => x.e.alive);
      const p = s.e.position;
      return [p.x + 8, p.y + 0.1, p.z + 6];
    });
    await host.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(p[0], p[1], p[2]), 0); }, spot);
    await guest.evaluate(p => { const { ctx } = window.__op2; ctx.player.teleport(new ctx.player.position.constructor(p[0] + 1.5, p[1], p[2]), 0); }, spot);
    await sleep(2500);

    progress('talking man shot by the host');
    let shot = null;
    // The squad's turn and the line gap may hold a line: try each man, a few times over.
    for (let i = 0; i < 12 && !shot; i++) {
      shot = await host.evaluate(async () => {
        const { ctx } = window.__op2;
        const o = ctx.enemies.outpost;
        window.__hgSaid = null;
        const off = ctx.events.on('comms:line', l => { if (l.enemy) window.__hgSaid = l.enemy.uid; });
        for (const s of o.soldiers.filter(x => x.e.alive)) {
          for (const kind of ['cutoff', 'contact']) {
            // Forced, as a prisoner's tell is: the round's own talk keeps every kind and the line gap busy (the lines-a-minute cap
            // holds line by line since the chatter review), and the proof needs one man mid-line, not the picker's leave.
            o.comms.say(kind, s, null, { force: true });
            if (window.__hgSaid === s.e.uid) { if (typeof off === 'function') off(); return { uid: s.e.uid, kind }; }
          }
        }
        if (typeof off === 'function') off();
        return null;
      });
      if (!shot) await sleep(2500);
    }
    check(shot !== null, 'A soldier of the host speaks', { shot });
    await sleep(300);
    // A ray at his leg from a side; again from another until one lands (he moves, and a plate or the air can take it).
    for (let i = 0; i < 14; i++) {
      const landed = await host.evaluate(([uid, i]) => {
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        const e = ctx.enemies.alive.find(x => x.uid === uid);
        if (window.__hg.hits.some(h => h.uid === uid && !h.blocked)) return true;
        const leg = e.center.clone().add(new V(0, -0.7, 0));
        const a = i * 2.4;
        const from = leg.clone().add(new V(Math.cos(a) * 4, 0.2, Math.sin(a) * 4));
        ctx.combat.fireRay(from, leg.clone().sub(from).normalize(), { damage: 6, source: 'smg', team: 'player', maxDistance: 12 });
        return window.__hg.hits.some(h => h.uid === uid && !h.blocked);
      }, [shot.uid, i]);
      if (landed) break;
      await sleep(200);
    }
    const at = await host.evaluate(uid => { const e = window.__op2.ctx.enemies.alive.find(x => x.uid === uid); return [e.center.x, e.center.z]; }, shot.uid);
    await sleep(2500);
    // Grunts from the man shot (a ray can pass on to a man behind him, who rightly cries out too): near where he stands.
    const near = (log, at) => log.plays.filter(p => (p.id.startsWith('pain_') || p.id === 'vox_hit_human') && Math.hypot(p.x - at[0], p.z - at[1]) < 2);
    const first = { host: await host.evaluate(() => window.__hg), guest: await guest.evaluate(() => window.__hg) };
    out.first = first;
    out.guestHas = await guest.evaluate(uid => ({ has: !!window.__op2.ctx.enemies.alive.find(x => x.uid === uid), uids: window.__op2.ctx.enemies.alive.map(x => x.uid), hits: window.__hg.hits.length }), shot.uid);
    check(near(first.host, at).length === 1, 'The host plays one grunt for the man it shot', first.host);
    check(first.host.plays.every(p => p.id !== 'vox_pain'), 'No synth pain bark beside it (host)', first.host);
    check(near(first.guest, at).length === 1, 'The guest plays one grunt from the same man', first.guest);
    check(first.guest.plays.every(p => p.id !== 'vox_pain'), 'No synth pain bark beside it (guest)', first.guest);
    check(first.host.cuts.some(c => c.uid === shot.uid) && first.guest.cuts.some(c => c.uid === shot.uid), 'His line is cut on both screens (the guest gets the `chatcut`)', { host: first.host.cuts, guest: first.guest.cuts });

    progress('a man shot by the guest');
    const target = await guest.evaluate(uid => {
      const { ctx } = window.__op2;
      const e = ctx.enemies.alive.find(x => x.uid !== uid && !x.machine && !x.isBoss);
      return e ? { uid: e.uid } : null;
    }, shot.uid);
    check(target !== null, 'The guest has another man to shoot', { target });
    const before = { host: first.host.plays.length, guest: first.guest.plays.length };
    for (let i = 0; i < 14; i++) {
      const landed = await guest.evaluate(([uid, i]) => {
        const { ctx } = window.__op2;
        const V = ctx.player.position.constructor;
        const e = ctx.enemies.alive.find(x => x.uid === uid);
        if (window.__hg.hits.some(h => h.uid === uid && !h.blocked)) return true;
        const leg = e.center.clone().add(new V(0, -0.7, 0));
        const a = i * 2.4;
        const from = leg.clone().add(new V(Math.cos(a) * 4, 0.2, Math.sin(a) * 4));
        ctx.combat.fireRay(from, leg.clone().sub(from).normalize(), { damage: 6, source: 'smg', team: 'player', maxDistance: 12 });
        return window.__hg.hits.some(h => h.uid === uid && !h.blocked);
      }, [target.uid, i]);
      if (landed) break;
      await sleep(200);
    }
    const at2 = await host.evaluate(uid => { const e = window.__op2.ctx.enemies.alive.find(x => x.uid === uid); return [e.center.x, e.center.z]; }, target.uid);
    await sleep(3000);
    const second = { host: await host.evaluate(() => window.__hg), guest: await guest.evaluate(() => window.__hg) };
    out.second = second;
    const gHost = near({ plays: second.host.plays.slice(before.host) }, at2).length;
    const gGuest = near({ plays: second.guest.plays.slice(before.guest) }, at2).length;
    out.summary = { hostGrunts: gHost, guestGrunts: gGuest };
    check(gGuest === 1, `The guest hears one grunt for its own shot (${gGuest})`, second.guest);
    check(gHost === 1, `The host hears one grunt for the guest's shot (${gHost})`, second.host);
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
