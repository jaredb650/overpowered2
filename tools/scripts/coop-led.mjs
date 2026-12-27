// Co-op proof: an enemy still in the fight on its muscles (gore overhaul 2, stage 4a), on a guest's screen. Two pages.
//
//   node tools/shot.mjs --port <yours> --dpr 2 --w 1440 --h 900 --wait 500 --timeout 300 \
//     --script tools/scripts/coop-led.mjs --out tools/out/coop/gore/led.png
//
// Asserts:
//   - a hard stagger the host's enemy may catch puts it on its muscles and leaves it in the fight (not downed), and the
//     guest's copy is on its muscles too, on its feet, led by the host's place for it, and not downed;
//   - while both are on their muscles the copy stands where the host's does;
//   - neither screen gets over hits the in-between way (`DevFlags.shared`), which is for playing alone;
//   - both are handed back standing, and nothing lay down on either screen;
//   - a second hard hit that fells the host's enemy takes the guest's copy off its feet too (the host's `down`);
//   - a host's body that loses its feet by itself takes the copy off its feet (the host's word, by its `downed` flag),
//     and a copy never goes down while the host's stands.
// Parts 1 to 3 are stage 4a's own rules, with stage 4b's nearest few off on both pages ("Physical bodies" Off). Part 4
// turns them on (8 on both): an enemy near both players is on its body on both screens with no hit at all, at full
// strength, the guest's copy told (it falls on the host's word alone), and it stays on its feet on both.
import { writeFileSync } from 'node:fs';
import { calm, kit, live, startParty } from './coop-kit.mjs';

/** Host: one Trooper standing still `metres` ahead of the first spawn, a step to the side. Returns its uid. */
const stand = (host, metres, side = 0) => host.evaluate(([metres, side]) => {
  const { ctx } = window.__op2, V = ctx.player.position.constructor;
  const s = ctx.world.playerSpawns[0];
  const p = new V(s.position.x - Math.sin(s.yaw) * metres + Math.cos(s.yaw) * side, s.position.y, s.position.z - Math.cos(s.yaw) * metres - Math.sin(s.yaw) * side);
  const snapped = p.clone();
  if (ctx.world.nav.nearest?.(p, 4, snapped)) p.copy(snapped);
  const e = ctx.enemies.spawn('trooper', p);
  if (!e) return 0;
  e.behaviours = []; e.attacks = []; e.mode = 'hold'; e.dummy = true;
  return e.uid;
}, [metres, side]);

/** Either page: what its own body of `uid` is doing. */
const body = (page, uid) => page.evaluate(uid => {
  const { ctx } = window.__op2;
  const e = ctx.coop.world.replicas?.get?.(uid)?.enemy ?? ctx.enemies.alive.find(e => e.uid === uid);
  if (!e) return null;
  const b = ctx.gore.downed(e.char);
  const hips = e.char.bones[0].matrixWorld.elements;
  return { at: e.position.toArray(), hips: [hips[12], hips[13], hips[14]], physical: e.physical === true, downed: e.downed, gore: !!b, led: b?.led === true,
    strength: b ? +b.strength.toFixed(2) : 1, alive: e.alive };
}, uid);

/** Host: a chest shot from the front. `sure` loads the dice against a fall, so what can stagger it does and nothing fells it. */
const hit = (host, uid, { amount, force, shock, sure }) => host.evaluate(([uid, amount, force, shock, sure]) => {
  const { ctx } = window.__op2, V = ctx.player.position.constructor;
  const e = ctx.enemies.alive.find(e => e.uid === uid);
  e.health = e.maxHealth;
  e.shock = shock; e.reactAt = 0;
  const bone = e.char.rig.bones.findIndex(b => b.region === 'chest');
  const point = new V().setFromMatrixPosition(e.char.bones[bone].matrixWorld);
  const dir = new V(e.position.x - ctx.player.position.x, 0, e.position.z - ctx.player.position.z).normalize();
  const before = Math.random;
  if (sure) Math.random = () => 0.999;
  try { ctx.enemies.applyDamage(e, { amount, type: 'bullet', point, dir, force, source: 'test', region: 'chest', bone }); } finally { Math.random = before; }
}, [uid, amount, force, shock, sure]);

const until = async (read, ok, sleep, ms = 8000) => {
  for (let waited = 0; waited < ms; waited += 50) { const v = await read(); if (ok(v)) return v; await sleep(50); }
  return read();
};
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const HARD = { amount: 18, force: 34, shock: 0.85, sure: true };

export default async function (host, { sleep, outDir }) {
  const out = { errors: [], checks: [], screenshots: [], seen: {} };
  const { check, progress, shot } = kit(outDir, 'led', out, sleep);
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', out, progress, sleep });
    const { guest } = party;
    await live(party);
    await calm(host);
    await host.evaluate(() => { window.__op2.ctx.waves.nextWaveIn = 1e9; });
    for (const page of party.pages) await page.evaluate(() => { const { ctx } = window.__op2; ctx.player.modifiers.invulnerable = true; ctx.player.yaw = ctx.world.playerSpawns[0].yaw; ctx.player.pitch = -0.1; });
    await guest.waitForFunction(() => window.__op2.ctx.enemies.alive.length === 0, null, { timeout: 2500 }).catch(() => {});
    const bodies = n => Promise.all(party.pages.map(page => page.evaluate(async n => { (await import('/src/enemies/alwaysOn.ts')).AlwaysOnTuning.count = n; }, n)));
    await bodies(0);

    // 1. A hard stagger it catches: on its muscles and in the fight on both screens, and handed back on both.
    const man = await stand(host, 7, -1);
    await until(() => body(guest, man), c => !!c, sleep);
    await sleep(700);
    await host.bringToFront();
    await hit(host, man, HARD);
    const taken = await body(host, man);
    check(taken?.physical && taken.led && !taken.downed, 'The host\'s enemy is on its muscles, led, and not downed', taken);
    const copied = await until(() => body(guest, man), c => c?.led, sleep, 3000);
    check(copied?.led && copied.physical && !copied.downed, 'The guest\'s copy is on its muscles too, led, and not downed', copied);
    await shot(guest, 'on-its-muscles');
    // While both last: the copy is on its feet where the host's stands, and it is never downed.
    let apart = 0, low = 9, wentDown = false, frames = 0;
    for (let i = 0; i < 40; i++) {
      const [h, g] = [await body(host, man), await body(guest, man)];
      if (!h?.led || !g?.led) break;
      apart = Math.max(apart, flat(h.at, g.hips));
      low = Math.min(low, g.hips[1]);
      wentDown ||= g.downed || h.downed;
      frames++;
      await sleep(50);
    }
    out.seen.led = { samples: frames, apart, lowestHips: low };
    check(frames >= 5, 'Both stayed on their muscles long enough to compare', out.seen.led);
    check(apart < 0.6, 'While on its muscles the copy\'s body stands where the host\'s enemy is', out.seen.led);
    check(low > 0.6 && !wentDown, 'The copy stayed on its feet and neither was downed', out.seen.led);
    // (Gore hands it back in its own update, and the enemy's flag goes on the enemies' next: both, or it is caught between.)
    const hostBack = await until(() => body(host, man), h => h && !h.gore && !h.physical, sleep, 9000);
    check(hostBack && !hostBack.gore && !hostBack.downed && !hostBack.physical, 'The host\'s enemy was handed back standing', hostBack);
    const guestBack = await until(() => body(guest, man), g => g && !g.gore && !g.physical, sleep, 6000);
    check(guestBack && !guestBack.gore && !guestBack.downed && guestBack.hips[1] > 0.6, 'The guest\'s copy was handed back standing', guestBack);
    await sleep(1200);
    const [there, here] = [await body(host, man), await body(guest, man)];
    check(flat(there.at, here.at) < 0.35, 'Handed back, the copy stands where the host\'s does', { host: there?.at, guest: here?.at });
    await shot(guest, 'handed-back');

    // 2. Hit hard again while it is on its muscles, hard enough to fell it: the host's word takes the copy down too.
    await hit(host, man, HARD);
    await until(() => body(guest, man), c => c?.led, sleep, 3000);
    await sleep(250);
    await hit(host, man, { amount: 10, force: 110, shock: 9, sure: false });
    const felled = await until(() => body(host, man), h => h?.downed, sleep, 2500);
    check(felled?.downed && !felled.physical, 'A second hard hit felled the host\'s enemy off its muscles', felled);
    const copyFell = await until(() => body(guest, man), g => g && g.gore && !g.led && g.hips[1] < 0.6, sleep, 4000);
    check(copyFell && copyFell.gore && !copyFell.led && copyFell.hips[1] < 0.6, 'The guest\'s copy went off its feet too', copyFell);
    await shot(guest, 'felled');
    const up = await until(() => body(host, man), h => h && !h.downed && !h.gore, sleep, 20000);
    check(up && !up.downed, 'The host\'s enemy got up', up);
    const copyUp = await until(() => body(guest, man), g => g && !g.gore, sleep, 6000);
    check(copyUp && !copyUp.gore, 'The guest\'s copy got up when the host\'s did', copyUp);
    // Up and itself again on the host (the get-up and its daze are over) before the next hit.
    await until(() => host.evaluate(uid => { const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid); return !!e && e.rising <= 0 && e.stagger <= 0 && !e.downed; }, man), ok => ok, sleep, 12000);
    await sleep(500);

    // 3. The host's body loses its feet by itself (its strength gone): the copy falls on the host's word alone.
    await hit(host, man, HARD);
    const third = await body(host, man);
    check(third?.physical && third.led, 'On its muscles again on the host', third);
    const again = await until(() => body(guest, man), c => c?.led, sleep, 3000);
    check(again?.led, 'On its muscles again on the guest', again);
    await host.evaluate(uid => { const { ctx } = window.__op2; const e = ctx.enemies.alive.find(e => e.uid === uid); ctx.gore.dropStanding(e.char); }, man);
    const lost = await until(() => body(host, man), h => h?.downed, sleep, 2000);
    check(lost?.downed, 'The host\'s enemy lost its feet and is downed', lost);
    const followed = await until(() => body(guest, man), g => g && g.gore && !g.led, sleep, 4000);
    check(followed && followed.gore && !followed.led, 'The guest\'s copy lost its feet on the host\'s word', followed);
    await shot(guest, 'lost-its-feet');

    // 4. Stage 4b: the nearest few always on their bodies, on both screens, each from its own view.
    await bodies(8);
    const near = await stand(host, 6, 1.5);
    const kept = await until(() => body(host, near), h => h?.physical && h.led, sleep, 4000);
    check(kept?.physical && kept.led && !kept.downed && kept.strength >= 0.97, 'Stage 4b: the host\'s enemy nearby is on its body with no hit, at full strength, not downed', kept);
    const keptCopy = await until(() => body(guest, near), g => g?.physical && g.led, sleep, 4000);
    check(keptCopy?.physical && keptCopy.led && !keptCopy.downed, 'Stage 4b: the guest\'s copy is on its own body too', keptCopy);
    const told = await guest.evaluate(uid => { const { ctx } = window.__op2; const e = ctx.coop.world.replicas?.get?.(uid)?.enemy; return ctx.gore.owned.get(e.char)?.rag?.muscle?.collapse?.stand?.told === true; }, near);
    check(told, 'Stage 4b: the guest\'s copy falls on the host\'s word alone (told)', told);
    // The in-between is for playing alone (`DevFlags.shared`): with others both screens have today's body, whatever was asked for.
    const way = page => page.evaluate(async uid => {
      const { DevFlags } = await import('/src/core/devflags.ts');
      const { ctx } = window.__op2;
      const e = ctx.coop.world.replicas?.get?.(uid)?.enemy ?? ctx.enemies.alive.find(e => e.uid === uid);
      return { recovery: DevFlags.recovery, between: !!ctx.gore.owned.get(e.char)?.rag?.muscle?.collapse?.stand?.between };
    }, near);
    const ways = [await way(host), await way(guest)];
    check(ways.every(w => w.recovery === 'today' && !w.between), 'Neither screen has the in-between in co-op', ways);
    let fell = false;
    for (let i = 0; i < 30; i++) {
      const [h, g] = [await body(host, near), await body(guest, near)];
      fell ||= !h?.alive || h.downed || g?.downed || (g?.gore && !g.led);
      await sleep(50);
    }
    check(!fell, 'Stage 4b: both stayed on their feet for 1.5 s', fell);
    await shot(guest, 'always-on');
    check(out.errors.length === 0, 'No page exceptions', out.errors);
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/led-evidence.json`, JSON.stringify(out, null, 2));
    for (const guest of party?.guests ?? []) await guest.close().catch(() => {});
  }
}
