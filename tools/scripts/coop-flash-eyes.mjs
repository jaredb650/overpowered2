// Co-op: a flashbang on a guest, judged by the guest's own eyes, with and without Glare Shutters; and a guest throwing back
// or parrying an enemy flashbang. The host accepts an in-time return and flashes once at the returned projectile's burst.
//
//   node tools/shot.mjs --port <yours> --w 960 --h 540 --wait 500 --timeout 400 --script tools/scripts/coop-flash-eyes.mjs \
//     --out tools/out/flash-eyes/coop.png
import { writeFileSync } from 'node:fs';
import { live, setNet, startParty } from './coop-kit.mjs';

export default async function (host, { sleep, outDir }) {
  const out = { checks: [] };
  const check = (ok, what, data) => { out.checks.push({ ok: !!ok, what, ...(ok ? {} : { data }) }); };
  const progress = m => console.error(`[coop-flash-eyes] ${m}`);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', players: 2, out, progress, sleep });
    await live(party, { enemies: 1 });
    const guest = party.guest;
    // Quiet world: no squads, the host far from the guest.
    await host.evaluate(() => { const { ctx } = window.__op2; ctx.waves.update = () => {}; for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw?.(e); });
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      const p = ctx.player;
      p.teleport(p.position.clone().set(-14.5, 0.1, -29.5), -Math.PI / 2);
      p.pitch = 0;
      window.__eyes = () => ({ ...ctx.enemies.outpost.suppression.last, blind: ctx.enemies.outpost.suppression.blind });
    });
    await host.evaluate(() => { const { ctx } = window.__op2; const p = ctx.player; p.teleport(p.position.clone().set(40, 0.1, 40), 0); });
    await sleep(800);

    // The host's bang 3 m in front of the guest's eyes (forward +x at yaw -pi/2).
    const bangAtGuest = async () => {
      const at = await guest.evaluate(() => { const e = window.__op2.ctx.player.eye; window.__op2.ctx.enemies.outpost.suppression.last.strength = 0; return [e.x + 3, e.y - 1, e.z]; });
      await host.evaluate(at => { const { ctx } = window.__op2; ctx.enemies.outpost.bang(new ctx.player.position.constructor(...at), null, false); }, at);
      await sleep(1200);
      return guest.evaluate(() => window.__eyes());
    };
    out.bare = await bangAtGuest();
    await sleep(6000);
    const fitted = await guest.evaluate(() => {
      const { ctx } = window.__op2;
      const l = ctx.progression.loadout;
      l.grant('glareShutters');
      while (l.openSlot('hardware')) { /* opened */ }
      l.fit('glareShutters', true);
      return ctx.player.flashStrengthScale;
    });
    out.shutters = await bangAtGuest();
    check(out.bare.strength > 0.8, 'bare: the guest facing a bang 3 m off is blinded hard on their own screen', out.bare);
    check(fitted === 0.4, 'the guest fits Glare Shutters', { fitted });
    check(out.shutters.strength > 0.2 && out.shutters.strength < out.bare.strength * 0.5, 'Glare Shutters: the same bang is under half as strong on the guest', out);
    check(out.shutters.seconds < out.bare.seconds * 0.5, 'Glare Shutters: and under half as long', out);
    await sleep(3000);

    // A guest throws back the copy of an enemy flashbang that lands at their feet.
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      window.__returned = [];
      window.__bangs = [];
      ctx.events.on('grenade:returned', r => window.__returned.push({ how: r.how, kind: r.kind }));
      ctx.events.on('flashbang:bang', b => window.__bangs.push(b.position.toArray()));
    });
    const guestEye = await guest.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.enemies.outpost.suppression.last.strength = 0;
      // The grenade events are the host's: a guest never fires `flashbang:bang` itself.
      window.__ownBang = null;
      ctx.events.on('flashbang:bang', b => { window.__ownBang = +b.position.distanceTo(ctx.player.eye).toFixed(2); });
      window.__seen0 = ctx.coop.world.warnings.seen.bangs;
      return ctx.player.eye.toArray();
    });
    await host.evaluate(eye => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      ctx.combat.spawnProjectile({ origin: new V(eye[0] + 1.2, eye[1] - 0.6, eye[2]), velocity: new V(0, 0, 0), kind: 'grenade', team: 'enemy', damage: 0,
        source: 'flashbang', gravity: -22, fuse: 1.6, lifetime: 2.6, trail: 'none', thrower: 0,
        explosion: { radius: 0.5, damage: 0, kind: 'grenade', scale: 0.4 } });
    }, guestEye);
    out.caught = await guest.evaluate(() => new Promise(done => {
      const { ctx } = window.__op2;
      const t0 = performance.now();
      const tick = () => {
        const p = ctx.player;
        const r = ctx.combat.throwBackGrenade(p.eye, p.forward, p.velocity, 1);
        if (r) { done({ flash: r.flash, ms: Math.round(performance.now() - t0) }); return; }
        if (performance.now() - t0 > 3000) { done(null); return; }
        requestAnimationFrame(tick);
      };
      tick();
    }));
    await sleep(2500);
    out.after = await host.evaluate(() => ({ returned: window.__returned, bangs: window.__bangs }));
    out.guestEyes = await guest.evaluate(() => ({ ...window.__eyes(), localBang: window.__ownBang, hostBangsDrawn: window.__op2.ctx.coop.world.warnings.seen.bangs - window.__seen0 }));
    const fromGuest = out.after.bangs.map(b => Math.hypot(b[0] - guestEye[0], b[1] - guestEye[1], b[2] - guestEye[2]));
    out.after.bangFromGuest = fromGuest;
    check(out.caught?.flash === true, 'the guest caught the copy of the flashbang', out.caught);
    check(out.after.returned.length === 1 && out.after.returned[0].how === 'throw' && out.after.returned[0].kind === 'flash', 'the host tells grenade:returned (throw, flash) once', out.after);
    check(out.after.bangs.length === 1 && fromGuest[0] > 6, 'one bang, banged by the host where the guest\'s throw went off, not at the guest\'s feet', out.after);
    check(out.guestEyes.localBang === null && out.guestEyes.hostBangsDrawn === 1, 'the guest sees the host’s one bang', out.guestEyes);

    await host.evaluate(() => {
      const { ctx } = window.__op2;
      window.__returned.length = 0;
      window.__bangs.length = 0;
      window.__parryBangs0 = ctx.coop.world.enemyFire.seen.guestBangs;
    });
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      window.__ownBang = null;
      window.__seen0 = ctx.coop.world.warnings.seen.bangs;
      window.__parryRequests = [];
      const world = ctx.coop.world;
      const send = world.projectileReturned.bind(world);
      world.projectileReturned = (id, how) => { window.__parryRequests.push(how); send(id, how); };
      ctx.weapons.give('sword');
      ctx.weapons.switchTo('sword');
    });
    await sleep(700);
    await guest.evaluate(() => window.__op2.ctx.input.simulate('aim', true));
    await guest.waitForFunction(() => window.__op2.ctx.weapons.guarding, null, { timeout: 10000 });
    const eyeParry = await guest.evaluate(() => window.__op2.ctx.player.eye.toArray());
    await host.evaluate(eye => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      ctx.combat.spawnProjectile({ origin: new V(eye[0] + 3.1, eye[1] - 0.35, eye[2]), velocity: new V(-12, 0, 0), kind: 'grenade',
        team: 'enemy', damage: 0, source: 'flashbang', fuse: 1.4, lifetime: 2.4, thrower: 42,
        explosion: { radius: 0.5, damage: 0, kind: 'grenade' } });
    }, eyeParry);
    await guest.evaluate(() => new Promise(done => {
      const { ctx } = window.__op2;
      const t0 = performance.now();
      const tick = () => {
        if (ctx.combat.projectiles.active.some(p => p.live && p.cosmetic && p.source === 'flashbang')) {
          ctx.input.simulate('fire', true);
          requestAnimationFrame(() => requestAnimationFrame(() => ctx.input.simulate('fire', false)));
          done();
          return;
        }
        if (performance.now() - t0 > 3000) { done(); return; }
        requestAnimationFrame(tick);
      };
      tick();
    }));
    await sleep(2600);
    out.parry = {
      host: await host.evaluate(() => ({
        returns: window.__returned, bangs: window.__bangs, acceptedBangs: window.__op2.ctx.coop.world.enemyFire.seen.guestBangs - window.__parryBangs0,
      })),
      guest: await guest.evaluate(() => {
        const { ctx } = window.__op2;
        ctx.input.simulate('aim', false);
        return { requests: window.__parryRequests, localBang: window.__ownBang, hostBangsDrawn: ctx.coop.world.warnings.seen.bangs - window.__seen0 };
      }),
    };
    check(out.parry.guest.requests.join(',') === 'slice', 'guest parry asks the host to return the flash through projret', out.parry);
    check(out.parry.host.returns.length === 1 && out.parry.host.returns[0].how === 'slice' && out.parry.host.returns[0].kind === 'flash',
      'host accepts one katana return and keeps it a flashbang', out.parry);
    check(out.parry.host.acceptedBangs === 1 && out.parry.host.bangs.length === 1 && out.parry.host.bangs[0][0] - eyeParry[0] > 6
      && out.parry.guest.hostBangsDrawn === 1 && out.parry.guest.localBang === null,
    'one accepted katana flash goes off downrange on both screens', out.parry);

    // Late: the guest's link is slow (700 ms), the host's flash has a short fuse. The guest sends its copy back, but the host's
    // goes off first: one bang (the host's, where its grenade was), the guest's return refused, its grenade gone without a bang.
    await sleep(5000);
    await setNet(guest, { lag: 700 });
    await host.evaluate(() => { window.__returned.length = 0; window.__bangs.length = 0; window.__guestBangs0 = window.__op2.ctx.coop.world.enemyFire?.seen?.guestBangs ?? null; });
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      window.__ownBang = null;
      window.__seen0 = ctx.coop.world.warnings.seen.bangs;
      window.__judged = 0;
      const sup = ctx.enemies.outpost.suppression;
      if (!sup.__wrapped) { const f = sup.flash.bind(sup); sup.flash = at => { window.__judged++; return f(at); }; sup.__wrapped = true; }
    });
    const eyeLate = await guest.evaluate(() => window.__op2.ctx.player.eye.toArray());
    await host.evaluate(eye => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      ctx.combat.spawnProjectile({ origin: new V(eye[0] + 1.2, eye[1] - 0.6, eye[2]), velocity: new V(0, 0, 0), kind: 'grenade', team: 'enemy', damage: 0,
        source: 'flashbang', gravity: -22, fuse: 0.35, lifetime: 1.4, trail: 'none', thrower: 0, explosion: { radius: 0.5, damage: 0, kind: 'grenade', scale: 0.4 } });
    }, eyeLate);
    out.lateCaught = await guest.evaluate(() => new Promise(done => {
      const { ctx } = window.__op2;
      const t0 = performance.now();
      const tick = () => {
        const p = ctx.player;
        const r = ctx.combat.throwBackGrenade(p.eye, p.forward, p.velocity, 1);
        if (r) { done({ flash: r.flash, ms: Math.round(performance.now() - t0) }); return; }
        if (performance.now() - t0 > 4000) { done(null); return; }
        requestAnimationFrame(tick);
      };
      tick();
    }));
    await sleep(6000);
    await setNet(guest, {});
    out.late = {
      host: await host.evaluate(() => ({ returned: window.__returned.length, bangs: window.__bangs.length })),
      guest: await guest.evaluate(() => {
        const { ctx } = window.__op2;
        const live = ctx.combat.projectiles?.live?.filter(p => p.live && p.kind === 'grenade').length ?? null;
        return { hostBangsDrawn: ctx.coop.world.warnings.seen.bangs - window.__seen0, judged: window.__judged, ownBang: window.__ownBang, liveGrenades: live };
      }),
    };
    check(out.lateCaught?.flash === true, 'late: the guest caught its copy before the host\'s went off on its screen', out.lateCaught);
    check(out.late.host.bangs === 1 && out.late.host.returned === 0, 'late: the host banged its own once and refused the return', out.late);
    check(out.late.guest.hostBangsDrawn === 1 && out.late.guest.judged === 1, 'late: the guest saw and was judged by one bang only', out.late);
    check(out.late.guest.ownBang === null && out.late.guest.liveGrenades === 0, 'late: the guest\'s own returned grenade went quietly', out.late);
  } catch (e) {
    out.error = String(e?.stack ?? e);
  }
  out.passed = !out.error && out.checks.every(c => c.ok);
  writeFileSync(`${outDir}/coop-flash-eyes.json`, JSON.stringify(out, null, 2));
  for (const p of party?.guests ?? []) await p.close().catch(() => {});
  return out;
}
