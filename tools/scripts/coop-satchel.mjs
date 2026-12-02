// Co-op proof: a planted satchel charge is on the same thing, in the same place on it, on every screen, goes with it there,
// and goes off where the thrower's own is (src/weapons/hold.ts, the `stick` word in src/net/world/remoteFire.ts).
//
//   body   the host tosses a charge onto a husk. The guest's copy takes hold of the same bone at the same point (the
//          thrower's word, to the millimetre), the husk is walked 9 m across the room, and on both screens the charge is
//          still on him. Set off: the copy ends, and the blast on the guest's screen is where the host's charge was.
//   guest  the same the other way round: the guest throws, the host watches.
//   floor  a charge on the floor: the copy lies where the thrower's lies.
//
//   OP2_NO_HMR=1 npx vite --port 5520 --strictPort
//   node tools/shot.mjs --port 5520 --dpr 2 --w 1440 --h 900 --wait 500 --timeout 500 \
//     --script tools/scripts/coop-satchel.mjs --out tools/out/coop/satchel/satchel.png
//   COOP_SIM=lag:120,jitter:40,loss:0.05 for a bad network.  Or: node tools/scripts/coop-all.mjs --port <yours> --only satchel
import { writeFileSync } from 'node:fs';
import { ahead, calm, dummy, give, kit, live, startParty, teleport } from './coop-kit.mjs';

const SIM = process.env.COOP_SIM ?? '';
const TAG = SIM ? 'lag' : 'clean';

/** The page's own charges and its copies of the others', with what each holds. */
const charges = page => page.evaluate(() => {
  const { ctx } = window.__op2;
  return ctx.combat.projectiles.active.filter(p => p.sticky && p.source === 'satchel').map(p => {
    const h = p.hold;
    const on = h.body ? ctx.enemies.alive.find(e => e.char === h.body) : null;
    let off = null;
    if (h.object) {
      h.object.updateWorldMatrix(true, false);
      off = h.local.clone().applyMatrix4(h.object.matrixWorld).distanceTo(p.position);
    }
    return {
      copy: p.cosmetic, resting: p.resting, kind: h.kind, bone: h.bone, uid: on?.uid ?? 0, off,
      local: h.local.toArray().map(n => +n.toFixed(4)), at: p.position.toArray().map(n => +n.toFixed(3)),
      fromMan: on ? +p.position.distanceTo(on.center).toFixed(3) : null,
    };
  });
});
const manAt = (page, uid) => page.evaluate(uid => window.__op2.ctx.enemies.alive.find(e => e.uid === uid)?.position.toArray() ?? null, uid);
/** Aims at the enemy's chest and tosses one charge, as a click does. */
const toss = async (page, uid, sleep) => {
  await page.evaluate(uid => {
    const { ctx } = window.__op2;
    const enemy = ctx.enemies.alive.find(e => e.uid === uid);
    const d = enemy.center.clone().sub(ctx.player.eye);
    ctx.player.yaw = Math.atan2(-d.x, -d.z);
    // A toss leaves the hand with 3.5 m/s of lift: a little under the chest.
    ctx.player.pitch = Math.atan2(d.y - 0.35, Math.hypot(d.x, d.z));
    ctx.player.velocity.set(0, 0, 0);
    window.__op2.game.setState('playing');
    ctx.input.simulate('fire', true);
  }, uid);
  await sleep(80);
  await page.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
};
/** Counts the satchel blasts a page draws, with where. */
const watchBlasts = page => page.evaluate(() => {
  const { ctx } = window.__op2;
  if (window.__blasts) { window.__blasts.length = 0; return; }
  const list = window.__blasts = [];
  const real = ctx.fx.explosion;
  ctx.fx.explosion = (at, ...rest) => { list.push(at.toArray().map(n => +n.toFixed(2))); return real.call(ctx.fx, at, ...rest); };
});
const until = async (read, test, sleep, ms = 15000) => {
  const end = Date.now() + ms * (SIM ? 2 : 1);
  for (;;) {
    const value = await read();
    if (test(value) || Date.now() > end) return value;
    await sleep(120);
  }
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export default async function (host, { sleep, outDir }) {
  const out = { tag: TAG, sim: SIM || 'off', transport: process.env.COOP_NET ?? 'loop', errors: [], checks: [], failed: [], screenshots: [] };
  const { check: hard, progress, shot } = kit(outDir, `satchel-${TAG}`, out, sleep);
  const check = (condition, message, detail) => {
    if (condition) out.checks.push(message);
    else { out.failed.push({ message, detail }); progress(`FAILED: ${message} :: ${JSON.stringify(detail)?.slice(0, 600)}`); }
  };
  let party;
  try {
    party = await startParty(host, { mode: 'crucible', players: 2, net: SIM || undefined, out, progress, sleep });
    const guest = party.guests[0];
    await live(party, { enemies: 1 });
    await host.evaluate(() => { window.__op2.ctx.waves.update = () => {}; });
    await calm(host);
    const spot = async (metres, side = 0) => {
      const a = await ahead(host, metres);
      return [a.at[0] + Math.cos(a.yaw) * side, a.at[1], a.at[2] - Math.sin(a.yaw) * side];
    };
    const yaw = (await ahead(host, 0)).yaw;
    await sleep(600);

    for (const [name, thrower, watcher] of [['body', host, guest], ['guest', guest, host]]) {
      progress(`${name}: a charge on a husk`);
      await teleport(host, await spot(0, name === 'body' ? 0 : 2), yaw);
      await teleport(guest, await spot(0, name === 'body' ? 2 : 0), yaw);
      const uid = await dummy(host, await spot(6));
      await guest.waitForFunction(uid => window.__op2.ctx.enemies.alive.some(e => e.uid === uid), uid, { timeout: 30000 });
      await sleep(SIM ? 1500 : 700);
      for (const page of [host, guest]) { await give(page, 'satchel'); await watchBlasts(page); }
      await sleep(500);
      await toss(thrower, uid, sleep);
      const mine = await until(() => charges(thrower), c => c.some(x => !x.copy && x.resting), sleep);
      const own = mine.find(x => !x.copy);
      check(own?.resting && own.kind === 1 && own.uid === uid, `${name}: the thrower's charge took hold of the husk's bone`, mine);
      const theirs = await until(() => charges(watcher), c => c.some(x => x.copy && x.resting && x.kind === 1), sleep);
      const copy = theirs.find(x => x.copy);
      check(copy?.resting && copy.kind === 1 && copy.uid === uid, `${name}: the watcher's copy holds the same husk`, theirs);
      check(copy?.bone === own?.bone, `${name}: by the same bone (${own?.bone})`, { own, copy });
      const apart = own && copy ? dist(own.local, copy.local) : Infinity;
      check(apart < 0.002, `${name}: at the same point on it (${(apart * 1000).toFixed(1)} mm apart in the bone's own space)`, { own, copy });
      await shot(thrower, `${name}-thrower`);
      await shot(watcher, `${name}-watcher`);

      // The husk is walked 9 m across the room, at 4.5 m/s.
      const from = await manAt(host, uid);
      await host.evaluate(([uid, yaw]) => {
        const { ctx } = window.__op2;
        const enemy = ctx.enemies.alive.find(e => e.uid === uid);
        let left = 9;
        const walk = dt => {
          if (left <= 0 || !enemy.alive) { ctx.physics.preStep.delete(walk); enemy.velocity.set(0, 0, 0); return; }
          const step = Math.min(left, 4.5 * dt);
          left -= step;
          enemy.position.x += Math.cos(yaw) * step;
          enemy.position.z -= Math.sin(yaw) * step;
          enemy.velocity.set(Math.cos(yaw) * 4.5, 0, -Math.sin(yaw) * 4.5);
        };
        // (Each physics sub-step, so on a page that steps more than once a frame he goes further than 9 m: no matter.)
        ctx.physics.preStep.add(walk);
      }, [uid, yaw]);
      await sleep(1000);
      const mid = { own: (await charges(thrower)).find(x => !x.copy), copy: (await charges(watcher)).find(x => x.copy) };
      await sleep(SIM ? 3500 : 2200);
      const [toHost, toGuest] = [await manAt(host, uid), await manAt(guest, uid)];
      check(dist(from, toHost) > 8 && dist(from, toGuest) > 7, `${name}: the husk went ${dist(from, toHost).toFixed(1)} m on the host and ${dist(from, toGuest).toFixed(1)} m on the guest`, { from, toHost, toGuest });
      const after = { own: (await charges(thrower)).find(x => !x.copy), copy: (await charges(watcher)).find(x => x.copy) };
      out[name] = { own, copy, mid, after };
      // (A proof page draws no frames between its pictures, so the charge is as the projectiles' own step left it: on a husk
      // the toss knocked over, whose body gore moves after that step, up to a frame of his fall off the bone. A drawn frame
      // puts it right: tools/scripts/satchel-ride.mjs measures that as 0. And a husk on the floor lies a metre from where he
      // "stands".)
      for (const [who, c, m] of [['thrower', after.own, mid.own], ['watcher', after.copy, mid.copy]]) {
        check(c?.resting && c.kind === 1 && c.off < 0.1, `${name}: on the ${who}'s screen the charge is still on the bone (${(c?.off * 1000).toFixed(1)} mm off it)`, c);
        check(c && c.fromMan < 1.6, `${name}: and that is on the husk where he is now (${c?.fromMan} m from his chest)`, c);
        check(m?.resting && m.kind === 1 && m.off < 0.1 && m.fromMan < 1.6, `${name}: half way there too, on the ${who}'s screen`, m);
      }
      check(after.own && own && dist(after.own.at, own.at) > 8, `${name}: the charge went with him (${after.own ? dist(after.own.at, own.at).toFixed(1) : '?'} m from where it was thrown)`, after);
      await shot(thrower, `${name}-thrower-moved`);
      await shot(watcher, `${name}-watcher-moved`);

      // Set off with the clacker.
      const at = (await charges(thrower)).find(x => !x.copy)?.at;
      await thrower.evaluate(() => { window.__op2.game.setState('playing'); window.__op2.ctx.input.simulate('aim', true); });
      await sleep(80);
      await thrower.evaluate(() => window.__op2.ctx.input.simulate('aim', false));
      const gone = await until(() => charges(watcher), c => c.length === 0, sleep);
      check(gone.length === 0, `${name}: set off, the watcher's copy is gone`, gone);
      check((await charges(thrower)).length === 0, `${name}: and the thrower's own`, await charges(thrower));
      const seen = await until(() => watcher.evaluate(() => window.__blasts), b => b.length > 0, sleep, 6000);
      const nearest = at && seen.length ? Math.min(...seen.map(b => dist(b, at))) : Infinity;
      check(nearest < 0.6, `${name}: the blast on the watcher's screen is where the thrower's charge was (${nearest.toFixed(2)} m)`, { at, seen });
      out[name].blast = { at, seen };
      await sleep(900);
      await calm(host);
      await sleep(500);
    }

    progress('floor: a charge on the floor');
    await teleport(host, await spot(0), yaw);
    await teleport(guest, await spot(0, 2), yaw);
    await sleep(600);
    for (const page of [host, guest]) await give(page, 'satchel');
    await sleep(400);
    await host.evaluate(yaw => {
      const { ctx } = window.__op2;
      ctx.player.yaw = yaw; ctx.player.pitch = -0.5;
      window.__op2.game.setState('playing');
      ctx.input.simulate('fire', true);
    }, yaw);
    await sleep(80);
    await host.evaluate(() => window.__op2.ctx.input.simulate('fire', false));
    const mine = await until(() => charges(host), c => c.some(x => !x.copy && x.resting), sleep);
    const own = mine.find(x => !x.copy);
    const theirs = await until(() => charges(guest), c => c.some(x => x.copy && x.resting), sleep);
    await sleep(500);
    const copy = (await charges(guest)).find(x => x.copy);
    out.floor = { own, copy };
    check(own?.resting && copy?.resting, 'floor: the charge lies planted on both screens', { mine, theirs });
    const gap = own && copy ? dist(own.at, copy.at) : Infinity;
    check(gap < 0.05, `floor: in the same place (${(gap * 1000).toFixed(0)} mm apart)`, { own, copy });
    await host.evaluate(() => window.__op2.ctx.combat.projectiles.detonateStickies('satchel'));
    const gone = await until(() => charges(guest), c => c.length === 0, sleep);
    check(gone.length === 0, 'floor: set off, the copy is gone', gone);

    check(out.errors.length === 0, 'No page exceptions', out.errors);
    hard(out.failed.length === 0, 'Every check passed', out.failed.map(f => f.message));
    return out;
  } catch (error) {
    out.failure = error.stack ?? String(error);
    throw error;
  } finally {
    writeFileSync(`${outDir}/satchel-${TAG}-evidence.json`, JSON.stringify(out, null, 2));
    for (const page of party?.guests ?? []) await page.close().catch(() => {});
  }
}
