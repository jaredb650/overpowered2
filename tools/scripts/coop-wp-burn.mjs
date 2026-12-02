// Co-op: a guest sees the same white phosphorus burn as the host (gore overhaul 2, stage 3c; enemies/phosphorus.ts). The host
// sets three Troopers and a Husk alight with white phosphorus; on both screens, polled for a few seconds: each burning copy
// burns with it (`burnKind` 'wp', from the host's spare bit in the snapshot), gore draws its specks in the same places (bone
// and point, from the enemy's id), the men claw at themselves in the `seared` posture and go to their knees (`searedKneel`)
// by the posture number, and the Husk does not.
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-wp-burn.mjs --wait 0 --timeout 300 --out tools/out/<you>/coop-wp-burn.png
//   (or through coop-all.mjs: --only wp-burn)
import { writeFileSync } from 'node:fs';
import { ahead, calm, dummy, inMatch, kit, startParty } from './coop-kit.mjs';

const prefix = 'wp-burn';

const observe = (party, uid) => Promise.all(party.pages.map(page => page.waitForFunction(
  uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 30000 },
)));

/** What each named man burns with, his posture, and his specks (bone and point, rounded), on this screen now. */
function look(ids) {
  const { ctx } = window.__op2;
  return ctx.enemies.alive.filter(e => ids.includes(e.uid)).map(e => {
    const s = ctx.gore.fire.specks?.(e.char);
    const specks = s ? Array.from({ length: s.count }, (_, i) => [s.bone[i], ...Array.from(s.at.slice(i * 3, i * 3 + 3), v => +v.toFixed(4))].join(',')).join(' ') : '';
    return { uid: e.uid, id: e.def.id, burning: e.burning > 0, kind: e.burnKind, posture: e.char.anim.posture?.name ?? 'stand', specks };
  });
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 2, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const men = [];
    for (const d of [8, 10, 12]) men.push(await dummy(host, (await ahead(host, d)).at, 'trooper'));
    const husk = await dummy(host, (await ahead(host, 14)).at, 'husk');
    const ids = [...men, husk];
    for (const uid of ids) await observe(party, uid);
    await host.evaluate(ids => {
      const { ctx } = window.__op2;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) {
        ctx.enemies.afflict(e, 'burn', 30, 'sticky');
        e.burnKind = 'wp';
      }
    }, ids);
    const seen = { host: [], guest: [] };
    for (let i = 0; i < 40; i++) {
      seen.host.push(await host.evaluate(look, ids));
      seen.guest.push(await party.guest.evaluate(look, ids));
      await sleep(100);
    }
    out.samples = { host: seen.host.filter((_, i) => i % 5 === 0), guest: seen.guest.filter((_, i) => i % 5 === 0) };
    for (const [who, rows] of Object.entries(seen)) {
      const burning = rows.flat().filter(l => l.burning);
      const men = burning.filter(l => l.id === 'trooper');
      const zombies = burning.filter(l => l.id === 'husk');
      const wp = burning.filter(l => l.kind === 'wp').length / Math.max(1, burning.length);
      const clawing = men.filter(l => l.posture === 'seared' || l.posture === 'searedKneel').length / Math.max(1, men.length);
      const kneel = men.some(l => l.posture === 'searedKneel');
      const specked = burning.filter(l => l.specks).length / Math.max(1, burning.length);
      out[who] = { samples: burning.length, wp: +wp.toFixed(2), clawing: +clawing.toFixed(2), kneel, specked: +specked.toFixed(2) };
      check(burning.length > 5 && wp > 0.9, `The ${who} burns them with white phosphorus (${(wp * 100).toFixed(0)}% of samples)`, { wp });
      check(specked > 0.9, `The ${who} draws their specks (${(specked * 100).toFixed(0)}%)`, { specked });
      check(men.length > 3 && clawing > 0.8, `The ${who} sees the men clawing at themselves (${(clawing * 100).toFixed(0)}%)`, { clawing });
      check(kneel, `The ${who} sees a man on his knees`, { kneel });
      check(zombies.every(l => l.posture !== 'seared' && l.posture !== 'searedKneel'), `The ${who} sees the Husk keep its own posture`, {});
    }
    // The same specks in the same places on both screens, for every man both saw burning.
    const hostSpecks = new Map(), guestSpecks = new Map();
    for (const row of seen.host.flat()) if (row.specks) hostSpecks.set(row.uid, row.specks);
    for (const row of seen.guest.flat()) if (row.specks) guestSpecks.set(row.uid, row.specks);
    const both = [...hostSpecks.keys()].filter(uid => guestSpecks.has(uid));
    const same = both.filter(uid => hostSpecks.get(uid) === guestSpecks.get(uid));
    out.specks = { both: both.length, same: same.length, host: Object.fromEntries(hostSpecks), guest: Object.fromEntries(guestSpecks) };
    check(both.length >= 3 && same.length === both.length, `Host and guest put the specks in the same places (${same.length} of ${both.length})`, out.specks);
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
