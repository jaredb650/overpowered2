// Co-op proof: the spotter drone (enemies/outpost/spotter.ts, net/world/spotter.ts). The host's drone flies on the guest's screen
// where the host has it, lights up as it finds the guest, a guest's rounds and a guest's blast bring it down on both screens and pay
// the guest alone, and a player who joins late sees the next one.
//
//   node tools/shot.mjs --port <yours> --url "/" --timeout 600 --script tools/scripts/coop-spotter.mjs --out tools/out/<you>/coop.png
import { calm, fresh, inMatch, kit, lateGuest, live, startParty, teleport } from './coop-kit.mjs';

const wait = (page, fn, arg = null, timeout = 30000) => page.waitForFunction(fn, arg, { timeout, polling: 50 });
const drone = page => page.evaluate(() => {
  const d = window.__op2.ctx.enemies.outpost.spotter.all.find(x => x.phase !== 'off');
  return d ? { id: d.id, phase: d.phase, at: d.pos.toArray(), lock: d.show.lock, found: d.show.found, shown: d.rig.shown, hp: d.hp } : null;
});
const score = page => page.evaluate(() => window.__op2.ctx.progression.score);
const apart = (a, b) => Math.hypot(...a.at.map((n, i) => n - b.at[i]));

export default async function (host, { outDir, sleep }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'spotter', out, sleep);
  const party = await startParty(host, { mode: 'outpost', players: 2, progress, sleep, out });
  await live(party, { enemies: 2 });
  // Off in co-op until these pass (core/coop.ts `livelySquads`): on here.
  await Promise.all(party.pages.map(p => p.evaluate(async () => { (await import('/src/core/devflags.ts')).DevFlags.squadsInCoop = true; })));
  const { guest } = party;
  await calm(host);
  // One quiet squad, both players out of its way, and nobody looked for until the proof says so.
  const base = await host.evaluate(() => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost;
    ctx.waves.update = () => {};
    for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e);
    const at = ctx.player.position.clone().set(0, 0, 0);
    ctx.world.nav.nearest(at, 6, at);
    o.formSquad(3, at);
    for (let i = 0; i < 3; i++) { const p = at.clone(); p.x += i * 1.3; ctx.world.nav.nearest(p, 3, p); const e = ctx.enemies.spawn('trooper', p); e.attacks = []; }
    window.__gather = o.spotter.gather.bind(o.spotter);
    o.spotter.gather = () => 0;
    // The men see the players all the while, which would call it home.
    o.spotter.command = () => {};
    return at.toArray();
  });
  await teleport(guest, [base[0] + 8, 0.1, base[2] + 22], 0);
  await sleep(600);
  const fly = () => host.evaluate(() => window.__op2.ctx.enemies.outpost.spotter.launchNow());

  check('the host sends one up', await fly());
  await wait(guest, () => window.__op2.ctx.enemies.outpost.spotter.active);
  await sleep(5000);
  const far = [];
  for (let i = 0; i < 12; i++) { const [a, b] = await Promise.all([drone(host), drone(guest)]); if (a && b) far.push(apart(a, b)); await sleep(150); }
  check('the guest draws it where the host has it (within 1.2 m)', far.length >= 10 && Math.max(...far) < 1.2, { most: +Math.max(...far).toFixed(2), n: far.length });

  // It is let look, for the guest only.
  await host.evaluate(() => {
    const { ctx } = window.__op2, sp = ctx.enemies.outpost.spotter;
    sp.gather = () => { const n = window.__gather(); for (let i = 0; i < n; i++) if (sp.seen[i] !== ctx.enemies.outpost.w.player) { sp.seen[0] = sp.seen[i]; sp.scale[0] = 1; sp.seen.length = 1; return 1; } return 0; };
    ctx.enemies.outpost.intel.report(ctx.player.position.clone().set(...[...ctx.coop.remotes.values()][0].char.root.position.toArray()), ctx.time.elapsed, true);
  });
  await wait(host, () => window.__op2.ctx.enemies.outpost.spotter.all.some(d => d.show.found), null, 60000);
  await wait(guest, () => window.__op2.ctx.enemies.outpost.spotter.all.some(d => d.show.found), null, 3000);
  const told = await host.evaluate(() => { const o = window.__op2.ctx.enemies.outpost, r = [...window.__op2.ctx.coop.remotes.values()][0].char.root.position; return o.intel.position.distanceTo(r); });
  check('it finds the guest, and the squads are told where the guest is', told < 3, { metres: +told.toFixed(2) });
  await guest.evaluate(() => { const { ctx } = window.__op2, d = ctx.enemies.outpost.spotter.all.find(x => x.alive), p = ctx.player, t = d.center; p.yaw = Math.atan2(p.position.x - t.x, p.position.z - t.z); p.pitch = Math.atan2(t.y - p.eye.y, Math.hypot(t.x - p.eye.x, t.z - p.eye.z)); });
  await fresh(guest, 4);
  await shot(guest, 'found-guest');

  const before = await Promise.all([score(host), score(guest)]);
  await guest.evaluate(async () => {
    const { ctx } = window.__op2, sp = ctx.enemies.outpost.spotter;
    for (let i = 0; i < 40; i++) {
      const d = sp.all.find(x => x.alive);
      if (!d) return;
      const from = d.center.clone(); from.x += 2.5; from.y -= 1;
      ctx.combat.fireRay(from, d.center.clone().sub(from).normalize(), { damage: 15, source: 'smg', team: 'player', tracer: 'bullet' });
      await new Promise(r => setTimeout(r, 120));
    }
  });
  await wait(host, () => !window.__op2.ctx.enemies.outpost.spotter.active, null, 8000);
  await sleep(4000);
  const [ha, ga] = [await drone(host), await drone(guest)];
  check('a guest\'s rounds bring it down, and it lies as a wreck on both screens', ha?.phase === 'wreck' && ga?.phase === 'wreck', { ha, ga });
  const after = await Promise.all([score(host), score(guest)]);
  check('the guest is paid 50 and the host nothing', after[1] - before[1] === 50 && after[0] === before[0], { before, after });

  // The next: a guest's blast, and a player who was not there when it went up.
  await host.evaluate(() => { const sp = window.__op2.ctx.enemies.outpost.spotter; sp.gather = () => 0; sp.readyAt = 0; });
  check('another goes up', await fly());
  const late = await lateGuest(party);
  await inMatch([late], party.mode.contract);
  await wait(late, () => window.__op2.ctx.enemies.outpost.spotter.active, null, 30000).catch(() => {});
  await sleep(1500);
  const [h2, l2] = await Promise.all([drone(host), drone(late)]);
  check('a player who joins late sees it where it is', !!h2 && !!l2 && h2.id === l2.id && apart(h2, l2) < 1.5, { h2, l2 });
  const paid = await Promise.all([score(host), score(guest)]);
  await guest.evaluate(() => { const { ctx } = window.__op2, d = ctx.enemies.outpost.spotter.all.find(x => x.alive); ctx.combat.explode(d.center.clone(), { radius: 5, damage: 150, kind: 'grenade', source: 'grenade', team: 'player' }); });
  await wait(host, () => !window.__op2.ctx.enemies.outpost.spotter.active, null, 8000);
  await sleep(500);
  const paidAfter = await Promise.all([score(host), score(guest)]);
  check('a guest\'s blast brings it down and pays the guest', paidAfter[1] - paid[1] >= 50 && paidAfter[0] === paid[0], { paid, paidAfter });
  out.stats = await Promise.all([host, guest, late].map(p => p.evaluate(() => window.__op2.ctx.coop.world.spotters.stats)));
  return out;
}
