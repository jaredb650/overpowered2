import { writeFileSync } from 'node:fs';
import { ahead, calm, dummy, inMatch, kit, startParty } from './coop-kit.mjs';

const prefix = 'gore-burn-torso';

function record(ids) {
  const { ctx } = window.__op2;
  const tracked = new Map(ctx.enemies.alive.filter(e => ids.includes(e.uid)).map(e => [e.char, e.uid]));
  const log = window.__goreRules = { opened: [], burned: [], kills: [] };
  const { gore } = ctx;
  const open = gore.blowOut.bind(gore);
  gore.blowOut = (char, damage) => {
    open(char, damage);
    if (tracked.has(char) && damage.torso === 'blowout') log.opened.push(tracked.get(char));
  };
  const burn = gore.burnOn.bind(gore);
  gore.burnOn = (char, fireproof) => {
    burn(char, fireproof);
    if (tracked.has(char)) log.burned.push(tracked.get(char));
  };
  ctx.events.on('enemy:killed', ({ enemy, damage }) => {
    if (ids.includes(enemy.uid)) log.kills.push([enemy.uid, damage.type, damage.source]);
  });
}

const observe = (party, uid) => Promise.all(party.pages.map(page => page.waitForFunction(
  uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 30000 },
)));

function strike(uid) {
  const { ctx } = window.__op2;
  const e = ctx.enemies.alive.find(enemy => enemy.uid === uid);
  const bone = e.char.rig.bones.findIndex(b => b.name === 'chest');
  const point = e.char.bones[bone].getWorldPosition(e.center.clone());
  const dir = point.clone().sub(ctx.player.eye).normalize();
  point.addScaledVector(dir, -0.12);
  ctx.enemies.applyDamage(e, { type: 'bullet', amount: 150, force: 120, source: 'ultramag', point, dir, bone, region: 'chest' });
}

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [] };
  const { check, progress } = kit(outDir, prefix, out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 3, net: process.env.COOP_SIM ?? '', out, progress, sleep });
    await inMatch(party.pages, party.mode.contract);
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const living = await dummy(host, (await ahead(host, 8)).at, 'trooper');
    const lethal = await dummy(host, (await ahead(host, 12)).at, 'trooper');
    const coated = await dummy(host, (await ahead(host, 16)).at, 'brute');
    const ids = [living, lethal, coated];
    await host.evaluate(uid => {
      const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
      e.maxHealth = e.health = 400;
    }, living);
    for (const uid of ids) await observe(party, uid);
    await Promise.all(party.pages.map(page => page.evaluate(record, ids)));

    await party.guest.evaluate(strike, living);
    await Promise.all(party.pages.map(page => page.waitForFunction(
      uid => window.__goreRules.opened.includes(uid), living, { timeout: 15000 },
    )));
    for (const page of party.pages) {
      check(await page.evaluate(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), living),
        'The living trunk opens and stays alive on this screen');
    }

    await party.guest.evaluate(strike, lethal);
    await Promise.all(party.pages.map(page => page.waitForFunction(
      uid => window.__goreRules.opened.includes(uid) && !window.__op2.ctx.enemies.alive.some(e => e.uid === uid),
      lethal, { timeout: 15000 },
    )));
    check(true, 'The killing trunk hit opens the body on all three screens');

    await party.guest.evaluate(uid => {
      const { ctx } = window.__op2;
      ctx.enemies.afflict(ctx.enemies.alive.find(e => e.uid === uid), 'burn', 8, 'direct');
    }, coated);
    const stillArmoured = await host.waitForFunction(uid => {
      const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid);
      // The slow burn (enemies/slowBurn.ts) would take a Brute 46.5 s: once the host has him alight, he does not roll and
      // is nearly burnt through, so the rest of the rule (armour untouched, the guest's kill) shows in seconds.
      if (e && e.burning > 0 && e.burnCollapseAt === 0 && e.burnCooked < 0.98) {
        e.burnRollAt = Infinity;
        e.burnCooked = 0.98;
      }
      return e?.burnCollapseAt > 0 ? e.armor : null;
    }, coated, { timeout: 15000 });
    check(await stillArmoured.jsonValue() > 160, 'A guest’s direct coating dooms a Brute through intact armour');
    await Promise.all(party.pages.map(page => page.waitForFunction(
      uid => window.__goreRules.burned.includes(uid) && !window.__op2.ctx.enemies.alive.some(e => e.uid === uid),
      coated, { timeout: 15000 },
    )));
    out.screens = await Promise.all(party.pages.map(page => page.evaluate(() => window.__goreRules)));
    check(out.screens[0].kills.some(([uid, type, source]) => uid === coated && type === 'fire' && source === 'burn'),
      'The host records an ordinary fire death');
    check(out.screens[1].kills.some(([uid, type]) => uid === coated && type === 'fire'),
      'The guest who lit the fire gets the kill');
    check(out.screens.every(s => s.opened.length === 2 && s.burned.length === 1), 'Each screen draws each opening and burn death once', out.screens);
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
