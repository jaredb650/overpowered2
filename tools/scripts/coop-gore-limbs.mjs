import { writeFileSync } from 'node:fs';
import { ahead, calm, dummy, inMatch, kit, startParty } from './coop-kit.mjs';

const name = 'gore-limbs';

function state(uid) {
  const { ctx } = window.__op2;
  const enemy = ctx.enemies.alive.find(e => e.uid === uid);
  return enemy && { cuts: [...enemy.char.severed], strips: [...enemy.char.strippedLimbs.keys()] };
}

function strike({ uid, name, fraction }) {
  const { ctx } = window.__op2;
  const e = ctx.enemies.alive.find(enemy => enemy.uid === uid);
  const bone = e.char.rig.bones.findIndex(b => b.name === name);
  const def = e.char.rig.bones[bone];
  const end = def.distalJoint === undefined ? def.hit.to : e.char.rig.bones[def.distalJoint].offset;
  const point = ctx.player.eye.clone().set(...end).multiplyScalar(fraction);
  point.z += 0.04;
  e.char.bones[bone].localToWorld(point);
  const dir = point.clone().sub(ctx.player.eye).normalize();
  ctx.enemies.applyDamage(e, { type: 'bullet', amount: 150, force: 120, severMult: 2, source: 'ultramag',
    point, dir, bone, region: def.region });
  return { strips: e.char.strippedLimbs.size, cuts: e.char.severed.size, bone };
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [] };
  const { check, progress } = kit(outDir, name, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 3, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const uid = await dummy(host, (await ahead(host, 7)).at, 'husk');
    await host.evaluate(uid => { window.__op2.ctx.enemies.alive.find(e => e.uid === uid).health = 400; }, uid);
    for (const page of party.pages) {
      await page.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 15000 });
      await page.evaluate(uid => { window.__op2.ctx.enemies.alive.find(e => e.uid === uid).health = 400; }, uid);
    }

    const predicted = await party.guest.evaluate(strike, { uid, name: 'shinR', fraction: 0.4 });
    check(predicted.strips === 0 && predicted.cuts === 0, 'The guest leaves the cut decision to the host', predicted);
    await Promise.all(party.pages.map(page => page.waitForFunction(({ uid, bone }) => {
      const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
      return e?.char.strippedLimbs.has(bone);
    }, { uid, bone: predicted.bone }, { timeout: 15000 })));
    out.first = await Promise.all(party.pages.map(page => page.evaluate(state, uid)));
    check(out.first.every(s => s.strips.length === 1 && s.cuts.length === 0), 'The host, shooter and observer each show one strip', out.first);

    await host.evaluate(strike, { uid, name: 'shinR', fraction: 0.4 });
    await Promise.all(party.pages.map(page => page.waitForFunction(uid => window.__op2.ctx.enemies.alive
      .find(e => e.uid === uid)?.char.severed.has('shinR'), uid, { timeout: 15000 })));
    await host.evaluate(strike, { uid, name: 'handR', fraction: 0.6 });
    await Promise.all(party.pages.map(page => page.waitForFunction(uid => window.__op2.ctx.enemies.alive
      .find(e => e.uid === uid)?.char.severed.has('handR'), uid, { timeout: 15000 })));
    out.second = await Promise.all(party.pages.map(page => page.evaluate(state, uid)));
    check(out.second.every(s => s.strips.length === 1 && s.cuts.includes('footR') && !s.cuts.includes('forearmR')),
      'The second heavy hit cuts the shin and a hand hit only cuts the hand on all three screens', out.second);
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/${name}-evidence.json`, JSON.stringify(out, null, 2));
    for (const guest of party?.guests ?? []) await guest.close().catch(() => {});
  }
}
