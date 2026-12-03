// Co-op: a guest sees the burning man's posture (gore overhaul 2, stage 3b; postures.ts `burning`). The host sets three troopers
// alight; on both screens, polled for a few seconds: each living burning man's animator posture is `burning` (the guest's from
// the posture number in the snapshot, the host's from EnemyManager.burnPose), and the dead ones curl on each screen's own
// ragdoll (`gore.fire.curling`).
//
//   node tools/shot.mjs --port <yours> --url "/?coop=host" --script tools/scripts/coop-burn-posture.mjs --wait 0 --timeout 300 --out tools/out/<you>/coop-burn-posture.png
//   (or through coop-all.mjs: --only burn-posture)
import { writeFileSync } from 'node:fs';
import { ahead, calm, dummy, inMatch, kit, startParty } from './coop-kit.mjs';

const prefix = 'burn-posture';

const observe = (party, uid) => Promise.all(party.pages.map(page => page.waitForFunction(
  uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 30000 },
)));

/** Postures of the men named, and how many of their corpses are curling, on this screen now. */
function look(ids) {
  const { ctx } = window.__op2;
  const living = ctx.enemies.alive.filter(e => ids.includes(e.uid)).map(e => ({ uid: e.uid, burning: e.burning > 0, posture: e.char.anim.posture?.name, survivor: e.burnSurvivor === true, burnt: e.burnt === true }));
  const fire = ctx.gore.fire;
  let curling = 0;
  for (const b of ctx.gore.bodies ?? []) if (fire.curling(b.char)) curling++;
  return { t: ctx.time.elapsed, living, curling };
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 2, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const ids = [];
    for (const d of [8, 10, 12]) ids.push(await dummy(host, (await ahead(host, d)).at, 'trooper'));
    // A fourth, off to the side, who will roll his fire out (enemies/slowBurn.ts) half a second in.
    const side = await ahead(host, 9);
    side.at[0] += Math.cos(side.yaw) * 4;
    side.at[2] -= Math.sin(side.yaw) * 4;
    const roller = await dummy(host, side.at, 'trooper');
    for (const uid of [...ids, roller]) await observe(party, uid);
    await host.evaluate(([ids, roller]) => {
      const { ctx } = window.__op2;
      for (const e of ctx.enemies.alive.filter(e => ids.includes(e.uid))) {
        ctx.enemies.afflict(e, 'burn', 30, 'direct');
        // The slow burn: they burn about 31.5 s. Not rolling, so all three are still alight when they are hastened below.
        e.burnRollAt = Infinity;
      }
      const r = ctx.enemies.alive.find(e => e.uid === roller);
      ctx.enemies.afflict(r, 'burn', 2.5);
      r.burnRollAt = ctx.enemies.w.now + 0.5;
    }, [ids, roller]);
    const seen = { host: [], guest: [] };
    for (let i = 0; i < 70; i++) {
      seen.host.push(await host.evaluate(look, ids));
      seen.guest.push(await party.guest.evaluate(look, ids));
      await sleep(100);
    }
    // Burnt through now, so they die burning (1.5 s on) and their corpses curl.
    await host.evaluate(ids => {
      for (const e of window.__op2.ctx.enemies.alive.filter(e => ids.includes(e.uid))) e.burnCooked = 0.999;
    }, ids);
    for (let i = 0; i < 40; i++) {
      seen.host.push(await host.evaluate(look, ids));
      seen.guest.push(await party.guest.evaluate(look, ids));
      await sleep(100);
    }
    // The man who rolled: by now up on his feet (or getting there), a burn survivor, on both screens.
    let rolled = { host: null, guest: null };
    for (let i = 0; i < 80; i++) {
      rolled = { host: (await host.evaluate(look, [roller])).living[0] ?? null, guest: (await party.guest.evaluate(look, [roller])).living[0] ?? null };
      if (rolled.host?.posture === 'scorched' && rolled.guest?.posture === 'scorched' && rolled.guest?.survivor) break;
      await sleep(100);
    }
    out.rolled = rolled;
    check(rolled.host?.survivor === true && rolled.host.burning === false, 'The host has the man who rolled as a burn survivor, fire out', rolled.host);
    check(rolled.host?.posture === 'scorched' && rolled.guest?.posture === 'scorched', 'Both screens show him in the scorched posture', rolled);
    check(rolled.guest?.survivor === true && rolled.guest?.burnt === true && rolled.guest.burning === false, 'The guest knows him as a burnt survivor (for his sobbing)', rolled.guest);
    out.samples = { host: seen.host.filter((_, i) => i % 5 === 0), guest: seen.guest.filter((_, i) => i % 5 === 0) };
    for (const [who, rows] of Object.entries(seen)) {
      const burningRows = rows.flatMap(r => r.living.filter(l => l.burning));
      const posed = burningRows.filter(l => l.posture === 'burning').length;
      const share = burningRows.length ? posed / burningRows.length : 0;
      const curling = Math.max(...rows.map(r => r.curling));
      out[who] = { share: +share.toFixed(2), samples: burningRows.length, curling };
      check(burningRows.length > 5 && share > 0.8, `The ${who} sees the burning men hunched in the burning posture (${(share * 100).toFixed(0)}% of samples)`, { share });
      check(curling >= 1, `The ${who} sees their corpses curl on its own ragdolls`, { curling });
    }
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/${prefix}-evidence.json`, JSON.stringify(out, null, 2));
    for (const guest of party?.guests ?? []) await guest.close().catch(() => {});
  }
}
