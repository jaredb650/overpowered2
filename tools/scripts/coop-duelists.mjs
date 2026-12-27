// Co-op proof: Overtime's two swordsmen (docs/notes/duelists.md) on two live pages, host and guest.
//   node tools/shot.mjs --port <PORT> --url "/" --script tools/scripts/coop-duelists.mjs --out tools/out/<job>/coop-duelists.png --timeout 400
// The guest sees each man dressed, armoured, with his bar and in the host's move; parries a blow on their own screen and the
// host staggers him; holds one; has a swing met and feels it; sees plates go and the second wind; and the last of him.
import { calm, fresh, kit, live, resetNet, startParty, teleport } from './coop-kit.mjs';

const wait = (page, fn, arg = null, timeout = 20000) => page.waitForFunction(fn, arg, { timeout, polling: 50 });

export default async function (host, { outDir, sleep }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'coop-duelists', out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players: 2, net: process.env.COOP_SIM ?? '', progress, sleep, out });
    await live(party, { enemies: 2 });
    const { guest, pages } = party;
    await Promise.all(pages.map(p => p.evaluate(async () => {
      const { ctx } = window.__op2;
      await ctx.characters.load(['ot_retainer', 'ot_incumbent']);
      ctx.player.modifiers.invulnerable = false;
      ctx.player.maxHealth = ctx.player.health = 1e6;
      ctx.weapons.owned.add('sword');
      ctx.weapons.switchTo('sword');
    })));
    await calm(host);
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.enterOvertime();
      ctx.waves.update = () => ctx.waves.overtimeLoop.duelists.update(ctx.time.dt);
    });
    await resetNet(host);
    // The guest is the nearer of the two: he is theirs to fight.
    await Promise.all([teleport(host, [-1.5, 0, 9.5], 0), teleport(guest, [5.3, 0, 4.5], 0)]);
    await sleep(400);

    for (const id of ['retainer', 'incumbent']) {
      progress(`${id}: dressed on the guest`);
      await host.evaluate(id => {
        const { ctx } = window.__op2, V = ctx.player.position.constructor;
        const d = (window.__d = ctx.waves.overtimeLoop.duelists.spawnAt(id, new V(5.3, 0, 1)));
        d.fencer.state = 'stalk';
        d.fencer.rest = 1e9;
        d.fencer.act = null;
      }, id);
      await wait(guest, () => window.__op2.ctx.coop.world.duelists.copies.size === 1, null, 15000);
      await sleep(700);
      const seen = await guest.evaluate(() => {
        const c = [...window.__op2.ctx.coop.world.duelists.copies.values()][0];
        const e = c.enemy;
        return { archetype: e.char.archetype, name: e.displayName, plates: e.plates.filter(p => p.mesh.visible).length, bar: e.bossSegments?.map(s => s.label), sword: c.look.sword.visible, move: !!e.char.anim.move, pos: e.position.toArray() };
      });
      const truth = await host.evaluate(() => ({ pos: window.__d.e.position.toArray(), plates: window.__d.e.plates.length, archetype: window.__d.e.char.archetype }));
      const off = Math.hypot(seen.pos[0] - truth.pos[0], seen.pos[2] - truth.pos[2]);
      check(seen.archetype === truth.archetype && seen.plates === truth.plates && seen.bar?.length === 2 && seen.sword && seen.move && off < 1, `${id}: the guest has him, armoured, with his bar, where the host has him`, { seen, truth, off });
      await guest.evaluate(() => { const { ctx } = window.__op2, P = ctx.player; const c = [...ctx.coop.world.duelists.copies.values()][0]; const to = c.enemy.center.clone().sub(P.eye); P.yaw = Math.atan2(-to.x, -to.z); P.pitch = 0; });
      await fresh(guest, 4);
      await shot(guest, `${id}-guest`);

      // A blow at the guest, parried there: he reels here.
      const act = id === 'retainer' ? 'kesa' : 'sweepR';
      progress(`${id}: the guest parries`);
      await guest.evaluate(() => {
        const { ctx } = window.__op2, P = ctx.player, net = ctx.coop.world.duelists;
        window.__bot = { parry: true, block: false, log: [] };
        const tick = () => {
          requestAnimationFrame(tick);
          const c = [...net.copies.values()][0];
          if (!c) return;
          const to = c.enemy.center.clone().sub(P.eye);
          P.yaw = Math.atan2(-to.x, -to.z); P.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)) * 0.5;
          const B = window.__bot;
          ctx.input.simulate('aim', B.block || (B.until ?? 0) > performance.now());
          const m = c.enemy.char.anim.move;
          const at = { kesa: 0.5, sweepR: 0.79 }[m?.clip?.name];
          if (B.until && performance.now() > B.until + 250) B.until = 0;
          if (B.parry && at && m.t > at - 0.13 && m.t < at && !B.until) { B.until = performance.now() + 60; B.log.push(+m.t.toFixed(3)); }
        };
        requestAnimationFrame(tick);
      });
      // The katana out of its sheath first: a blade on the hip turns nothing.
      await guest.evaluate(() => { const i = window.__op2.ctx.input; i.simulate('fire', true); setTimeout(() => i.simulate('fire', false), 60); });
      await sleep(1100);
      await host.evaluate(() => { const d = window.__d; d.fencer.state = 'stalk'; d.fencer.act = null; d.fencer.rest = 1e9; d.fencer.queue = []; d.fencer.composure = 0; });
      await sleep(300);
      const parried = await host.evaluate(async act => {
        const d = window.__d, { ctx } = window.__op2, m = ctx.waves.overtimeLoop.duelists;
        const before = m.stats.parry;
        const seen = [];
        const strike = d.strike.bind(d);
        d.strike = s => { seen.push(['strike', s.at, ...m.players().map(p => [p === ctx.player ? 'host' : 'guest', +p.position.distanceTo(d.e.position).toFixed(2), p.state, p.alive, 'cos ' + ((Math.sin(d.e.yaw) * (p.position.x - d.e.position.x) + Math.cos(d.e.yaw) * (p.position.z - d.e.position.z)) / Math.hypot(p.position.x - d.e.position.x, p.position.z - d.e.position.z)).toFixed(2), 'clear ' + m.clear(d.e.center, p.position.clone().setY(p.position.y + 1)), 'sees ' + d.sense.sees])]); strike(s); };
        const hurt = m.hurt.bind(m);
        m.hurt = (p, id, from) => { const r = hurt(p, id, from); seen.push(['hurt', id, r]); return r; };
        d.fencer.queue = [];
        d.fencer.begin(act);
        const t0 = performance.now();
        while (performance.now() - t0 < 6000) { await new Promise(r => requestAnimationFrame(r)); if (m.stats.parry > before) break; }
        m.hurt = hurt; d.strike = strike;
        return { seen, parry: m.stats.parry - before, state: d.fencer.state, composure: Math.round(d.fencer.composure), stats: { ...m.stats }, target: d.e.quarry === ctx.player ? 'host' : 'guest', net: ctx.coop.world.duelists.stats };
      }, act);
      const bot = await guest.evaluate(() => window.__bot.log);
      check(parried.parry >= 1 && parried.composure > 10, `${id}: a parry on the guest's screen staggers the host's man`, { parried, bot });

      progress(`${id}: the guest holds one on their guard`);
      await guest.evaluate(() => { window.__bot.parry = false; window.__bot.block = true; });
      await sleep(1600);
      const held = await host.evaluate(async act => {
        const d = window.__d, m = window.__op2.ctx.waves.overtimeLoop.duelists;
        const before = m.stats.block + m.stats.broken;
        d.fencer.state = 'stalk'; d.fencer.rest = 1e9; d.fencer.queue = [];
        d.fencer.begin(act);
        const t0 = performance.now();
        while (performance.now() - t0 < 6000) { await new Promise(r => requestAnimationFrame(r)); if (m.stats.block + m.stats.broken > before) break; }
        return { held: m.stats.block + m.stats.broken - before, stats: { ...m.stats } };
      }, act);
      const strain = await guest.evaluate(() => window.__op2.ctx.weapons.bladeGuard.strain);
      check(held.held >= 1 && strain > 0, `${id}: a blow held on the guest's guard strains it`, { held, strain });

      progress(`${id}: his blade meets the guest's`);
      await guest.evaluate(() => { window.__bot.block = false; window.__arms = []; const w = window.__op2.ctx.weapons; const f = w.bladeMet.bind(w); w.bladeMet = how => { window.__arms.push(how); f(how); }; });
      await host.evaluate(() => { const d = window.__d; d.fencer.state = 'stalk'; d.fencer.act = null; d.fencer.rest = 1e9; d.fencer.lights = 0; });
      for (let i = 0; i < 4; i++) {
        await guest.evaluate(() => { const i = window.__op2.ctx.input; i.simulate('fire', true); setTimeout(() => i.simulate('fire', false), 40); });
        await sleep(420);
      }
      const arms = await guest.evaluate(() => window.__arms);
      check(arms.length > 0, `${id}: a guest whose swing he met feels it`, { arms });

      progress(`${id}: plates, second wind, the end`);
      const gone = await host.evaluate(async () => {
        const d = window.__d, { ctx } = window.__op2;
        d.fencer.rest = 1e9;
        const plate = d.e.plates[2];
        ctx.enemies.applyDamage(d.e, { amount: 1e5, type: 'explosive', source: 'rocket', point: d.e.center.clone(), dir: d.e.center.clone().set(0, 0, -1), force: 10, region: 'chest', reach: 0.5, blastKind: 'rocket' });
        d.kindled();
        await new Promise(r => setTimeout(r, 900));
        return { intact: d.e.plates.filter(p => p.hp > 0).length, health: Math.round(d.e.health), plate: !!plate };
      });
      const copy = await guest.evaluate(() => { const c = [...window.__op2.ctx.coop.world.duelists.copies.values()][0]; return { intact: c?.enemy.plates.filter(p => p.mesh.visible).length, hot: c?.hot }; });
      check(copy.intact === gone.intact && copy.hot === true, `${id}: plates gone and the blade alight on both screens`, { gone, copy });
      await fresh(guest, 4);
      await shot(guest, `${id}-hot-guest`);
      await host.evaluate(() => { const d = window.__d; window.__op2.ctx.enemies.applyDamage(d.e, { amount: 1e6, type: 'true', source: 'test', point: d.e.center.clone(), dir: d.e.center.clone().set(0, 0, -1), force: 10, region: 'chest' }); });
      await wait(guest, () => window.__op2.ctx.coop.world.duelists.copies.size === 0, null, 8000).catch(() => {});
      const end = await Promise.all([host.evaluate(() => window.__op2.ctx.waves.overtimeLoop.duelists.duels.length), guest.evaluate(() => window.__op2.ctx.coop.world.duelists.copies.size)]);
      check(end[0] === 0 && end[1] === 0, `${id}: he is gone from both`, { end });
      await guest.evaluate(() => { window.__bot.parry = false; });
      await sleep(600);
    }
  } catch (error) {
    out.errors.push(String(error?.stack ?? error));
  }
  out.ok = out.errors.length === 0;
  console.log(`[coop-duelists] ${out.ok ? 'PASS' : 'FAIL'}: ${out.checks.length} checks passed`);
  for (const c of out.checks) console.log(`  ok  ${typeof c === 'string' ? c : JSON.stringify(c)}`);
  for (const e of out.errors) console.log('  ERR ' + e.slice(0, 600));
  return out;
}
