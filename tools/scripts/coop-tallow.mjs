// Co-op proof: a guest sees the Tallow zombies the host's Crucible brings (enemies/rules.ts TALLOW_IDS), each as itself in
// its own model, not as a husk or its stand-in, and sees the Spitter's acid land.
//
//   node tools/shot.mjs --port <port> --w 1440 --h 900 --dpr 2 --wait 500 --timeout 400 --script tools/scripts/coop-tallow.mjs --out <dir>/tallow.png
//   COOP_NET=loop|rtc
import { ahead, calm, kit, live, spawn, startParty, teleport } from './coop-kit.mjs';

const TALLOW = ['turned_bailiff', 'hound', 'spitter', 'bloater', 'lurker', 'howler', 'butcher'];

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'coop-tallow', out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 2, out, progress, sleep });
    for (const page of party.pages) page.on('pageerror', e => out.errors.push(`${page === host ? 'host' : 'guest'}: ${String(e).slice(0, 300)}`));
    for (const page of party.pages) page.on('console', m => { if (m.type() === 'error' && !/WebSocket connection to 'wss:/.test(m.text())) out.errors.push(`console: ${m.text().slice(0, 300)}`); });
    await live(party, { enemies: 1 });
    await calm(host);
    const guest = party.guest;
    for (const page of party.pages) await page.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
    await host.evaluate(() => { window.__op2.ctx.waves.nextWaveIn = 1e9; });
    // Both players at the spawn, side by side, looking down the same line at the seven standing 13 m out, harmless.
    const spot = await ahead(host, 0);
    await teleport(host, [spot.at[0] + Math.cos(spot.yaw) * 1.5, spot.at[1], spot.at[2] - Math.sin(spot.yaw) * 1.5], spot.yaw);
    await teleport(guest, [spot.at[0] - Math.cos(spot.yaw) * 1.5, spot.at[1], spot.at[2] + Math.sin(spot.yaw) * 1.5], spot.yaw);
    const uids = {};
    for (let i = 0; i < TALLOW.length; i++) {
      const [uid] = await spawn(host, TALLOW[i], 1, { ahead: 13, hold: true });
      uids[TALLOW[i]] = uid;
      // Spread along the line (spawn() puts one at the same spot each call).
      await host.evaluate(([uid, i, yaw]) => {
        const e = window.__op2.ctx.enemies.alive.find(b => b.uid === uid);
        e.position.x += Math.cos(yaw) * (i - 3) * 2.4; e.position.z -= Math.sin(yaw) * (i - 3) * 2.4;
        e.yaw = yaw;
      }, [uid, i, spot.yaw + Math.PI]);
    }
    await sleep(2500);
    const seen = async page => page.evaluate(() => window.__op2.ctx.enemies.alive.map(e => ({ uid: e.uid, id: e.id, model: e.char.archetype })));
    const onHost = await seen(host);
    const onGuest = await seen(guest);
    out.host = onHost;
    out.guest = onGuest;
    for (const id of TALLOW) {
      const g = onGuest.filter(e => e.id === id);
      check(g.length >= 1, `guest has the ${id}`, onGuest);
      check(g.every(e => e.model === id), `guest draws the ${id} in its own model`, g);
    }
    for (const page of party.pages) await page.evaluate(() => { const p = window.__op2.ctx.player; p.pitch = -0.06; });
    await shot(host, 'host');
    await shot(guest, 'guest');

    // The Spitter, let loose: its glob and puddle on the guest's screen.
    await host.evaluate(uid => {
      const { ctx } = window.__op2;
      for (const e of [...ctx.enemies.alive]) if (e.uid !== uid) ctx.enemies.withdraw(e);
    }, uids.spitter);
    await host.evaluate(uid => {
      const { ctx } = window.__op2;
      const e = ctx.enemies.alive.find(b => b.uid === uid);
      // A fresh one with its brain: the held one had its attacks taken away.
      const at = e.position.clone();
      ctx.enemies.withdraw(e);
      window.__spit = ctx.enemies.spawn('spitter', at);
    }, uids.spitter);
    // The guest takes the acid from here on (the glob's blast, then the puddle's ticks, both as the host's `hurt`).
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = false;
      window.__acid = { projectiles: 0, puddles: 0, health: [] };
      let next = 0;
      const tick = () => {
        requestAnimationFrame(tick);
        const pr = ctx.combat.projectiles;
        window.__acid.projectiles = Math.max(window.__acid.projectiles, pr.live.filter(p => p.live && p.kind === 'acid').length);
        window.__acid.puddles = Math.max(window.__acid.puddles, pr.acid.activeCount);
        if (ctx.time.elapsed >= next) { next = ctx.time.elapsed + 0.25; window.__acid.health.push(Math.round(ctx.player.health)); }
      };
      requestAnimationFrame(tick);
    });
    let guestShot = false;
    for (let i = 0; i < 80 && !guestShot; i++) {
      await sleep(150);
      const phase = await host.evaluate(() => window.__spit?.attackPhase);
      if (phase === 'active' || phase === 'recover') {
        await sleep(350);
        await shot(guest, 'guest-acid');
        await shot(host, 'host-acid');
        guestShot = true;
      }
    }
    await sleep(1500);
    await shot(guest, 'guest-puddle');
    out.acid = await guest.evaluate(() => window.__acid);
    out.hostPuddles = await host.evaluate(() => window.__op2.ctx.combat.projectiles.acid.activeCount);
    check(guestShot, 'the Spitter threw while the guest watched');
    check(out.acid.projectiles > 0, 'the guest saw the glob in flight', out.acid);
    check(out.acid.puddles > 0, 'the guest saw the puddle', out.acid);
  } catch (error) {
    out.errors.push(String(error?.stack ?? error).slice(0, 1200));
  } finally {
    for (const page of party?.pages ?? []) if (page !== host) await page.close().catch(() => {});
  }
  console.error('[coop-tallow]', JSON.stringify({ checks: out.checks.length, errors: out.errors, acid: out.acid, shots: out.screenshots, guest: out.guest }));
  return out;
}
