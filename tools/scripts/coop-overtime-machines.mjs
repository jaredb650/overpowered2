// Stage 6N co-op proof: Overtime Machine Rounds (multi-chopper sync, helicopter tail-loss / egress,
// OvertimeStrikeJet pass replication, guest shoot-down + safe wreck) on two live loopback pages.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { calm, fresh, kit, live, resetNet, startParty, teleport } from './coop-kit.mjs';

const prefix = 'coop-overtime-machines';
const PROOF_SHOTS_DIR = resolve('tools/out/coop/ot-467n');
const wait = (page, fn, arg = null, timeout = 20000) => page.waitForFunction(fn, arg, { timeout, polling: 80 });

async function savePair(host, guest, shot, name) {
  mkdirSync(PROOF_SHOTS_DIR, { recursive: true });
  await Promise.all([host, guest].map(p => p.evaluate(() => {
    window.__op2.ctx.hud?.commander?.skip?.();
    document.querySelector('.cmd-box')?.classList.remove('on');
  })));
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
  const out = { checks: [], errors: [], screenshots: [] };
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
      // Pause normal wave spawns while keeping OvertimeMachines + VehicleSystem active.
      ctx.waves.update = () => {
        ctx.waves.overtimeLoop.machines.update(ctx.time.dt);
      };
    });
    await resetNet(host);

    // Clear sky vantage in the North Yard looking south-southeast and upward toward overhead aircraft.
    await Promise.all([
      teleport(host, [-10.0, 0, -34.0], Math.PI - 0.12),
      teleport(guest, [-4.0, 0, -34.0], Math.PI + 0.12),
    ]);
    await Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.pitch = 0.42;
      ctx.hud?.commander?.skip?.();
      document.querySelector('.cmd-box')?.classList.remove('on');
    })));
    await sleep(250);

    // ---- 1. Multi-chopper sync (2 simultaneous choppers for Round 23) + tail-loss & egress ----
    progress('spawning 2 simultaneous Overtime attack helicopters and verifying guest mirror');
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const veh = ctx.enemies.vehicles;
      const c1 = veh.spawnChopper(new V(-14, 18, -12), [new V(-14, 18, -12)], null);
      const c2 = veh.spawnChopper(new V(2, 20, -10), [new V(2, 20, -10)], null);
      window.__otTestChoppers = [c1, c2];
      // Also emit Overtime helicopter tail-loss and RTB egress lifecycle telemetry.
      const machines = ctx.waves.overtimeLoop.machines;
      machines.onHeliEvent?.({ id: 701, state: 'inbound', support: false });
      machines.onHeliEvent?.({ id: 701, state: 'tailLost', support: false });
      machines.onHeliEvent?.({ id: 701, state: 'leaving', support: false });
    });

    await wait(guest, () => {
      const w = window.__op2.ctx.coop.world;
      return w.vehiclesSync.helis.size >= 2 && w.overtimeMachines.guestHelis.has(701);
    }, null, 15000);
    await sleep(500);

    const heliCheck = await Promise.all([
      host.evaluate(() => {
        const ids = window.__op2.ctx.coop.world.vehiclesSync.ids;
        const list = window.__otTestChoppers ?? [];
        return list.map(c => ({ id: ids.get(c) ?? -1, pos: [c.position.x, c.position.y, c.position.z], alive: c.alive }));
      }),
      guest.evaluate(() => {
        const w = window.__op2.ctx.coop.world;
        const mirrored = [];
        for (const [id, h] of w.vehiclesSync.helis.entries()) {
          const p = h.rig.frame.root.position;
          const latest = h.buffer?.latest?.()?.pose?.p;
          mirrored.push({
            id,
            pos: [p.x, p.y, p.z],
            latest: latest ? [latest.x, latest.y, latest.z] : [p.x, p.y, p.z],
          });
        }
        return {
          helisCount: w.vehiclesSync.helis.size,
          mirrored,
          telemetry: w.overtimeMachines.guestHelis.get(701) ?? null,
        };
      }),
    ]);

    let maxRenderDelta = 0;
    for (const h of heliCheck[0]) {
      const g = heliCheck[1].mirrored.find(m => m.id === h.id);
      if (!g) {
        maxRenderDelta = Infinity;
      } else {
        const dr = Math.hypot(h.pos[0] - g.pos[0], h.pos[1] - g.pos[1], h.pos[2] - g.pos[2]);
        if (dr > maxRenderDelta) maxRenderDelta = dr;
      }
    }
    const h0 = heliCheck[0][0], h1 = heliCheck[0][1];
    const g0 = heliCheck[1].mirrored.find(m => m.id === h0?.id);
    const g1 = heliCheck[1].mirrored.find(m => m.id === h1?.id);
    const hostSep = (h0 && h1) ? Math.hypot(h1.pos[0] - h0.pos[0], h1.pos[2] - h0.pos[2]) : -1;
    const guestSep = (g0 && g1) ? Math.hypot(g1.pos[0] - g0.pos[0], g1.pos[2] - g0.pos[2]) : -1;
    const formationDelta = (hostSep > 0 && guestSep > 0) ? Math.abs(hostSep - guestSep) : Infinity;

    out.multiChopper = { host: heliCheck[0], guest: heliCheck[1], maxRenderDelta, hostSep, guestSep, formationDelta };
    check(
      heliCheck[1].helisCount >= 2
      && maxRenderDelta <= 10.0
      && formationDelta <= 0.5
      && heliCheck[1].telemetry?.tailLost === true
      && heliCheck[1].telemetry?.state === 'leaving',
      'Guest mirrors 2 simultaneous helicopters in matching formation and receives Overtime tail-loss & RTB egress telemetry',
      out.multiChopper,
    );

    // ---- 2. OvertimeStrikeJet pass replication (Round 17) + screenshots ----
    progress('launching OvertimeStrikeJet pass on host and checking guest pass mirror');
    await host.evaluate(async () => {
      const { ctx } = window.__op2;
      const planMod = await import('/src/enemies/outpost/overtime/plan.ts');
      const machines = ctx.waves.overtimeLoop.machines;
      machines.round(planMod.overtimeRound(17));
      // Step until the first strike jet begins an active pass overhead.
      for (let i = 0; i < 40; i++) {
        machines.update(0.15);
        if (machines.liveJets.some(j => j.phase === 'pass')) break;
      }
    });

    await wait(guest, () => {
      const om = window.__op2.ctx.coop.world.overtimeMachines;
      for (const rec of om.guestJets.values()) {
        if (rec.phase === 'pass' && rec.jet) return true;
      }
      return false;
    }, null, 15000);

    // Wait a moment so the jet is crossing mid-arena overhead, then aim both cameras toward the aircraft.
    await sleep(600);
    const jetPose = await Promise.all([
      host.evaluate(() => {
        const j = window.__op2.ctx.waves.overtimeLoop.machines.liveJets.find(x => x.phase === 'pass');
        return j ? { uid: j.uid, kind: j.kind, pos: [j.position.x, j.position.y, j.position.z], hp: j.health } : null;
      }),
      guest.evaluate(() => {
        const om = window.__op2.ctx.coop.world.overtimeMachines;
        const rec = [...om.guestJets.values()].find(x => x.phase === 'pass');
        return rec ? { id: rec.id, kind: rec.kind, pos: [rec.position.x, rec.position.y, rec.position.z], hp: rec.hp } : null;
      }),
    ]);

    const jetDelta = (jetPose[0] && jetPose[1])
      ? Math.hypot(
        jetPose[0].pos[0] - jetPose[1].pos[0],
        jetPose[0].pos[1] - jetPose[1].pos[1],
        jetPose[0].pos[2] - jetPose[1].pos[2],
      )
      : Infinity;
    out.jetPass = { host: jetPose[0], guest: jetPose[1], jetDelta };
    check(
      !!jetPose[0] && !!jetPose[1] && jetPose[0].uid === jetPose[1].id && jetDelta <= 8.0,
      'Guest replicates OvertimeStrikeJet pass with matching PBR rig & trajectory',
      out.jetPass,
    );

    // Frame both cameras directly on the overhead passing strike jet + choppers before capturing pair.
    const aimTarget = jetPose[0]?.pos ?? [0, 24, 0];
    await Promise.all(pages.map(p => p.evaluate(t => {
      const { ctx } = window.__op2;
      const e = ctx.player.eye ?? ctx.player.position;
      const dx = t[0] - e.x;
      const dy = t[1] - e.y;
      const dz = t[2] - e.z;
      ctx.player.yaw = Math.atan2(-dx, -dz);
      ctx.player.pitch = Math.max(-0.8, Math.min(1.1, Math.atan2(dy, Math.max(0.1, Math.hypot(dx, dz)))));
    }, aimTarget)));
    progress('capturing Machine Rounds host + guest screenshots');
    await savePair(host, guest, shot, 'machines');

    // ---- 3. Guest shoots down remote OvertimeStrikeJet -> host downs jet -> guest mirrors airburst & safe wreck ----
    progress('testing guest authoritative shoot-down of OvertimeStrikeJet');
    await guest.evaluate(() => {
      const om = window.__op2.ctx.coop.world.overtimeMachines;
      const rec = [...om.guestJets.values()].find(x => x.phase === 'pass' && x.jet);
      if (rec?.jet) {
        rec.jet.applyDamage(999, 'rocket', rec.jet.position.clone());
      }
    });

    await wait(guest, () => {
      const om = window.__op2.ctx.coop.world.overtimeMachines;
      return om.stats.jetDownsReceived >= 1;
    }, null, 10000);

    const shootDown = await Promise.all([
      host.evaluate(() => {
        const m = window.__op2.ctx.waves.overtimeLoop.machines;
        const om = window.__op2.ctx.coop.world.overtimeMachines;
        const site = m.stats.crashSites[m.stats.crashSites.length - 1];
        return {
          downedJets: m.stats.downedJets,
          jetHitsApplied: om.stats.jetHitsApplied,
          jetDownsSent: om.stats.jetDownsSent,
          crashSite: site ? [site.x, site.y, site.z] : null,
        };
      }),
      guest.evaluate(() => {
        const om = window.__op2.ctx.coop.world.overtimeMachines;
        const rec = [...om.guestJets.values()].find(x => x.phase === 'downed');
        const p = window.__op2.ctx.player.position;
        const dist = rec?.crashSpot ? Math.hypot(rec.crashSpot.x - p.x, rec.crashSpot.z - p.z) : -1;
        return {
          jetHitsSent: om.stats.jetHitsSent,
          jetDownsReceived: om.stats.jetDownsReceived,
          phase: rec?.phase ?? null,
          crashDistFromGuest: dist,
        };
      }),
    ]);

    out.jetShootDown = { host: shootDown[0], guest: shootDown[1] };
    check(
      shootDown[0].downedJets >= 1
      && shootDown[0].jetHitsApplied >= 1
      && shootDown[1].jetHitsSent >= 1
      && shootDown[1].jetDownsReceived >= 1
      && shootDown[1].phase === 'downed'
      && shootDown[1].crashDistFromGuest >= 8.0,
      'Guest shoot-down forwards jethit to host, downs jet authoritatively, and mirrors safe wreck >= 8 m from players',
      out.jetShootDown,
    );

    // ---- 4. Wire bandwidth & zero errors ----
    out.wire = await host.evaluate(() => {
      const { ctx } = window.__op2;
      const stats = window.__op2.net.snapshot();
      const events = Object.fromEntries(Object.entries(stats.events)
        .filter(([k]) => k.startsWith('ot')).map(([k, v]) => [k, v.out.bytes]));
      const total = Object.values(events).reduce((a, b) => a + b, 0);
      return {
        seconds: stats.seconds,
        events,
        perGuest: total / Math.max(1, stats.seconds),
        machinesStats: ctx.coop.world.overtimeMachines.stats,
      };
    });
    check(
      out.wire.perGuest < 6000
      && out.wire.machinesStats.jetPassesSent >= 1
      && out.wire.machinesStats.heliEventsSent >= 3
      && (out.wire.events.otmachine ?? 0) > 0,
      'OvertimeMachinesNet sent compact otmachine pass, shoot-down, and heli telemetry packets',
      out.wire,
    );
    check(out.errors.length === 0, 'Zero page/console errors during Overtime Machine Rounds co-op proof', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(join(outDir, `${prefix}-evidence.json`), JSON.stringify(out, null, 2));
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
}
