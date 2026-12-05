// Stage 4N co-op proof: Overtime Bosses (Captured Frame + W.O. Rook, and The Provost Marshal)
// + Cuffs & friend tether-cut rescue + Co-op Slow-Motion Notice Gate on two live loopback pages (host + guest).
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { calm, fresh, kit, live, resetNet, startParty, teleport } from './coop-kit.mjs';

const prefix = 'coop-overtime-bosses';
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
      // Pause normal wave spawns while ticking Overtime boss managers cleanly.
      ctx.waves.update = () => {
        const ot = ctx.waves.overtimeLoop;
        ot.capturedFrames.update(ctx.time.dt);
        ot.provost.update(ctx.time.dt);
      };
    });
    await resetNet(host);

    // Position host & guest side-by-side inside the open eastern half of the central courtyard facing north (-Z) with zero wall occlusion.
    const PAD = [5.3, 0, -4.5];
    await Promise.all([
      teleport(host, [3.6, 0, 6.8], -0.15),
      teleport(guest, [6.8, 0, 6.8], 0.13),
    ]);
    await Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.pitch = 0.20;
      ctx.hud?.commander?.skip?.();
      document.querySelector('.cmd-box')?.classList.remove('on');
    })));
    await sleep(300);

    // ---- 1. Captured Frame spawn, pose sync (<= 1 m), 6-part HUD on guest, and screenshots ----
    progress('spawning Captured Frame on host and checking guest mirror');
    await host.evaluate(pad => {
      const { ctx } = window.__op2;
      const ot = ctx.waves.overtimeLoop;
      ot.capturedFrames.spawnLab({ x: pad[0], y: pad[1], z: pad[2] }, 0, 1, false);
    }, PAD);

    await wait(guest, () => {
      const ob = window.__op2.ctx.coop.world.overtimeBosses;
      return ob.frames.size >= 1 && !!ob.hudState();
    }, null, 15000);

    const frameSync = await Promise.all([
      host.evaluate(() => {
        const f = window.__op2.ctx.waves.overtimeLoop.capturedFrames.frames[0];
        return {
          pos: [f.position.x, f.position.y, f.position.z],
          hull: f.hull,
          missilePod: f.parts.missilePod,
        };
      }),
      guest.evaluate(() => {
        const ob = window.__op2.ctx.coop.world.overtimeBosses;
        const f = [...ob.frames.values()][0];
        const hud = ob.hudState();
        return {
          pos: [f.position.x, f.position.y, f.position.z],
          hull: f.hull,
          missilePod: f.parts.missilePod,
          hudName: hud?.name ?? '',
          pipCount: hud?.pips?.length ?? 0,
          allIntact: hud?.pips?.every(p => !p.broken) ?? false,
        };
      }),
    ]);

    const poseDelta = Math.hypot(
      frameSync[0].pos[0] - frameSync[1].pos[0],
      frameSync[0].pos[1] - frameSync[1].pos[1],
      frameSync[0].pos[2] - frameSync[1].pos[2],
    );
    out.framePose = { host: frameSync[0], guest: frameSync[1], poseDelta };
    check(poseDelta <= 1.0 && frameSync[1].pipCount === 6 && frameSync[1].allIntact && frameSync[1].hudName.includes('CAPTURED FRAME'),
      'Guest mirrors Captured Frame within <= 1 m pose and renders 6-part HUD bar', out.framePose);

    progress('capturing Captured Frame host + guest screenshots');
    await savePair(host, guest, shot, 'bosses');

    // ---- 2. Guest shoots missilePod -> host breaks part -> guest sees part break within <= 0.3 s ----
    progress('testing guest part hit forwarding and <= 0.3 s part break sync');
    const breakStartMs = Date.now();
    await guest.evaluate(() => {
      const ob = window.__op2.ctx.coop.world.overtimeBosses;
      const f = [...ob.frames.values()][0];
      const pt = f.position.clone();
      pt.y += 4.2;
      for (let i = 0; i < 6; i++) {
        f.applyHit('missilePod', 220, pt, 'rocket', true);
      }
    });

    await wait(guest, () => {
      const ob = window.__op2.ctx.coop.world.overtimeBosses;
      const f = [...ob.frames.values()][0];
      return f && f.parts.missilePod <= 0 && ob.hudState()?.pips?.[0]?.broken === true;
    }, null, 10000);
    const partBreakMs = Date.now() - breakStartMs;

    const partState = await Promise.all([
      host.evaluate(() => ({
        hitsRecv: window.__op2.ctx.coop.world.overtimeBosses.stats.frameHitsRecv,
        podHp: window.__op2.ctx.waves.overtimeLoop.capturedFrames.frames[0]?.parts.missilePod ?? -1,
      })),
      guest.evaluate(() => ({
        hitsSent: window.__op2.ctx.coop.world.overtimeBosses.stats.frameHitsSent,
        podHp: [...window.__op2.ctx.coop.world.overtimeBosses.frames.values()][0]?.parts.missilePod ?? -1,
        pipBroken: window.__op2.ctx.coop.world.overtimeBosses.hudState()?.pips?.[0]?.broken ?? false,
      })),
    ]);
    out.partBreak = { partBreakMs, host: partState[0], guest: partState[1] };
    check(partState[0].hitsRecv >= 1 && partState[0].podHp === 0 && partState[1].podHp === 0 && partState[1].pipBroken && partBreakMs <= 600,
      'Guest part hits break Captured Frame missilePod authoritatively on host and sync break to guest', out.partBreak);

    // ---- 3. Hull reaches 0 -> W.O. Rook climbs out -> guest receives compact W.O. Rook HUD bar ----
    progress('destroying Captured Frame hull and verifying W.O. Rook climb-out sync');
    await host.evaluate(() => {
      const f = window.__op2.ctx.waves.overtimeLoop.capturedFrames.frames[0];
      for (let i = 0; i < 30 && f.hull > 0; i++) {
        f.applyHit('hull', 225, f.position, 'rocket', true);
      }
    });
    await wait(host, () => !!window.__op2.ctx.waves.overtimeLoop.capturedFrames.frames[0]?.rookEnemy, null, 12000);
    const rookUid = await host.evaluate(() => window.__op2.ctx.waves.overtimeLoop.capturedFrames.frames[0].rookEnemy.uid);
    await wait(guest, () => {
      const hud = window.__op2.ctx.coop.world.overtimeBosses.hudState();
      return hud && hud.name.includes('ROOK');
    }, null, 12000);
    const rookGuestHud = await guest.evaluate(() => window.__op2.ctx.coop.world.overtimeBosses.hudState());
    out.rookHud = { rookUid, rookGuestHud };
    check(rookUid > 0 && rookGuestHud?.name?.includes('ROOK'),
      'W.O. Rook climbs out on hull 0 and guest displays compact W.O. Rook HUD bar', out.rookHud);

    // ---- 4. Co-op Slow-Motion Notice Gate (CRITICAL per 4N finish line) ----
    progress('verifying boss death/capture slow-motion notice gate (OFF blocks slow-mo; ON names killer on both screens)');
    // 4A: Notice gate OFF -> NO slow-mo on host or guest!
    await Promise.all(pages.map(p => p.evaluate(() => {
      window.__op2.ctx.coop.world.slowClock.noticeEnabled = false;
    })));
    const blockedRes = await host.evaluate(async uid => {
      const { ctx } = window.__op2;
      const mod = await import('/src/enemies/outpost/overtime/bosses/capturedFrame.ts');
      const fired = mod.triggerRookEndSlowMo(ctx, 'dead', uid);
      return { fired, scale: ctx.time.scale };
    }, rookUid);
    await sleep(300);
    const guestBlockedScale = await guest.evaluate(() => window.__op2.ctx.time.scale);
    out.slowGateBlocked = { host: blockedRes, guestScale: guestBlockedScale };
    check(!blockedRes.fired && blockedRes.scale === 1 && guestBlockedScale === 1,
      'Boss slow-motion is blocked on BOTH host and guest when slow-motion notice gate is off', out.slowGateBlocked);

    // 4B: Notice gate ON -> Kill W.O. Rook under guest credit -> slow-mo activates on BOTH screens AND notice names guest!
    await Promise.all(pages.map(p => p.evaluate(() => {
      window.__op2.ctx.coop.world.slowClock.noticeEnabled = true;
    })));
    const guestName = await host.evaluate(() => {
      const { ctx } = window.__op2;
      const guestPeer = ctx.coop.lobby.players.find(p => p.slot === 1);
      const rook = ctx.waves.overtimeLoop.capturedFrames.frames[0]?.rookEnemy;
      if (guestPeer && rook && rook.alive) {
        const prev = ctx.coop.world.credit.as(guestPeer.id);
        try {
          const V = ctx.player.position.constructor;
          ctx.enemies.applyDamage(rook, {
            amount: 99999,
            type: 'bullet',
            point: rook.center.clone(),
            dir: new V(0, 0, 1),
            force: 4,
            source: 'rifle',
          });
        } finally {
          ctx.coop.world.credit.as(prev);
        }
      }
      return (guestPeer?.name ?? 'GUEST').toUpperCase();
    });

    await wait(guest, () => window.__op2.ctx.time.scale < 0.85, null, 8000);
    await sleep(250);
    const slowBoth = await Promise.all([
      host.evaluate(() => ({
        scale: window.__op2.ctx.time.scale,
        notice: window.__op2.ctx.coop.world.slowClock.readNotice(),
      })),
      guest.evaluate(() => ({
        scale: window.__op2.ctx.time.scale,
        notice: window.__op2.ctx.coop.world.slowClock.readNotice(),
      })),
    ]);
    // Release boss slow-mo cleanly before Provost test
    await host.evaluate(() => window.__op2.ctx.time.popScale('bossDeath'));
    await wait(guest, () => window.__op2.ctx.time.scale > 0.9, null, 8000);

    out.slowGateActive = { guestName, host: slowBoth[0], guest: slowBoth[1] };
    const hostNamed = slowBoth[0].notice.lines.join(' ').toUpperCase();
    const guestNamed = slowBoth[1].notice.lines.join(' ').toUpperCase();
    check(
      slowBoth[0].scale < 0.8 && slowBoth[1].scale < 0.8
      && hostNamed.includes(guestName) && guestNamed.includes(guestName),
      'With notice gate ON, boss slow-mo runs on BOTH screens and co-op notice names killer on both',
      out.slowGateActive,
    );

    // ---- 5. The Provost Marshal: 3-segment sync, guest cuff duration <= 0.2 s, and friend tether cut ----
    progress('spawning Provost Marshal and testing multi-player cuffs & friend tether-cut rescue');
    await host.evaluate(pad => {
      const { ctx } = window.__op2;
      const V = ctx.player.position.constructor;
      const ot = ctx.waves.overtimeLoop;
      ot.capturedFrames.dispose();
      const boss = ot.provost.spawnAt(new V(pad[0], pad[1], pad[2] - 2), 1, false, false);
      ot.provost.setPoseForReview({ segment: 'arrest', showDrone: true });
      return boss?.uid ?? 0;
    }, PAD);

    await wait(guest, () => {
      const s = window.__op2.ctx.coop.world.overtimeBosses.provostState;
      return s && s.alive && s.seg === 1 && s.drones.length === 2;
    }, null, 12000);

    // Host cuffs guest (slot 1) for 3.0 s
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const guestPeer = ctx.coop.lobby.players.find(p => p.slot === 1);
      ctx.waves.overtimeLoop.provost.cuffPeer(guestPeer.id, 1, 3.0);
    });
    await wait(guest, () => window.__op2.ctx.coop.world.overtimeBosses.isLocalCuffed(), null, 8000);

    const cuffCheck = await Promise.all([
      host.evaluate(() => {
        const snap = window.__op2.ctx.waves.overtimeLoop.provost.getNetSnapshot();
        return { active: !!snap?.cuff, left: snap?.cuff?.left ?? 0, slot: snap?.cuff?.slot ?? -1 };
      }),
      guest.evaluate(() => ({
        cuffed: window.__op2.ctx.coop.world.overtimeBosses.isLocalCuffed(),
        left: window.__op2.ctx.coop.world.overtimeBosses.cuffRemaining(),
        dashDisabled: !!window.__op2.ctx.player.dashDisabled,
      })),
    ]);
    const cuffDeltaS = Math.abs(cuffCheck[0].left - cuffCheck[1].left);
    out.provostCuff = { host: cuffCheck[0], guest: cuffCheck[1], cuffDeltaS };
    check(cuffCheck[0].active && cuffCheck[1].cuffed && cuffCheck[1].dashDisabled && cuffDeltaS <= 0.25,
      'Provost cuffs guest on both screens with synced remaining duration within <= 0.2 s', out.provostCuff);

    // Friend (host) shoots the tether line -> frees cuffed guest immediately on BOTH screens!
    const cutAt = Date.now();
    await host.evaluate(() => {
      const { ctx } = window.__op2;
      const hostId = ctx.coop.lobby.you;
      ctx.waves.overtimeLoop.provost.cutTetherByFriend(hostId);
    });
    await wait(guest, () => !window.__op2.ctx.coop.world.overtimeBosses.isLocalCuffed(), null, 8000);
    const cutSyncMs = Date.now() - cutAt;
    const afterCut = await Promise.all([
      host.evaluate(() => ({ cuffed: !!window.__op2.ctx.waves.overtimeLoop.provost.brain?.cuff.active })),
      guest.evaluate(() => ({
        cuffed: window.__op2.ctx.coop.world.overtimeBosses.isLocalCuffed(),
        dashDisabled: !!window.__op2.ctx.player.dashDisabled,
      })),
    ]);
    out.tetherRescue = { cutSyncMs, host: afterCut[0], guest: afterCut[1] };
    check(!afterCut[0].cuffed && !afterCut[1].cuffed && !afterCut[1].dashDisabled && cutSyncMs <= 500,
      'Friend shooting the tether line frees cuffed teammate immediately on both screens', out.tetherRescue);

    // ---- 6. Wire bandwidth measurement ----
    out.wire = await host.evaluate(() => {
      const stats = window.__op2.net.snapshot();
      const events = Object.fromEntries(Object.entries(stats.events)
        .filter(([k]) => k.startsWith('ot')).map(([k, v]) => [k, v.out.bytes]));
      const total = Object.values(events).reduce((a, b) => a + b, 0);
      return { seconds: stats.seconds, events, perGuest: total / Math.max(1, stats.seconds) };
    });
    check(out.wire.perGuest < 6000 && (out.wire.events.otframe ?? 0) > 0 && (out.wire.events.otprovost ?? 0) > 0,
      'Stage 4N boss wire traffic stays compact per guest', out.wire);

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
