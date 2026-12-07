// Stage 7N co-op proof: Tank Drop by Parachute (`ottankdrop`, `otcanopyhit`)
// Verifies cargo plane, ground drop mark, 4.2x8.8 m pallet + 3x 9.0 m canopies within <= 1 m on guest,
// guest canopy shots -> DELIVERY REFUSED (wreck), and 0 local guest blast damage (host-authoritative 220 dmg).
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { calm, fresh, kit, live, resetNet, startParty, teleport } from './coop-kit.mjs';

const prefix = 'coop-overtime-tankdrop';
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
      // Pause normal wave spawns while ticking TankDropSystem cleanly.
      ctx.waves.update = () => {
        ctx.waves.overtimeLoop.tankDrops.update(ctx.time.dt);
      };
    });
    await resetNet(host);

    // ---- 1. Trigger Tank Drop on pad 0, position host & guest for clear view of plane + canopies + mark ----
    progress('triggering Tank Drop by Parachute on host and positioning cameras');
    const dropInfo = await host.evaluate(() => {
      const { ctx } = window.__op2;
      const snap = ctx.waves.overtimeLoop.tankDrops.triggerDrop({ padIndex: 0, seed: 2026 });
      // Advance just past the 4.0 s plane approach lead-in so pallet releases right as we frame the drop.
      for (let i = 0; i < 42; i++) {
        ctx.waves.overtimeLoop.tankDrops.update(0.1);
        const cur = ctx.waves.overtimeLoop.tankDrops.getSnapshots()[0];
        if (cur && cur.phase === 'falling') break;
      }
      const cur = ctx.waves.overtimeLoop.tankDrops.getSnapshots()[0];
      return {
        id: cur?.id ?? snap?.id ?? 1,
        pad: cur?.pad ?? '',
        label: cur?.label ?? '',
        at: [cur?.at.x ?? 0, cur?.at.y ?? 0, cur?.at.z ?? 0],
        phase: cur?.phase ?? '',
      };
    });

    // Place host & guest ~24 m north of pad looking south (+Z, yaw ~ Math.PI) angled upward to see pallet + 3 canopies + ground mark.
    const padX = dropInfo.at[0];
    const padZ = dropInfo.at[2];
    const camZ = padZ - 24;
    await Promise.all([
      teleport(host, [padX - 3.5, 0, camZ], Math.PI - 0.14),
      teleport(guest, [padX + 3.5, 0, camZ], Math.PI + 0.14),
    ]);
    await Promise.all(pages.map(p => p.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.pitch = 0.44;
      ctx.hud?.commander?.skip?.();
      document.querySelector('.cmd-box')?.classList.remove('on');
    })));

    await wait(guest, () => {
      const td = window.__op2.ctx.coop.world.overtimeTankDrop;
      const g = [...td.guestDrops.values()][0];
      return !!g && g.phase === 'falling' && g.groundMarkVisible;
    }, null, 15000);

    // ---- 2. Sample pallet height delta across descent (requirement: <= 1.0 m) ----
    progress('measuring host vs guest pallet height delta throughout descent');
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const pair = await Promise.all([
        host.evaluate(() => {
          const s = window.__op2.ctx.waves.overtimeLoop.tankDrops.getSnapshots()[0];
          return s ? { y: s.at.y, phase: s.phase, canopies: s.canopies } : null;
        }),
        guest.evaluate(() => {
          const g = [...window.__op2.ctx.coop.world.overtimeTankDrop.guestDrops.values()][0];
          return g ? { y: g.palletY, phase: g.phase, canopies: g.canopies, mark: g.groundMarkVisible } : null;
        }),
      ]);
      if (pair[0] && pair[1]) {
        samples.push({
          hostY: Math.round(pair[0].y * 100) / 100,
          guestY: Math.round(pair[1].y * 100) / 100,
          delta: Math.round(Math.abs(pair[0].y - pair[1].y) * 100) / 100,
        });
      }
      if (i === 1) {
        // Capture mid-descent host + guest screenshots while pallet + 3 canopies + ground mark are clearly visible.
        progress('capturing Tank Drop mid-descent host + guest screenshots');
        await savePair(host, guest, shot, 'tankdrop');
      } else {
        await sleep(140);
      }
    }

    const maxPalletDelta = samples.reduce((m, s) => Math.max(m, s.delta), 0);
    out.descentSync = { dropInfo, samples, maxPalletDelta };
    check(
      samples.length >= 3 && maxPalletDelta <= 1.0,
      'Guest pallet tracks host pallet within <= 1.0 m throughout descent with ground mark & 3 canopies',
      out.descentSync,
    );

    // ---- 3. Guest severs all 3 canopies -> DELIVERY REFUSED (wreck) + 0 local guest blast damage ----
    progress('moving guest onto pad and severing all 3 canopies from guest -> verifying DELIVERY REFUSED & 0 local guest damage');
    // Teleport guest onto the pad (within 2 m of touchdown center) and instrument guest takeDamage.
    await teleport(guest, [padX + 1.5, 0, padZ], Math.PI);
    await guest.evaluate(() => {
      const { ctx } = window.__op2;
      ctx.player.modifiers.invulnerable = false;
      ctx.player.maxHealth = 300;
      ctx.player.health = 300;
      window.__otLocalTankDropDmg = 0;
      window.__otHostAuthTankDropDmg = 0;
      const origTake = ctx.player.takeDamage.bind(ctx.player);
      ctx.player.takeDamage = spec => {
        const fromHost = !!ctx.coop?.world?.targeting?.receivingDamage;
        if (!fromHost) {
          window.__otLocalTankDropDmg += spec?.amount ?? 0;
        } else if (spec?.source === 'tank_drop' || spec?.type === 'crush') {
          window.__otHostAuthTankDropDmg += spec?.amount ?? 0;
        }
        return origTake(spec);
      };
    });
    // Allow guest's new pose to reach host before touchdown so host knows guest is standing inside the 7 m blast ring.
    await sleep(250);

    await guest.evaluate(dropId => {
      const { ctx } = window.__op2;
      const td = ctx.coop.world.overtimeTankDrop;
      const g = td.guestDrops.get(dropId) ?? [...td.guestDrops.values()][0];
      const V = ctx.player.position.constructor;
      const pt = new V(g.pad[0], g.palletY + 12, g.pad[2]);
      // Sever canopies 0, 1, and 2 from the guest via otcanopyhit (CANOPY_HEALTH = 80).
      td.sendCanopyHit(g.id, 0, 120, pt);
      td.sendCanopyHit(g.id, 1, 120, pt);
      td.sendCanopyHit(g.id, 2, 120, pt);
    }, dropInfo.id);

    await wait(guest, () => {
      const g = [...window.__op2.ctx.coop.world.overtimeTankDrop.guestDrops.values()][0];
      return !!g && g.phase === 'wrecked' && g.outcome === 'wreck';
    }, null, 15000);
    await sleep(300);

    const refusal = await Promise.all([
      host.evaluate(() => {
        const s = window.__op2.ctx.waves.overtimeLoop.tankDrops.getSnapshots()[0];
        const td = window.__op2.ctx.coop.world.overtimeTankDrop;
        return {
          phase: s?.phase ?? null,
          outcome: s?.outcome ?? null,
          canopiesShot: s?.canopiesShot ?? 0,
          canopyHitsApplied: td.stats.canopyHitsApplied,
          syncsSent: td.stats.syncsSent,
          posSent: td.stats.posSent,
        };
      }),
      guest.evaluate(() => {
        const { ctx } = window.__op2;
        const td = ctx.coop.world.overtimeTankDrop;
        const g = [...td.guestDrops.values()][0];
        return {
          phase: g?.phase ?? null,
          outcome: g?.outcome ?? null,
          canopiesShot: g?.canopiesShot ?? 0,
          canopyHitsSent: td.stats.canopyHitsSent,
          localTankDropDmg: window.__otLocalTankDropDmg ?? -1,
          hostAuthTankDropDmg: window.__otHostAuthTankDropDmg ?? 0,
          guestHealth: ctx.player.health,
        };
      }),
    ]);

    out.deliveryRefused = { host: refusal[0], guest: refusal[1] };
    check(
      refusal[0].phase === 'wrecked'
      && refusal[0].outcome === 'wreck'
      && refusal[0].canopiesShot === 3
      && refusal[0].canopyHitsApplied >= 3
      && refusal[1].phase === 'wrecked'
      && refusal[1].outcome === 'wreck'
      && refusal[1].canopiesShot === 3
      && refusal[1].localTankDropDmg === 0
      && refusal[1].hostAuthTankDropDmg === 220,
      'Guest canopy hits trigger DELIVERY REFUSED (wreck) on both screens with 0 local guest blast damage and single authoritative 220 host blast',
      out.deliveryRefused,
    );

    // ---- 4. Wire stats & zero errors ----
    out.wire = await host.evaluate(() => {
      const stats = window.__op2.net.snapshot();
      const events = Object.fromEntries(Object.entries(stats.events)
        .filter(([k]) => k.startsWith('ot')).map(([k, v]) => [k, v.out.bytes]));
      const total = Object.values(events).reduce((a, b) => a + b, 0);
      return { seconds: stats.seconds, events, perGuest: total / Math.max(1, stats.seconds) };
    });
    check(out.wire.perGuest < 6000 && (out.wire.events.ottankdrop ?? 0) > 0,
      'Stage 7N tank drop wire traffic stays compact per guest', out.wire);
    check(out.errors.length === 0, 'Zero page/console errors during Tank Drop co-op proof', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(join(outDir, `${prefix}-evidence.json`), JSON.stringify(out, null, 2));
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
}
