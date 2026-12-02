// Co-op: a guest hears a burnt man's words as the host picked them (gore overhaul 2, stage 3d,
// docs/proposals/burn-lines-script.md). The host's comms pick the line; it reaches the guest by the chatter path that carries
// every row (net/world/chatter.ts), nothing new on the wire; the guest gives it a voice when one of its nearest-three burn
// voices is free (enemies/burnt.ts `burnVoiceGate`). Endless Humans: three of the host's soldiers kept burning for 40 s,
// then shot through the chest for their last words; both screens log every burn line and every burn voice.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-burn-lines.mjs --wait 0 --timeout 500 --out tools/out/<you>/coop-burn-lines.png
//   (or through coop-all.mjs: --only burn-lines)
import { writeFileSync } from 'node:fs';
import { kit, live, startParty } from './coop-kit.mjs';

const prefix = 'burn-lines';

/** Logs this screen's burn lines and burn voices into window.__bl. */
async function listen() {
  const { ctx } = window.__op2;
  const burnt = await import('/src/enemies/burnt.ts');
  const { RULES } = await import('/src/enemies/outpost/chatter/lines.ts');
  const log = { lines: [], admits: [], most: 0 };
  ctx.events.on('comms:line', l => {
    if (!l.enemy || !burnt.BURN_CONCEPTS.has(l.kind)) return;
    log.lines.push({ t: +ctx.time.elapsed.toFixed(2), uid: l.enemy.uid, kind: l.kind, id: RULES[l.row]?.id ?? null, voice: l.voice, text: l.text });
  });
  const admit = burnt.burnVoiceGate.admit;
  burnt.burnVoiceGate.admit = (e, concept, hold) => {
    const ok = admit(e, concept, hold);
    log.admits.push({ t: +ctx.time.elapsed.toFixed(2), uid: e.uid, concept, ok });
    return ok;
  };
  const a = ctx.audio;
  a.unlock?.();
  await a.context?.resume?.();
  window.__bl = log;
}

const sample = () => {
  const { ctx } = window.__op2;
  window.__bl.most = Math.max(window.__bl.most, ctx.audio.reactions.burnVoices.voices());
};

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players: 2, audio: true, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await live(party, { enemies: 4 });
    const { guest } = party;
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    for (const page of party.pages) await page.evaluate(listen);
    // Three soldiers, the nearest to the host; both players 12 m off them.
    const ids = await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const { soldierOf } = await import('/src/enemies/outpost/soldier.ts');
      const p = ctx.player;
      const men = ctx.enemies.alive.filter(e => soldierOf(e)?.e === e && e.burning <= 0 && !e.burnt);
      men.sort((a, b) => a.position.distanceTo(p.position) - b.position.distanceTo(p.position));
      return men.slice(0, 3).map(e => e.uid);
    });
    check(ids.length === 3, 'The host has three soldiers to burn', { ids });
    const stand = await host.evaluate(ids => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const men = ctx.enemies.alive.filter(e => ids.includes(e.uid));
      const at = men.reduce((s, e) => s.add(e.position), new V()).multiplyScalar(1 / men.length);
      const away = ctx.player.position.clone().sub(at).setY(0);
      if (away.lengthSq() < 0.01) away.set(0, 0, 1);
      const p = at.clone().add(away.normalize().multiplyScalar(12));
      p.y = at.y + 0.1;
      return { p: p.toArray(), yaw: Math.atan2(-(at.x - p.x), -(at.z - p.z)) };
    }, ids);
    for (const [i, page] of party.pages.entries()) {
      await page.evaluate(([p, yaw, i]) => {
        const { ctx } = window.__op2; const V = ctx.player.position.constructor;
        ctx.player.teleport(new V(p[0] + i * 1.5, p[1], p[2]), yaw);
      }, [stand.p, stand.yaw, i]);
    }
    await host.evaluate(ids => {
      const { ctx } = window.__op2;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) ctx.enemies.afflict(e, 'burn', 9, 'sticky');
    }, ids);
    progress('burning');
    const end = Date.now() + 40000;
    while (Date.now() < end) {
      await host.evaluate(ids => {
        for (const e of window.__op2.ctx.enemies.alive) if (ids.includes(e.uid)) {
          e.burnCooked = 0; e.burnCollapseAt = 0; e.health = e.maxHealth; e.burning = Math.max(e.burning, 5);
        }
      }, ids);
      for (const page of party.pages) await page.evaluate(sample);
      await sleep(100);
    }
    progress('last words');
    // The host's dice at the deaths: every one last words (the rule's 1 in 2 is a unit test), so the guest's side is proved.
    await host.evaluate(() => { window.__op2.ctx.audio.reactions.burnVoices.random = () => 0; });
    for (const uid of ids) {
      await host.evaluate(uid => {
        const { ctx } = window.__op2;
        const e = ctx.enemies.alive.find(x => x.uid === uid);
        if (e) ctx.enemies.applyDamage(e, { amount: 99999, type: 'bullet', point: e.center.clone(), dir: new e.center.constructor(0, 0, -1), force: 6, source: 'rifle', region: 'chest', bone: 2 });
      }, uid);
      for (let i = 0; i < 40; i++) {
        for (const page of party.pages) await page.evaluate(sample);
        await sleep(100);
      }
    }
    const logs = { host: await host.evaluate(() => window.__bl), guest: await guest.evaluate(() => window.__bl) };
    out.logs = logs;
    const said = logs.host.lines;
    const heard = logs.guest.lines;
    const key = l => `${l.uid}|${l.id}|${l.voice}`;
    const guestKeys = new Set(heard.map(key));
    const missing = said.filter(l => !guestKeys.has(key(l)));
    const voiced = logs.guest.admits.filter(a => a.ok);
    out.summary = {
      hostLines: said.length, guestLines: heard.length, missing: missing.length, guestVoiced: voiced.length,
      kinds: [...new Set(said.map(l => l.kind))], hostMost: logs.host.most, guestMost: logs.guest.most,
    };
    check(said.length >= 3, `The host's burning men say their words (${said.length} lines)`, { lines: said.map(l => `${l.kind} ${l.text}`) });
    check(missing.length === 0, 'The guest gets every one, the same line in the same voice from the same man', { missing });
    check(voiced.length >= 1, `The guest gives them a voice (${voiced.length} of ${heard.length})`, { admits: logs.guest.admits.length });
    const lastSaid = said.filter(l => l.kind === 'burnLast');
    const lastHeard = heard.filter(l => l.kind === 'burnLast');
    check(lastSaid.length >= 1 && lastHeard.length === lastSaid.length, `The guest hears the dead men's last words from their bodies (${lastHeard.length} of ${lastSaid.length})`, { lastSaid, lastHeard });
    check(logs.guest.most <= 3 && logs.host.most <= 3, 'Never more than three burn voices on either screen', { host: logs.host.most, guest: logs.guest.most });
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
