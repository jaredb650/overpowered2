// The Office's parked cars and its window-cleaning platform on every screen (docs/notes/coop.md, "Barrels, tanks and props"): a guest's real
// gun breaks a car's glass and sets it on fire, it goes up once and lies in the same place for both, a slab squashes one; the guest's gun cuts
// the platform's cables one after the other and it hangs, and then lies, in the same place for both; and a friend who comes late gets all of it.
//   node tools/shot.mjs --port <yours> --wait 500 --timeout 400 --script tools/scripts/coop-office-cars.mjs --out tools/out/<you>/cars.png
import { writeFileSync } from 'node:fs';
import { give, inMatch, kit, live, startParty, teleport } from './coop-kit.mjs';
import { lateJoin, lookAt, waits } from './coop-worldb-kit.mjs';

const cars = page => page.evaluate(() => window.__op2.ctx.world.objects.cars.cars.filter(c => c.live).map(c =>
  [c.id, c.stage, c.panes.map(p => (p === 2 ? 1 : 0)).join(''), c.lamps, c.tyres, c.panels.map(p => p.state).join(''), Math.round(c.crush * 20), ...c.pos.toArray().map(n => Math.round(n * 10) / 10 + 0)]).sort((a, b) => a[0] - b[0]));

const platforms = page => page.evaluate(() => window.__op2.ctx.world.objects.cradles.all.map(c => {
  const r = n => Math.round(n * 10) / 10 + 0;
  return [c.id, ...c.ends.map(e => `${e.arm > 0 ? 'arm' : '-'}/${e.cable > 0 ? 'cable' : '-'}`), !!c.body, c.fold, c.frames.length, ...c.p.toArray().map(r), ...c.q.toArray().map(r)];
}));

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'office-cars', out, sleep);
  const { until, agree } = waits({ check, sleep, dump: cars });
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', map: 'office', players: 2, net: process.env.COOP_SIM || undefined, out, progress, sleep });
    await live(party);
    const { guests, pages } = party, guest = guests[0];
    await host.evaluate(() => { const { ctx } = window.__op2; ctx.waves.update = () => {}; for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e); });
    for (const page of pages) await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
    await teleport(host, [0, 0.1, 44], 0);
    await teleport(guest, [14, 0.1, 43], 0);
    await give(guest, 'smg');
    await sleep(500);
    const target = [11.6, 0.8, 49.7];
    await lookAt(guest, target);
    await guest.evaluate(() => { const { ctx, game } = window.__op2; game.setState('playing'); ctx.weapons.modifiers.bottomlessMag = true; ctx.weapons.refillMagazines(); ctx.input.simulate('fire', true); });
    const aim = setInterval(() => { lookAt(guest, target).catch(() => {}); }, 100);
    await until(host, () => window.__op2.ctx.world.objects.cars.cars[3].stage >= 2, null, "A guest's SMG sets a car on fire on the host");
    clearInterval(aim);
    await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    await until(guest, () => window.__op2.ctx.world.objects.cars.cars[3].stage >= 2, null, 'The guest sees it burn');
    await shot(guest, 'guest-burning');
    for (const page of pages) await until(page, () => window.__op2.ctx.world.objects.cars.cars[3].stage === 3, null, 'It goes up on both screens');
    await host.evaluate(() => { const { ctx } = window.__op2, { cars } = ctx.world.objects, c = cars.cars[2]; cars.blast(c.pos.clone().setY(1.7), 2, 200, 'structural_collapse', true); });
    await until(host, () => window.__op2.ctx.world.objects.cars.cars.every(c => !c.body && c.stage !== 2), null, 'All of them come to rest');
    const now = await agree(pages, cars, 'Every hit car, its parts and its place');
    check(now.length >= 2, 'Two cars are damaged', now);
    const booms = await Promise.all(pages.map(p => p.evaluate(() => window.__op2.ctx.world.objects.cars.stats.booms)));
    check(booms[0] === booms[1], 'As many explosions on both', booms);
    await teleport(guest, [15, 0.1, 44.5], 0); await lookAt(guest, [10, 0.7, 50]);
    await sleep(400);
    await shot(guest, 'guest-wreck');
    await teleport(guest, [17.75, 0.1, 29], 0);
    const cut = async (end, x, y, what) => {
      const at = [x, y, 19.31];
      await lookAt(guest, at);
      await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', true));
      const hold = setInterval(() => { lookAt(guest, at).catch(() => {}); }, 100);
      for (const page of [host, guest]) await until(page, end => window.__op2.ctx.world.objects.cradles.all[0].ends[end].cable <= 0, end, `${what}: ${page === host ? 'the host' : 'the guest'} has it cut`);
      clearInterval(hold);
      await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
      for (const page of [host, guest]) await until(page, () => { const c = window.__op2.ctx.world.objects.cradles.all[0]; return !c.body && !c.goal; }, null, `${what}: it comes to rest`);
      return agree([host, guest], platforms, `${what}: the platform is in the same place for both`);
    };
    await cut(1, 22.25, 8.6, "A guest's SMG cuts the right cable");
    const seen = async name => {
      await teleport(host, [24, 0.1, 29.5], 0); await teleport(guest, [22.5, 0.1, 29.5], 0);
      for (const page of [host, guest]) await lookAt(page, [18.5, 3.4, 18.5]);
      await sleep(500);
      await shot(host, `host-${name}`); await shot(guest, `guest-${name}`);
    };
    await seen('platform-hangs');
    await teleport(guest, [17.75, 0.1, 29], 0);
    const down = await cut(0, 13.25, 9.9, "A guest's SMG cuts the left cable");
    check(down[0][7] < 3, 'The platform has come down', down[0]);
    await seen('platform-down');
    const late = await lateJoin(party, 'LATE-JOIN');
    await inMatch([late], 'crucible', true);
    await agree([host, late], cars, 'The friend who came late has the same cars');
    await agree([host, late], platforms, 'The friend who came late has the same platform');
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } finally {
    writeFileSync(`${outDir}/office-cars-evidence.json`, JSON.stringify(out, null, 2));
    for (const guest of party?.guests ?? []) await guest.close().catch(() => {});
  }
}
