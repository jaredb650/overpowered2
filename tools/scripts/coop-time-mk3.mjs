// Co-op time proof: a guest's SLOWMO at Mk III (7.5 s) and Mk I (5 s) holds the team's slow-mo exactly as long as the perk runs,
// on the host and on the guest, with the notice up on both for the whole of it.
//
//   node tools/shot.mjs --port <port> --w 1280 --h 720 --wait 500 --timeout 300 --script tools/scripts/coop-time-mk3.mjs --out tools/out/coop/time/mk3.png
//   (or: node tools/scripts/coop-all.mjs --port <port> --only time-mk3)
//
// For each tier the guest is given SLOWMO through the perk system (the same call a streak makes). Each page is watched every 8 ms:
// seconds the world list was non-empty (the slow-mo), seconds the notice had a line, and the perk's own seconds on the guest.
import { writeFileSync } from 'node:fs';
import { calm, give, kit, live, startParty } from './coop-kit.mjs';

const watch = page => page.evaluate(() => {
  const { ctx } = window.__op2, w = ctx.coop.world;
  clearInterval(window.__mk?.timer);
  const mk = window.__mk = { slow: 0, notice: 0, bare: 0, min: 1, timer: 0, last: performance.now(), perk: 0 };
  mk.timer = setInterval(() => {
    const at = performance.now(), gap = Math.min(50, at - mk.last); mk.last = at;
    const slowed = w.slows.length > 0, lines = w.slowNotice.lines.length > 0;
    if (slowed) mk.slow += gap; if (lines) mk.notice += gap;
    if (slowed && !lines) mk.bare += gap;
    mk.min = Math.min(mk.min, ctx.time.slowmo);
    const e = ctx.progression.effects.find(e => e.id === 'slowmo');
    if (e) mk.perk = Math.max(mk.perk, e.duration);
  }, 8);
});
const read = page => page.evaluate(() => ({ ...window.__mk, timer: 0 }));

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [], tiers: {} };
  const { check, progress, shot } = kit(outDir, 'time-mk3', out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 2, out, progress, sleep });
    await live(party, { enemies: 2 });
    const guest = party.guest, pages = party.pages;
    for (const page of pages) await give(page, 'smg');
    await calm(host);
    for (const [tier, seconds] of [[3, 7.5], [1, 5]]) {
      progress(`SLOWMO Mk ${tier}`);
      await host.evaluate(() => { window.__op2.ctx.coop.world.slowBoard.bank = 12; });
      await guest.evaluate(t => { const { ctx } = window.__op2; ctx.progression.perks.stop('slowmo'); ctx.progression.loadout.setTier('slowmo', t); }, tier);
      await sleep(1500);
      for (const page of pages) await watch(page);
      await guest.evaluate(() => window.__op2.ctx.progression.grant('slowmo'));
      await sleep(2500);
      if (tier === 3) { await shot(host, 'mk3-host'); await shot(guest, 'mk3-guest'); }
      await sleep(seconds * 1000 + 1500 - 2500);
      const [h, g] = await Promise.all(pages.map(read));
      out.tiers[tier] = { want: seconds, host: h, guest: g };
      const near = (ms, want) => ms / 1000 > want - 0.4 && ms / 1000 < want + 0.9;
      check(Math.abs(g.perk - seconds) < 1e-6, `Mk ${tier}: the guest's perk runs ${seconds} s`, g.perk);
      check(near(h.slow, seconds), `Mk ${tier}: the host's world stays slow about ${seconds} s (+ the 0.25 s margin)`, h.slow);
      check(near(g.slow, seconds), `Mk ${tier}: the guest's world stays slow about ${seconds} s`, g.slow);
      check(near(h.notice, seconds) && near(g.notice, seconds), `Mk ${tier}: the notice is up on both screens the whole time`, [h.notice, g.notice]);
      check(h.bare <= 60 && g.bare <= 60, `Mk ${tier}: no screen is slow without its notice`, [h.bare, g.bare]);
      await sleep(1200);
    }
    check(out.errors.length === 0, 'No page exceptions', out.errors);
  } finally {
    writeFileSync(`${outDir}/time-mk3.json`, JSON.stringify(out, null, 1));
  }
  return out;
}
