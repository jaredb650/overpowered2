// Stage 5N co-op proof: Overtime Strikes (shelling, strafe, rocket, bombs) on two live loopback pages.
// Proves: exact ground mark & seed sync within < 0.2 s, HUD warning chip on guest, Strafe Jet shoot-down
// cancellation from guest -> host -> guest, host-authoritative damage ONLY (0 guest self-damage),
// absolute roof safety under Kill House catwalk deck, and < 1,500 B/s Overtime bandwidth.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { calm, fresh, kit, live, resetNet, startParty, teleport } from './coop-kit.mjs';

const prefix = 'coop-overtime-strikes';
const PROOF_SHOTS_DIR = resolve('tools/out/coop/ot-3n5n');
const wait = (page, fn, arg = null, timeout = 20000) => page.waitForFunction(fn, arg, { timeout, polling: 60 });

async function savePair(host, guest, shot, name) {
  mkdirSync(PROOF_SHOTS_DIR, { recursive: true });
  await Promise.all([fresh(host, 4), fresh(guest, 4)]);
  await shot(host, `${name}-host`);
  await shot(guest, `${name}-guest`);
  for (const side of ['host', 'guest']) {
    const src = join(shot.outDir, `${prefix}-${name}-${side}.png`);
    const dst = join(PROOF_SHOTS_DIR, `${name}-${side}.png`);
    try { copyFileSync(src, dst); } catch { /* ignore */ }
  }
}

export default async function (host, { outDir, sleep }) {
  const out = { checks: [], errors: [], screenshots: [], syncSamples: [] };
  const { check, progress, shot } = kit(outDir, prefix, out, sleep);
  shot.outDir = outDir;
  let party;

  try {
    party = await startParty(host, {
      mode: 'outpost',
      players: 2,
      net: process.env.COOP_SIM ?? '',
      progress,
      sleep,
      out,
    });
    await live(party, { enemies: 2 });
    const { guest, pages } = party;

    // Pause waves, clear enemies, enter Overtime so OvertimeStrikes is active.
    for (const page of pages) {
      await page.evaluate(() => {
        const { ctx } = window.__op2;
        ctx.player.modifiers.invulnerable = true;
        ctx.player.maxHealth = ctx.player.health = 1e6;
      });
    }
    await calm(host);
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.waves.enterOvertime();
      // Keep OvertimeStrikes ticking while halting normal wave enemy spawns!
      ctx.waves.update = () => {
        ctx.waves.overtimeLoop.strikes.update(ctx.time.dt, true);
      };
    });
    await resetNet(host);

    // Instrument guest strike events and takeDamage authority check.
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      window.__otStrikeProof = {
        chips: [],
        cancels: [],
        hits: [],
      };
      ctx.events.on('overtime:strike', order => {
        window.__otStrikeProof.chips.push({
          id: order.id,
          kind: order.kind,
          at: { ...order.at },
          seed: order.seed,
          wallMs: Date.now(),
        });
      });
      ctx.events.on('overtime:strikeCancelled', ev => {
        window.__otStrikeProof.cancels.push({ id: ev.id, wallMs: Date.now() });
      });
      const origTakeDamage = ctx.player.takeDamage.bind(ctx.player);
      ctx.player.takeDamage = dmg => {
        window.__otStrikeProof.hits.push({
          amount: dmg?.amount ?? 0,
          source: dmg?.source ?? '',
          receivingDamage: ctx.coop.world.targeting.receivingDamage === true,
        });
        return origTakeDamage(dmg);
      };
    });

    // Position both host & guest watching the wide-open North Yard center (-6.5, 0, -30.5) with zero pillars/walls in the way.
    const OPEN_SPOT = [-6.5, 0, -30.5];
    await Promise.all([
      teleport(host, [-10.5, 0, -34.0], -2.35),
      teleport(guest, [-2.5, 0, -34.0], 2.35),
    ]);
    await Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.pitch = -0.22;
      ctx.hud?.commander?.skip?.();
    })));
    await sleep(300);

    // ---- 1. Shelling strike: verify < 0.2 s sync, exact mark coords + seed + HUD warning chip + screenshots ----
    progress('testing shelling mark sync & HUD warning chip');
    const shellingHost = await host.evaluate(spot => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const strikes = ctx.waves.overtimeLoop.strikes;
      const wallMs = Date.now();
      const order = strikes.triggerStrike('shelling', {
        at: new V(spot[0], spot[1], spot[2]),
        yaw: 0.4,
        seed: 0x13572468,
        force: true,
        forceAccurate: true,
      });
      return { wallMs, id: order.id, kind: order.kind, at: order.at, seed: order.seed };
    }, OPEN_SPOT);

    await wait(guest, id => window.__otStrikeProof.chips.some(c => c.id === id), shellingHost.id, 10000);
    const shellingGuest = await guest.evaluate(id => {
      const chip = window.__otStrikeProof.chips.find(c => c.id === id);
      const strikes = window.__op2.ctx.waves.overtimeLoop.strikes;
      const hudChip = document.querySelector('.cmd-chip.strike, .cmd-chip.overtime')?.textContent ?? '';
      return { chip, activeCount: strikes.activeStrikes.length, hudChip };
    }, shellingHost.id);

    const shellingDeltaMs = shellingGuest.chip.wallMs - shellingHost.wallMs;
    const shellingDist = Math.hypot(
      shellingGuest.chip.at.x - shellingHost.at.x,
      shellingGuest.chip.at.z - shellingHost.at.z,
    );
    out.syncSamples.push({ kind: 'shelling', deltaMs: shellingDeltaMs, dist: shellingDist, seedMatch: shellingGuest.chip.seed === shellingHost.seed });

    check(shellingDeltaMs < 200 && shellingDist < 0.05 && shellingGuest.chip.seed === shellingHost.seed && shellingGuest.activeCount >= 1,
      'Guest receives shelling strike order, exact mark position, and seed within 0.2 s of host',
      { shellingHost, shellingGuest, shellingDeltaMs, shellingDist });

    // Capture host + guest screenshot pair showing synced red ground mark + smoke + SHELLING INBOUND HUD chip!
    await Promise.all(pages.map(p => p.evaluate(() => {
      document.querySelector('.cmd-box')?.classList.remove('on');
    })));
    await sleep(450);
    progress('capturing shelling mark host + guest screenshots');
    await savePair(host, guest, shot, 'strikes-mark');

    // Clear active shelling before next test so sky slots & rings are clean
    await Promise.all(pages.map(p => p.evaluate(() => window.__op2.ctx.waves.overtimeLoop.strikes.clearActive())));
    await sleep(150);

    // ---- 2. Strafe Jet shoot-down cancellation from guest -> host -> guest ----
    progress('testing Strafe Jet shoot-down cancellation sync');
    const strafeHost = await host.evaluate(spot => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const strikes = ctx.waves.overtimeLoop.strikes;
      const wallMs = Date.now();
      const order = strikes.triggerStrike('strafe', {
        at: new V(spot[0], spot[1], spot[2]),
        yaw: 0,
        seed: 0x24681357,
        force: true,
        forceAccurate: true,
      });
      return { wallMs, id: order.id, at: order.at, seed: order.seed };
    }, OPEN_SPOT);

    await wait(guest, id => {
      const strikes = window.__op2.ctx.waves.overtimeLoop.strikes;
      return !!strikes.jetOf(id);
    }, strafeHost.id, 10000);

    const strafeChip = await guest.evaluate(id => window.__otStrikeProof.chips.find(c => c.id === id), strafeHost.id);
    const strafeDeltaMs = strafeChip.wallMs - strafeHost.wallMs;
    out.syncSamples.push({ kind: 'strafe', deltaMs: strafeDeltaMs, seedMatch: strafeChip.seed === strafeHost.seed });
    check(strafeDeltaMs < 200 && strafeChip.seed === strafeHost.seed,
      'Guest receives strafe order and spawns matching Strafe Jet within 0.2 s', { strafeHost, strafeChip, strafeDeltaMs });

    // Guest shoots the Strafe Jet down -> forwards jethit to host -> host cancels & syncs cancel back to guest!
    const shotJetAt = Date.now();
    await guest.evaluate(id => {
      const jet = window.__op2.ctx.waves.overtimeLoop.strikes.jetOf(id);
      jet.damage(300, 'rifle');
    }, strafeHost.id);

    await wait(guest, id => window.__otStrikeProof.cancels.some(c => c.id === id), strafeHost.id, 10000);
    const cancelCheck = await guest.evaluate(id => {
      const cancel = window.__otStrikeProof.cancels.find(c => c.id === id);
      const net = window.__op2.ctx.coop.world.overtimeStrikes;
      const strikes = window.__op2.ctx.waves.overtimeLoop.strikes;
      return {
        cancel,
        jetHitsSent: net.stats.jetHitsSent,
        cancelsReceived: net.stats.cancelsReceived,
        jetAlive: strikes.jetOf(id)?.alive ?? false,
      };
    }, strafeHost.id);
    const cancelMs = cancelCheck.cancel.wallMs - shotJetAt;
    out.strafeCancel = { ...cancelCheck, cancelMs };
    check(cancelCheck.jetHitsSent >= 1 && cancelCheck.cancelsReceived >= 1 && !cancelCheck.jetAlive && cancelMs < 500,
      'Strafe Jet shoot-down on guest forwards to host and syncs cancellation back immediately', out.strafeCancel);

    await Promise.all(pages.map(p => p.evaluate(() => window.__op2.ctx.waves.overtimeLoop.strikes.clearActive())));
    await sleep(150);

    // ---- 3. Host-authoritative damage ONLY (exposed guest in open yard) ----
    progress('testing host-authoritative damage only on exposed guest');
    await teleport(host, [18, 0, 18], 0);      // Host far away from North Yard
    await teleport(guest, OPEN_SPOT, 0);       // Guest standing in open sky at (-6.5, 0, -30.5)
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = false;
      ctx.player.maxHealth = 300;
      ctx.player.health = 300;
      ctx.player.armor = 0;
      window.__otStrikeProof.hits.length = 0;
      ctx.waves.overtimeLoop.strikes.stats.playerHits = 0;
    });
    // Wait until host sees guest's remote pose near OPEN_SPOT
    await wait(host, spot => {
      const players = window.__op2.ctx.coop.world.targeting.players();
      return players.some(p => p.id !== window.__op2.ctx.coop.lobby.you
        && Math.hypot(p.player.position.x - spot[0], p.player.position.z - spot[2]) < 1.5);
    }, OPEN_SPOT, 10000);

    const rocketHost = await host.evaluate(spot => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const strikes = ctx.waves.overtimeLoop.strikes;
      const wallMs = Date.now();
      const order = strikes.triggerStrike('rocket', {
        at: new V(spot[0], spot[1], spot[2]),
        yaw: 0,
        seed: 0x33445566,
        force: true,
        forceAccurate: true,
      });
      return { wallMs, id: order.id, seed: order.seed };
    }, OPEN_SPOT);

    await wait(guest, id => window.__otStrikeProof.chips.some(c => c.id === id), rocketHost.id, 10000);
    // Wait for rocket barrage to land (~3.5 s warn + ~0.8 s volley)
    await wait(guest, () => window.__op2.ctx.player.health < 300 || window.__otStrikeProof.hits.length > 0, null, 15000);
    await sleep(1200);

    const exposedCheck = await guest.evaluate(() => {
      const { ctx } = window.__op2;
      const hits = [...window.__otStrikeProof.hits];
      return {
        health: ctx.player.health,
        hits,
        localSelfHits: hits.filter(h => !h.receivingDamage).length,
        hostAuthHits: hits.filter(h => h.receivingDamage).length,
        guestStrikePlayerHits: ctx.waves.overtimeLoop.strikes.stats.playerHits,
      };
    });
    out.exposedCheck = exposedCheck;
    check(exposedCheck.health < 300 && exposedCheck.health > 0 && exposedCheck.hostAuthHits > 0 && exposedCheck.localSelfHits === 0 && exposedCheck.guestStrikePlayerHits === 0,
      'Exposed guest takes strike damage ONLY via host authority (0 local self-damage)', exposedCheck);

    // ---- 4. Roof safety under Kill House catwalk deck (0 damage on guest under roof) ----
    progress('testing roof safety under Kill House catwalk deck');
    const roofSpot = await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const { isUnderRoof } = await import('/src/enemies/outpost/overtime/strikes.ts');
      const { CG } = await import('/src/core/contracts.ts');
      const ceiling = ctx.waves.overtimeLoop.strikes.ceiling;
      const dirs = [new V(1, 0, 0), new V(-1, 0, 0), new V(0, 0, 1), new V(0, 0, -1)];
      const isClear = (x, z) => {
        const p = new V(x, 0, z);
        if (!isUnderRoof(ctx.physics, p, ceiling)) return false;
        // Require at least 0.45 m roof margin in all 4 directions so pose quantization never leaves the overhang!
        for (const [ox, oz] of [[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
          if (!isUnderRoof(ctx.physics, new V(x + ox, 0, z + oz), ceiling)) return false;
        }
        // Must have walkable ground and at least 0.6 m horizontal clearance from walls so physics doesn't push the guest out!
        const origin = new V(x, 1.0, z);
        for (const d of dirs) {
          if (ctx.physics.raycast(origin, d, 0.6, CG.World)) return false;
        }
        return true;
      };
      // Prefer Kill House catwalk deck overhang centerlines (ring wall at ±14.5, deck spans ±12.5..±16.5)
      const candidates = [
        [0, -13.3], [0, -15.7], [-4, -13.3], [4, -13.3], [-4, -15.7], [4, -15.7],
        [-13.3, 0], [-15.7, 0], [13.3, 0], [15.7, 0], [0, 13.3], [0, 15.7],
      ];
      for (const [x, z] of candidates) {
        if (isClear(x, z)) return [x, 0, z];
      }
      // Fallback: fine scan across Kill House interior
      for (let x = -22; x <= 22; x += 0.5) {
        for (let z = -22; z <= 22; z += 0.5) {
          if (isClear(x, z)) return [x, 0, z];
        }
      }
      return null;
    });
    check(roofSpot !== null, 'Found a confirmed walkable under-roof spot on Kill House', roofSpot);

    await teleport(guest, roofSpot, 0);
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = false;
      ctx.player.maxHealth = 100;
      ctx.player.health = 100;
      window.__otStrikeProof.hits.length = 0;
    });
    await wait(host, async spot => {
      const { ctx } = window.__op2;
      const { isUnderRoof } = await import('/src/enemies/outpost/overtime/strikes.ts');
      const ceiling = ctx.waves.overtimeLoop.strikes.ceiling;
      const players = ctx.coop.world.targeting.players();
      return players.some(p => p.id !== ctx.coop.lobby.you
        && p.player.alive
        && Math.hypot(p.player.position.x - spot[0], p.player.position.z - spot[2]) < 1.5
        && isUnderRoof(ctx.physics, p.player.position, ceiling));
    }, roofSpot, 10000);

    const roofBefore = await host.evaluate(() => ({
      impacts: window.__op2.ctx.waves.overtimeLoop.strikes.stats.impacts,
      roofBlocked: window.__op2.ctx.waves.overtimeLoop.strikes.stats.roofBlockedHits,
    }));

    const bombsHost = await host.evaluate(spot => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const strikes = ctx.waves.overtimeLoop.strikes;
      const wallMs = Date.now();
      const order = strikes.triggerStrike('bombs', {
        at: new V(spot[0], spot[1], spot[2]),
        yaw: 0,
        seed: 0x778899aa,
        force: true,
        forceAccurate: true,
      });
      return { wallMs, id: order.id, seed: order.seed };
    }, roofSpot);

    await wait(guest, id => window.__otStrikeProof.chips.some(c => c.id === id), bombsHost.id, 10000);
    const bombsChip = await guest.evaluate(id => window.__otStrikeProof.chips.find(c => c.id === id), bombsHost.id);
    out.syncSamples.push({ kind: 'bombs', deltaMs: bombsChip.wallMs - bombsHost.wallMs, seedMatch: bombsChip.seed === bombsHost.seed });

    // Wait for all 5 bombs to detonate on host
    await wait(host, before => window.__op2.ctx.waves.overtimeLoop.strikes.stats.impacts >= before + 5, roofBefore.impacts, 15000);
    await sleep(600);

    const roofAfter = await host.evaluate(() => ({
      impacts: window.__op2.ctx.waves.overtimeLoop.strikes.stats.impacts,
      roofBlocked: window.__op2.ctx.waves.overtimeLoop.strikes.stats.roofBlockedHits,
    }));
    const guestUnderRoof = await guest.evaluate(() => ({
      health: window.__op2.ctx.player.health,
      hits: window.__otStrikeProof.hits.length,
    }));
    out.roofCheck = { roofSpot, roofBefore, roofAfter, guestUnderRoof };

    check(guestUnderRoof.health === 100 && guestUnderRoof.hits === 0 && roofAfter.roofBlocked > roofBefore.roofBlocked,
      'Roofed guest under Kill House catwalk deck takes 0 damage from direct bombs strike', out.roofCheck);

    // ---- 5. Wire bandwidth budget (< 1,500 B/s per guest) ----
    out.wire = await host.evaluate(() => {
      const stats = window.__op2.net.snapshot();
      const events = Object.fromEntries(Object.entries(stats.events)
        .filter(([k]) => k.startsWith('ot')).map(([k, v]) => [k, v.out.bytes]));
      const total = Object.values(events).reduce((a, b) => a + b, 0);
      return { seconds: stats.seconds, events, perGuest: total / Math.max(1, stats.seconds) };
    });
    check(out.wire.perGuest < 1500 && (out.wire.events.otstrike ?? 0) > 0,
      'Overtime strike replication stays well under 1,500 B/s per guest', out.wire);

    check(out.errors.length === 0, 'No page script errors', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(join(outDir, `${prefix}-evidence.json`), JSON.stringify(out, null, 2));
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
}
