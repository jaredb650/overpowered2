// Stage 1 Overtime proofs. Runs through coop-all.mjs on two real game pages.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inMatch, kit, lateGuest, live, resetNet, startParty } from './coop-kit.mjs';

const CASE = process.env.COOP_OT_CASE ?? 'choice';

const wait = (page, fn, arg = null, timeout = 30000) => page.waitForFunction(fn, arg, { timeout, polling: 80 });
const round = (page, n) => wait(page, n => window.__op2.ctx.waves.wave === n, n);

async function jump(host, n, enter) {
  await host.evaluate(([n, enter]) => {
    const { ctx } = window.__op2;
    for (const enemy of [...ctx.enemies.alive]) ctx.enemies.withdraw(enemy);
    ctx.enemies.queued = 0;
    if (enter) {
      ctx.waves.enterOvertime();
      let seed = 7;
      ctx.waves.overtimeLoop.roll = () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let x = seed;
        x = Math.imul(x ^ (x >>> 15), x | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
      };
    }
    ctx.waves.jumpTo(n);
  }, [n, enter]);
}

async function seeOffer(party) {
  const { host, pages } = party;
  await jump(host, 10, false);
  await round(host, 10);
  await host.evaluate(() => window.__op2.ctx.enemies.outpost.commander.person.summon());
  await wait(host, () => window.__op2.ctx.enemies.outpost.commander.person.body?.alive === true);
  await host.evaluate(() => {
    const { ctx } = window.__op2;
    const target = ctx.enemies.outpost.commander.person.body;
    ctx.waves.cursor = ctx.waves.queue.length;
    ctx.waves.seat = 0;
    ctx.enemies.queued = 0;
    for (const enemy of [...ctx.enemies.alive]) if (enemy !== target) ctx.enemies.withdraw(enemy);
    target.armor = 0;
    if (target.plates) target.plates.length = 0;
    target.health = 5;
    const point = target.center.clone();
    const dir = point.clone().set(0, 0, 1);
    ctx.enemies.applyDamage(target, { amount: 9999, point, dir, source: 'smg', type: 'bullet', force: 0, region: 'chest' });
  });
  await Promise.all(pages.map(page => page.locator('.cq-ot-form').waitFor({ state: 'visible', timeout: 60000 })));
}

async function choice(party, check, out) {
  const { host, guest, pages } = party;
  await seeOffer(party);
  check(await guest.getByRole('button', { name: 'Accept overtime' }).count() === 0, 'The guest sees the form and the host has the answer buttons');
  const before = await host.evaluate(() => window.__op2.ctx.time.elapsed);
  await party.sleep(350);
  check(await host.evaluate(() => window.__op2.ctx.time.elapsed) > before, 'The world keeps running under the form');
  await Promise.all(pages.map(page => page.evaluate(() => {
    window.__otStarts = [];
    const { ctx } = window.__op2;
    ctx.events.on('wave:start', e => {
      if (e.wave >= 11) window.__otStarts.push({ now: ctx.waves.wave, start: ctx.coop.world.team.overtimeRound?.waveStart });
    });
  })));
  await host.getByRole('button', { name: 'Accept overtime' }).click();
  await Promise.all(pages.map(page => wait(page, () => window.__op2.ctx.coop.world.team.overtimeChoice?.answer === 'accept')));
  out.break = await host.evaluate(() => window.__op2.ctx.waves.nextWaveIn);
  check(out.break > 58 && out.break <= 60, 'Accept starts the 60 second break', out.break);
  await host.evaluate(() => { window.__op2.ctx.waves.nextWaveIn = 0.1; });
  await Promise.all(pages.map(page => round(page, 11)));
  await Promise.all(pages.map(page => wait(page, () => window.__otStarts.length === 1)));
  out.starts = await Promise.all(pages.map(page => page.evaluate(() => ({
    start: window.__otStarts[0], rate: document.querySelector('.cmd-chip.overtime.on')?.textContent,
  }))));
  check(out.starts.every(s => s.start.now === 11 && Number.isFinite(s.start.start) && s.start.start === out.starts[0].start.start),
    'Both counters say round 11 during the wave-start event with the same host timestamp', out.starts);
  check(out.starts.every(s => s.rate?.includes('1.5')), 'Both screens show time and a half', out.starts);

  for (const page of [guest, host]) await page.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.player.die('proof');
  });
  await Promise.all(pages.map(page => wait(page, () => window.__op2.ctx.coop.world.team.ending === 'overtime')));
  check((await guest.locator('.cq-over .cq-big').textContent()).includes('OVERTIME ENDED, ROUND 11'), 'Team death shows the Overtime ending on the guest');
}

const airState = (page, hosting) => page.evaluate(hosting => {
  const { ctx } = window.__op2;
  const { world } = ctx.coop;
  const men = [];
  const roped = [];
  let transports = 0;
  let ropes = 0;
  if (hosting) {
    for (const vehicle of ctx.enemies.vehicles.live) {
      if (!vehicle.alive || vehicle.def.kind !== 'transport' || vehicle.phase === 'crashing') continue;
      transports++;
      ropes += vehicle.ropes.filter(rope => rope.visible).length;
      for (const { enemy } of vehicle.rappelling) roped.push([enemy.uid, enemy.position.toArray()]);
    }
    for (const { enemy, canopy } of ctx.waves.overtimeLoop.paratroopers.chutes) {
      if (canopy.visible && canopy.parent && enemy.alive) men.push([enemy.uid, enemy.position.toArray()]);
    }
  } else {
    world.vehicles.each((_id, kind, root) => { if (kind === 'transport' && root.visible && root.parent) transports++; });
    world.overtimeAir.eachCanopy((uid, mesh) => men.push([uid, mesh.position.toArray()]));
    ropes = ctx.render.scene.children.filter(mesh => mesh.name === 'transport-rope' && mesh.visible).length;
    for (const [uid, replica] of world.replicas) roped.push([uid, replica.enemy.position.toArray()]);
  }
  men.sort(([a], [b]) => a - b);
  return { men, roped, transports, ropes, plane: !!ctx.render.scene.getObjectByName('overtime-drop-plane')?.visible };
}, hosting);

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

async function air(party, check, out) {
  const { host, guest, sleep } = party;
  await resetNet(host);
  await jump(host, 15, true);
  await Promise.all([round(host, 15), round(guest, 15)]);
  const start = Date.now();
  out.samples = [];
  out.planes = [false, false];
  out.transports = [false, false];
  out.ropes = [false, false];
  let firstSampleAt = 0;
  let last = [];
  while (Date.now() - start < 25000 && (out.samples.length < 3 || !out.ropes.every(Boolean) || !out.planes.every(Boolean))) {
    const [h, g] = last = await Promise.all([airState(host, true), airState(guest, false)]);
    for (const [i, value] of [h, g].entries()) {
      out.planes[i] ||= value.plane;
      out.transports[i] ||= value.transports > 0;
      out.ropes[i] ||= value.ropes > 0;
    }
    const now = Date.now();
    if (out.samples.length < 3 && now - firstSampleAt > 300 && h.men.length > 0 && h.transports > 0
      && g.transports > 0 && JSON.stringify(h.men.map(([uid]) => uid)) === JSON.stringify(g.men.map(([uid]) => uid))) {
      out.samples.push({ atMs: now - start, canopyCount: [h.men.length, g.men.length], transports: [h.transports, g.transports],
        canopyDistances: h.men.map(([, at], i) => distance(at, g.men[i][1])),
        ropeDistances: h.roped.flatMap(([uid, at]) => {
          const replica = g.roped.find(([id]) => id === uid);
          return replica ? [distance(at, replica[1])] : [];
        }) });
      firstSampleAt = now;
    }
    await sleep(80);
  }
  check(out.planes.every(Boolean), 'Both screens saw the drop plane', out.planes);
  check(out.transports.every(Boolean) && out.ropes.every(Boolean), 'Both screens saw a rope transport and extended ropes', out.ropes);
  check(out.samples.length === 3, 'Three spaced samples show the transport and the same open canopies', { samples: out.samples, last });
  out.maxCanopyError = Math.max(...out.samples.flatMap(s => s.canopyDistances));
  check(out.maxCanopyError <= 1.5, 'The parachuting men match within 1.5 m in all three samples', out.samples);
  await sleep(Math.max(0, 16000 - (Date.now() - start)));
  out.wire = await host.evaluate(() => {
    const { ctx, net } = window.__op2;
    const stats = net.snapshot();
    const events = Object.fromEntries(Object.entries(stats.events)
      .filter(([k]) => k.startsWith('ot') || k === 'wave').map(([k, v]) => [k, v.out.bytes]));
    const ropes = stats.series['overtime.ropeBytes'];
    const ropeBytes = ropes ? ropes.n * ropes.mean : 0;
    return { wave: ctx.waves.wave, enemies: ctx.enemies.alive.length, seconds: stats.seconds, events, ropeBytes,
      perGuest: (Object.values(events).reduce((total, n) => total + n, 0) + ropeBytes) / stats.seconds };
  });
  check(out.wire.wave === 15 && out.wire.enemies > 0 && out.wire.events.otair > 0 && out.wire.ropeBytes > 0 && out.wire.perGuest < 1500,
    'The round 15 fight adds less than 1,500 bytes a second for the guest', out.wire);
}

async function late(party, check, out) {
  await jump(party.host, 12, true);
  await round(party.host, 12);
  const newcomer = await lateGuest(party, 'OVERTIME-LATE');
  await inMatch([newcomer], 'outpost');
  await round(newcomer, 12);
  await wait(newcomer, () => window.__op2.ctx.coop.world.team.overtimeJoin?.round === 12 &&
    document.querySelector('.cmd-box.on .cmd-name')?.textContent.includes('Whitcombe'));
  out.late = await newcomer.evaluate(() => ({
    round: window.__op2.ctx.waves.wave,
    catchup: window.__op2.ctx.coop.world.team.overtimeJoin,
    name: document.querySelector('.cmd-box.on .cmd-name')?.textContent,
    rate: document.querySelector('.cmd-chip.overtime.on')?.textContent,
  }));
  check(out.late.round === 12 && out.late.catchup.command === 'Whitcombe' && out.late.name.includes('Whitcombe') && out.late.rate?.includes('1.5'),
    'A new guest sees round 12, Whitcombe’s name and the score rate', out.late);
}

export default async function (host, { outDir, sleep }) {
  const out = { case: CASE, checks: [], errors: [], screenshots: [] };
  const { check, progress } = kit(outDir, 'coop-overtime', out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'outpost', progress, sleep, out });
    await live(party);
    await { choice, air, late }[CASE](party, check, out);
    check(out.errors.length === 0, 'The pages had no script errors', out.errors);
  } catch (error) {
    out.failure = error.message;
    throw error;
  } finally {
    writeFileSync(join(outDir, 'coop-overtime-evidence.json'), JSON.stringify(out, null, 2));
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
  return out;
}
