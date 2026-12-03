// Co-op: a guest hears the burn sounds of men the host set alight (gore overhaul 2, stages 3d and 3e). Nothing for them goes on
// the wire: each screen runs them from what it already knows (burning, downed, gore's fire). Three troopers stand ahead; the
// host coats them with napalm; on the guest's screen, polled for a few seconds: their screams (and the dying takes when they go
// down), the burning-flesh loops on them and the fire loop round them.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-burn-audio.mjs --wait 0 --timeout 300 --out tools/out/<you>/coop-burn.png
//   (or through coop-all.mjs: --only burn-audio)
import { writeFileSync } from 'node:fs';
import { ahead, calm, dummy, inMatch, kit, startParty } from './coop-kit.mjs';

const prefix = 'burn-audio';

const observe = (party, uid) => Promise.all(party.pages.map(page => page.waitForFunction(
  uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 30000 },
)));

/** What this screen hears of burning, now. */
function listen() {
  const { ctx } = window.__op2;
  const a = ctx.audio;
  const beds = Object.fromEntries(['wp', 'napalm', 'fire', 'flesh'].map(k => [k, a.fireBeds.stats(k)]));
  return { t: ctx.time.elapsed, voices: a.reactions.burnVoices.heard(), played: a.reactions.burnVoices.played, beds, audio: a.context?.state };
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 2, audio: true, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const ids = [];
    for (const d of [8, 10, 12]) ids.push(await dummy(host, (await ahead(host, d)).at, 'trooper'));
    for (const uid of ids) await observe(party, uid);
    await Promise.all(party.pages.map(page => page.evaluate(() => {
      const a = window.__op2.ctx.audio;
      a.unlock();
      return a.context?.resume?.();
    })));
    await host.evaluate(ids => {
      const { ctx } = window.__op2;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) {
        ctx.enemies.afflict(e, 'burn', 30, 'sticky');
        // The slow burn (enemies/slowBurn.ts) would take them 31.5 s: none rolls, and they are hastened below.
        e.burnRollAt = Infinity;
      }
    }, ids);
    const seen = { host: [], guest: [] };
    for (let i = 0; i < 60; i++) {
      // 2.5 s in, burnt through: they go down and die over the next 1.5 s, screaming their dying takes.
      if (i === 25) await host.evaluate(ids => {
        for (const e of window.__op2.ctx.enemies.alive.filter(e => ids.includes(e.uid))) e.burnCooked = 0.999;
      }, ids);
      seen.host.push(await host.evaluate(listen));
      seen.guest.push(await party.guest.evaluate(listen));
      await sleep(100);
    }
    out.samples = { host: seen.host.filter((_, i) => i % 5 === 0), guest: seen.guest.filter((_, i) => i % 5 === 0) };
    for (const [who, rows] of Object.entries(seen)) {
      const screams = Math.max(...rows.map(r => r.voices.filter(v => v.state === 'scream' && ids.includes(v.uid)).length));
      const deaths = rows.some(r => r.voices.some(v => v.state === 'death'));
      const flesh = Math.max(...rows.map(r => r.beds.flesh.heard));
      const fire = Math.max(...rows.map(r => r.beds.napalm.heard + r.beds.fire.heard));
      const played = rows.at(-1).played;
      out[who] = { screams, deaths, flesh, fire, played, audio: rows.at(-1).audio };
      check(screams >= 1 && screams <= 3, `The ${who} hears the burning men scream, at most three at once`, { screams });
      check(played >= 3, `The ${who} hears take after take (${played})`, { played });
      check(deaths, `The ${who} hears a dying take as a burning man goes down`);
      check(flesh >= 1 && flesh <= 3, `The ${who} hears the burning flesh on them, at most three loops`, { flesh });
      check(fire >= 1 && fire <= 4, `The ${who} hears the fire round them`, { fire });
    }
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/${prefix}-evidence.json`, JSON.stringify(out, null, 2));
    for (const guest of party?.guests ?? []) await guest.close().catch(() => {});
  }
}
