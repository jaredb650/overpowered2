// The Commander's second version on every screen (docs/proposals/commander-2.md, "Co-op"). Endless Humans on the Kill House, a host and
// a guest: a cloaked man is cloaked for the guest, and nearly gone while he stands; the jammer box stands there for the guest and the
// guest's own gun breaks it; a man's red smoke goes up on the guest; the exosuit comes down for both, the guest's rounds hurt it on the
// host, its shells are marked for the guest, the guest breaks it, and the man on his knees wears the Commander's coat on both.
//   node tools/shot.mjs --port 5390 --dpr 2 --w 1440 --h 900 --wait 500 --timeout 500 --script tools/scripts/coop-commander.mjs --out tools/out/coop/world-b/commander.png
import { writeFileSync } from 'node:fs';
import { ahead, give, inMatch, kit, live, startParty, teleport } from './coop-kit.mjs';
import { lookAt, waits } from './coop-worldb-kit.mjs';
import { callHim, shootHim } from './lib/commander-exo.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const players = Number(process.env.COOP_PLAYERS ?? 2);
  const sim = process.env.COOP_SIM || undefined;
  const { check, progress, shot } = kit(outDir, `commander-${process.env.COOP_NET ?? 'loop'}-${players}p${sim ? '-badnet' : ''}`, out, sleep);
  const { until } = waits({ check, sleep });
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players, net: sim, out, progress, sleep });
    await live(party, { enemies: 1 });
    await inMatch(party.pages, 'outpost');
    const { guests, pages } = party, guest = guests[0];
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.cursor = ctx.waves.queue.length; ctx.waves.seat = 0; ctx.enemies.queued = 0;
      ctx.waves.phase = 'intermission'; ctx.waves.nextWaveIn = 1e6;
      for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e);
    });
    const base = await ahead(host, 9);
    const spot = (dx, dz) => host.evaluate(([b, dx, dz]) => {
      const { ctx } = window.__op2; const V = ctx.player.position.constructor;
      const p = new V(b[0] + dx, b[1], b[2] + dz); ctx.world.nav.nearest?.(p, 4, p); return [p.x, p.y, p.z];
    }, [base.at, dx, dz]);
    for (const page of pages) await teleport(page, base.spawn, base.yaw);

    // --- Two cloaked men, one walking and one standing, beside a plain one ----------------------------------------------------
    const men = await host.evaluate(spots => {
      const { ctx } = window.__op2; const o = ctx.enemies.outpost, c = o.commander; const V = ctx.player.position.constructor;
      return spots.map((at, i) => {
        const e = ctx.enemies.spawn('trooper', new V(...at)); const s = o.soldierOf(e);
        e.behaviours = []; e.attacks = []; e.mode = 'hold';
        if (i > 0) { const k = { s, on: false, still: i === 2, health: 1e9, loudAt: -99 }; c.cloakers.cloaks.push(k); c.cloakers.set(k, true); }
        c.cloakers.update = () => {};
        return e.uid;
      });
    }, [await spot(-2, 0), await spot(0, 0), await spot(2, 0)]);
    const cloaks = page => page.evaluate(men => men.map(uid => { const e = window.__op2.ctx.enemies.alive.find(x => x.uid === uid); return e ? !!e.char.cloak : null; }), men);
    await until(guest, men => { const v = men.map(uid => window.__op2.ctx.enemies.alive.find(x => x.uid === uid)?.char.cloak); return !v[0] && v[1] && v[2] && v[1] !== v[2]; }, men, 'The guest sees the plain man, and both cloaked men are cloaked', 30000);
    out.cloaks = { host: await cloaks(host), guest: await cloaks(guest) };
    await lookAt(guest, [(await spot(0, 0))[0], base.at[1] + 1.1, (await spot(0, 0))[2]]);
    await sleep(1200);
    await shot(guest, 'guest-cloaks');
    await host.evaluate(() => { const { ctx } = window.__op2; ctx.enemies.outpost.commander.cloakers.cloaks.length = 0; for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e); });

    // --- The jammer box, broken by the guest's own rounds -----------------------------------------------------------------------
    const boxAt = await spot(0, 0);
    const box = await host.evaluate(at => { const { ctx } = window.__op2; const V = ctx.player.position.constructor; return ctx.enemies.outpost.commander.devices.jammer(new V(...at), 0).id; }, boxAt);
    await until(guest, id => window.__op2.ctx.enemies.outpost.commander.devices.live.some(d => d.id === id && d.kind === 'jammer' && d.model?.visible), box, 'The jammer box stands on the guest', 20000);
    await teleport(guest, [boxAt[0], boxAt[1], boxAt[2] + (base.spawn[2] > boxAt[2] ? 3.5 : -3.5)], base.yaw);
    await give(guest, 'smg');
    await lookAt(guest, [boxAt[0], boxAt[1] + 0.3, boxAt[2]]);
    await sleep(900);
    await shot(guest, 'guest-jammer');
    await guest.evaluate(() => { window.__op2.game.setState('playing'); window.__op2.ctx.weapons.refillMagazines(); window.__op2.ctx.input.simulate('fire', true); });
    const aimer = setInterval(() => { lookAt(guest, [boxAt[0], boxAt[1] + 0.3, boxAt[2]]).catch(() => {}); }, 100);
    try { await until(host, id => !window.__op2.ctx.enemies.outpost.commander.devices.live.some(d => d.id === id), box, "The guest's rounds break it on the host", 30000); }
    finally { clearInterval(aimer); await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', false)); }
    await until(guest, () => window.__op2.ctx.enemies.outpost.commander.devices.live.length === 0, null, 'And it is gone on the guest', 20000);

    // --- Red smoke out of a man's hand ----------------------------------------------------------------------------------------
    for (const page of pages) await teleport(page, base.spawn, base.yaw);
    await guest.evaluate(() => {
      const { ctx } = window.__op2; window.__red = { puffs: 0, thrown: 0 };
      const smoke = ctx.fx.smoke.bind(ctx.fx);
      ctx.fx.smoke = (at, color, ...rest) => { const r = (color >> 16) & 255, g = (color >> 8) & 255; if (r > 120 && g < 90) window.__red.puffs++; return smoke(at, color, ...rest); };
      const copy = ctx.combat.spawnCopy.bind(ctx.combat);
      ctx.combat.spawnCopy = (spec, id) => { if (spec.trail === 'marker') window.__red.thrown++; return copy(spec, id); };
    });
    const from = await spot(3, 0), to = await spot(-1, 3);
    await lookAt(guest, [to[0], to[1] + 1, to[2]]);
    await host.evaluate(([from, to]) => {
      const { ctx } = window.__op2; const o = ctx.enemies.outpost, c = o.commander; const V = ctx.player.position.constructor;
      const e = ctx.enemies.spawn('trooper', new V(...from)); e.behaviours = []; e.attacks = []; e.mode = 'hold';
      c.thrower.start(o.soldierOf(e), new V(...to), true, at => { c.mortars.target.copy(at); c.mortars.count = 4; c.mortars.startSmoke(4); });
    }, [from, to]);
    await until(guest, () => window.__red.thrown > 0, null, 'The canister flies on the guest', 15000);
    await until(guest, () => window.__red.puffs > 5, null, 'The red smoke goes up on the guest', 15000);
    await sleep(500);
    await shot(guest, 'guest-red-smoke');
    await sleep(6000);
    await host.evaluate(() => { const { ctx } = window.__op2; for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e); });

    // --- The exosuit ----------------------------------------------------------------------------------------------------------
    await callHim(host, sleep);
    const suit = page => page.evaluate(() => { const x = window.__op2.ctx.enemies.outpost.commander.person.exo; return x && { stage: x.stage, at: x.position.toArray().map(n => +n.toFixed(2)), health: x.health, max: x.maxHealth, bar: document.querySelector('.bs-name')?.textContent ?? null }; });
    await until(guest, () => { const x = window.__op2.ctx.enemies.outpost.commander.person.exo; return !!x?.targetable; }, null, 'The suit is on the guest', 20000);
    await sleep(1500);
    const [a, b] = await Promise.all([suit(host), suit(guest)]);
    out.suit = { host: a, guest: b };
    check(Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) < 2.5, 'It stands in the same place on both', out.suit);
    check(b.bar === 'The Commander', 'The guest has his bar', b);
    // Behind and beside him, at his cockpit, with a clear line. He keeps moving, so the guest is put there again before every burst.
    const face = () => guest.evaluate(() => {
      const { ctx } = window.__op2; const x = ctx.enemies.outpost.commander.person.exo; const V = ctx.player.position.constructor;
      const c = new V(x.position.x, x.position.y + 2.2, x.position.z);
      for (let i = 0; i < 16; i++) {
        const t = x.torsoYaw + Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.39;
        const at = new V(x.position.x + Math.sin(t) * 7, x.position.y, x.position.z + Math.cos(t) * 7);
        const eye = at.clone(); eye.y += 1.6; const dir = c.clone().sub(eye); const far = dir.length();
        if (ctx.physics.raycast(eye, dir.divideScalar(far), far - 2.5, 1)) continue;
        ctx.player.teleport(at, 0); return true;
      }
      return false;
    });
    const aim = () => guest.evaluate(() => {
      const { ctx } = window.__op2; const x = ctx.enemies.outpost.commander.person.exo;
      const dx = x.position.x - ctx.player.eye.x, dy = x.position.y + 2.2 - ctx.player.eye.y, dz = x.position.z - ctx.player.eye.z;
      ctx.player.yaw = Math.atan2(-dx, -dz); ctx.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    });
    await give(guest, 'smg');
    await face(); await sleep(300); await aim(); await sleep(200);
    await shot(guest, 'guest-exosuit');
    const burst = async ms => {
      await face(); await sleep(150);
      await guest.evaluate(() => { window.__op2.game.setState('playing'); window.__op2.ctx.weapons.refillMagazines(); window.__op2.ctx.input.simulate('fire', true); });
      for (const end = Date.now() + ms; Date.now() < end;) { await aim(); await sleep(60); }
      await guest.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    };
    const whole = (await suit(host)).health;
    for (let i = 0; i < 6 && (await suit(host)).health >= whole; i++) await burst(900);
    const hurt = (await suit(host)).health;
    check(hurt < whole, "The guest's rounds hurt the suit on the host", { whole, hurt });
    await sleep(600);
    check(Math.abs((await suit(guest)).health - (await suit(host)).health) < whole * 0.05, 'And the guest reads the same health', { host: await suit(host), guest: await suit(guest) });
    // Nearly broken, so the guest's next burst does it.
    await host.evaluate(() => { const x = window.__op2.ctx.enemies.outpost.commander.person.exo; x.health = 5; });
    for (let i = 0; i < 10 && (await suit(host)).stage.startsWith('rooftop'); i++) await burst(900);
    check(!(await suit(host)).stage.startsWith('rooftop'), 'The guest breaks it', await suit(host));
    await until(host, () => window.__op2.ctx.enemies.outpost.commander.person.body?.alive === true, null, 'The man is thrown clear of it', 30000);
    const pilot = await host.evaluate(() => window.__op2.ctx.enemies.outpost.commander.person.body.uid);
    const coat = page => page.evaluate(uid => { const e = window.__op2.ctx.enemies.alive.find(x => x.uid === uid); return e ? (e.char.archetype ?? e.char.model?.id ?? e.char.id ?? null) : null; }, pilot);
    await until(guest, uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), pilot, 'He is on the guest', 20000);
    await sleep(1200);
    out.coat = { host: await coat(host), guest: await coat(guest) };
    check(out.coat.host !== null && JSON.stringify(out.coat.host) === JSON.stringify(out.coat.guest), 'In the same coat', out.coat);
    await guest.evaluate(uid => {
      const { ctx } = window.__op2; const e = ctx.enemies.alive.find(x => x.uid === uid); const V = ctx.player.position.constructor;
      for (let i = 0; i < 12; i++) {
        const t = i / 12 * Math.PI * 2; const at = new V(e.position.x + Math.cos(t) * 3.4, e.position.y, e.position.z + Math.sin(t) * 3.4);
        const eye = at.clone(); eye.y += 1.6; const dir = e.center.clone().sub(eye); const far = dir.length();
        if (!ctx.physics.raycast(eye, dir.divideScalar(far), far - 0.8, 1)) { ctx.player.teleport(at, 0); return; }
      }
    }, pilot);
    await sleep(400);
    const c = await guest.evaluate(uid => window.__op2.ctx.enemies.alive.find(x => x.uid === uid)?.center.toArray(), pilot);
    if (c) await lookAt(guest, c);
    await sleep(500);
    await shot(guest, 'guest-pilot');
    for (let i = 0; i < 20 && !(await host.evaluate(() => window.__op2.ctx.enemies.outpost.commander.person.dead)); i++) await shootHim(guest, pilot, 600, sleep);
    check(await host.evaluate(() => window.__op2.ctx.enemies.outpost.commander.person.dead), 'The guest finishes him');
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/commander-evidence.json`, JSON.stringify(out, null, 2));
    for (const g of party?.guests ?? []) await g.close().catch(() => {});
  }
}
