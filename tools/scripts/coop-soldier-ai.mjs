// Co-op proof for Soldier AI 2 (docs/notes/soldier-ai.md): what the host's men do is what a guest sees, and a guest counts as much as the
// host does. A man slapped by his friend and a man who goes over something waist-high look the same on both screens; a guest's sights on a
// man make him duck; the last man's call and his end reach the guest, words and all; what men say has the same row on both.
//
//   node tools/shot.mjs --port <yours> --url "/" --timeout 600 --script tools/scripts/coop-soldier-ai.mjs --out tools/out/<you>/coop.png
import { calm, fresh, inMatch, kit, live, startParty, teleport } from './coop-kit.mjs';

const wait = (page, fn, arg = null, timeout = 30000) => page.waitForFunction(fn, arg, { timeout, polling: 30 });
void fresh; void inMatch;

/** One squad of `n` where the map is open, everybody else gone, nobody shooting. Their uids, and where they stand. */
const field = (host, n, at) => host.evaluate(({ n, at }) => {
  const { ctx } = window.__op2, o = ctx.enemies.outpost;
  ctx.waves.update = () => {};
  Object.defineProperty(o.waves, 'wave', { configurable: true, get: () => 9, set: () => {} });
  for (const e of [...ctx.enemies.alive]) ctx.enemies.withdraw(e);
  o.spotter.gather = () => 0;
  const c = ctx.player.position.clone().set(at[0], 0, at[1]);
  ctx.world.nav.nearest(c, 6, c);
  o.formSquad(n, c);
  const q = o.squads[o.squads.length - 1];
  const men = [];
  for (let i = 0; i < n; i++) { const p = c.clone(); p.x += i * 1.4; ctx.world.nav.nearest(p, 3, p); const e = ctx.enemies.spawn('trooper', p); e.attacks = []; men.push(e); }
  q.update = () => {};
  window.__q = q;
  window.__men = men.map(e => o.soldiers.find(s => s.e === e));
  for (const s of window.__men) { s.rank = 'regular'; s.arrivedAt = -60; s.flashes = s.grenades = 0; }
  return { uids: men.map(e => e.uid), at: c.toArray() };
}, { n, at });
const seenBy = (page, uids) => wait(page, uids => uids.every(u => window.__op2.ctx.enemies.alive.some(e => e.uid === u)), uids);
const posture = (page, uid) => page.evaluate(uid => window.__op2.ctx.enemies.alive.find(e => e.uid === uid)?.char.anim.posture?.name ?? null, uid);

export default async function (host, { outDir, sleep }) {
  const out = { checks: [], errors: [], screenshots: [] };
  const { check, progress, shot } = kit(outDir, 'soldier-ai', out, sleep);
  const party = await startParty(host, { mode: 'outpost', map: process.env.COOP_MAP ?? 'office', players: 2, progress, sleep, out });
  await live(party, { enemies: 2 });
  // Off in co-op until these pass (core/coop.ts `livelySquads`): on here.
  await Promise.all(party.pages.map(p => p.evaluate(async () => { (await import('/src/core/devflags.ts')).DevFlags.squadsInCoop = true; })));
  const { guest } = party;
  await calm(host);
  const heard = page => page.evaluate(() => { if (window.__heard) return; window.__heard = []; window.__op2.ctx.events.on('comms:line', l => window.__heard.push([l.kind, l.row, l.text])); });
  await heard(host);
  await heard(guest);

  // 1. A slap.
  let f = await field(host, 2, [3, 9]);
  await seenBy(guest, f.uids);
  await teleport(guest, [f.at[0] + 1, 0.1, f.at[2] + 9], 0);
  await sleep(500);
  await host.evaluate(() => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, [by, to] = window.__men;
    o.nerve.random = () => 0;
    to.morale = 40; to.steadyAt = 0;
    window.__keep = setInterval(() => { if (!o.nerve.active.length) { to.steadyAt = 0; o.nerve.start(by, to, 'curled'); } }, 200);
  });
  await wait(guest, uids => { const at = u => window.__op2.ctx.enemies.alive.find(e => e.uid === u)?.char.anim.posture?.name; return at(uids[0]) === 'slap' && at(uids[1]) === 'slapped'; }, f.uids, 20000)
    .then(() => check(true, 'the guest sees one man slap the other, both sides of it'), async () => check(false, 'the guest sees one man slap the other, both sides of it', { by: await posture(guest, f.uids[0]), to: await posture(guest, f.uids[1]) }));
  await shot?.(guest, 'slap');
  await host.evaluate(() => { clearInterval(window.__keep); window.__op2.ctx.enemies.outpost.nerve.reset(); });

  // 2. Over something waist-high.
  const over = await host.evaluate(() => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, s = window.__men[0], V = ctx.player.position.constructor, dir = new V();
    s.state = 'steady'; s.morale = 90; s.silent = false; s.weapon = 'primary';
    for (const spot of o.cover.spots) for (let k = 0; k < 12; k++) {
      dir.set(Math.sin(k * 0.5236), 0, Math.cos(k * 0.5236));
      const far = spot.position.clone().addScaledVector(dir, 6);
      if (!ctx.world.nav.nearest(far, 1, far) || Math.abs(far.y - spot.position.y) > 0.4) continue;
      const was = s.e.position.clone();
      s.e.position.copy(spot.position); s.dest.copy(far); s.route.clear();
      if (o.routeTo(s, far)) {
        s.task = 'move'; s.urgency = 2; s.vaultAt = 0; s.hasOrder = false; s.reloadUntil = 0;
        const n = o.vaults.stats.vaults;
        o.vaults.update(ctx.time.elapsed);
        if (o.vaults.stats.vaults > n) { o.vaults.step(s.e, s, 0); const m = s.vaulting; window.__landing = m.to.toArray(); o.vaults.reset(); s.e.position.copy(spot.position); s.task = 'hold'; window.__over = { from: spot.position.toArray(), far: far.toArray() }; return window.__over; }
      }
      s.e.position.copy(was); s.task = 'hold'; s.route.clear();
    }
    return null;
  });
  check(!!over, 'the map has something to go over');
  if (over) {
    await teleport(guest, [over.from[0] + 5, over.from[1] + 0.1, over.from[2] + 5], 0);
    await sleep(1500);
    await guest.evaluate(uid => { window.__v = []; const w = window.__op2.ctx.coop.world.elite.moves; const t = setInterval(() => { window.__v.push(w.current(uid)); if (window.__v.length > 400) clearInterval(t); }, 10); }, f.uids[0]);
    await host.evaluate(() => {
      const { ctx } = window.__op2, o = ctx.enemies.outpost, s = window.__men[0], V = ctx.player.position.constructor;
      s.e.position.set(...window.__over.from); o.routeTo(s, new V(...window.__over.far)); s.task = 'move'; s.urgency = 2; s.vaultAt = 0; s.hasOrder = false;
    });
    await sleep(1800);
    const seen = await guest.evaluate(() => window.__v.filter(k => k === 'vault').length);
    check(seen > 10, 'the guest sees him go over it', { frames: seen });
    const [a, b] = await Promise.all([host, guest].map(p => p.evaluate(uid => window.__op2.ctx.enemies.alive.find(e => e.uid === uid)?.position.toArray(), f.uids[0])));
    const off = a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) : 99;
    check(off < 1.2, 'and he comes down in the same place on both screens', { off: +off.toFixed(2) });
    check(await guest.evaluate(uid => window.__op2.ctx.coop.world.elite.moves.current(uid), f.uids[0]) === 'none', 'and it is over on both');
  }

  // 3. The guest's sights on him.
  f = await field(host, 2, [3, 9]);
  await seenBy(guest, f.uids);
  await teleport(guest, [f.at[0], 0.1, f.at[2] + 14], 0);
  await sleep(800);
  await host.evaluate(() => {
    const { ctx } = window.__op2, o = ctx.enemies.outpost, s = window.__men[0];
    window.__ducks = o.moments.stats.ducks;
    window.__keep = setInterval(() => { s.spot = { position: s.e.position.clone(), leanLeft: null, leanRight: null, claimedBy: s.e.uid, low: 0, tall: 0, thin: 0, thick: 0 }; s.task = 'hold'; s.stage = 'peek'; s.exposed = true; s.e.hasLos = true; s.duckReadyAt = Math.min(s.duckReadyAt, ctx.time.elapsed + 0.4); }, 16);
  });
  await guest.evaluate(uid => {
    const { ctx } = window.__op2, p = ctx.player;
    window.__aim = setInterval(() => { const e = ctx.enemies.alive.find(k => k.uid === uid); if (!e) return; const t = e.center; p.yaw = Math.atan2(p.position.x - t.x, p.position.z - t.z); p.pitch = Math.atan2(t.y - p.eye.y, Math.hypot(t.x - p.eye.x, t.z - p.eye.z)); }, 16);
  }, f.uids[0]);
  await wait(host, () => window.__op2.ctx.enemies.outpost.moments.stats.ducks > window.__ducks, null, 12000).then(() => check(true, 'a man ducks when the guest aims at him'), () => check(false, 'a man ducks when the guest aims at him'));
  await host.evaluate(() => clearInterval(window.__keep));
  await guest.evaluate(() => clearInterval(window.__aim));

  // 4. The last man's call.
  f = await field(host, 1, [3, 9]);
  await seenBy(guest, f.uids);
  await teleport(guest, [f.at[0], 0.1, f.at[2] + 11], 0);
  await sleep(500);
  await host.evaluate(() => { const o = window.__op2.ctx.enemies.outpost; o.lastMen.end('radio', window.__men[0]); });
  if (process.env.SAMPLE) {
    const log = [];
    for (let i = 0; i < 30; i++) { log.push(await Promise.all([host, guest].map(p => p.evaluate(uid => { const e = window.__op2.ctx.enemies.alive.find(e => e.uid === uid); return e ? `${e.char.anim.posture?.name}/${e.posture ?? ''}/${window.__op2.ctx.time.elapsed.toFixed(1)}` : 'gone'; }, f.uids[0])))); await sleep(250); }
    out.sample = log.map(l => l.join('  '));
    return out;
  }
  await wait(guest, uid => window.__op2.ctx.enemies.alive.find(e => e.uid === uid)?.char.anim.posture?.name === 'radio', f.uids[0], 8000).then(() => check(true, 'the guest sees him with the handset at his ear'), async () => check(false, 'the guest sees him with the handset at his ear', { host: await host.evaluate(() => { const s = window.__men[0]; return [s.posture, s.e.char.anim.posture?.name, s.fate, s.corner, s.selfStage, s.e.alive, s.e.behaviour?.name, s.lastWords, window.__op2.ctx.enemies.outpost.lastMen.stats]; }), guest: await posture(guest, f.uids[0]) }));
  await shot?.(guest, 'radio');
  await wait(guest, uid => !window.__op2.ctx.enemies.alive.some(e => e.uid === uid), f.uids[0], 25000).then(() => check(true, 'and sees him end it'), () => check(false, 'and sees him end it'));
  const [h, g] = await Promise.all([host, guest].map(p => p.evaluate(() => window.__heard.filter(l => l[0] === 'lastRadio'))));
  check(h.length === 1 && g.length === 1 && h[0][1] === g[0][1] && h[0][2] === g[0][2], 'his last words are the same on both screens', { h, g });
  // 5. A dead gunner's gun in another man's hands (variants/index.ts `issue`).
  f = await field(host, 2, [3, 9]);
  await seenBy(guest, f.uids);
  await teleport(guest, [f.at[0], 0.1, f.at[2] + 9], 0);
  await sleep(600);
  const armed = await host.evaluate(() => { const o = window.__op2.ctx.enemies.outpost, s = window.__men.find(m => !m.variant) ?? window.__men[0]; o.variants.issue(s); return s.role === 'machinegun' ? s.e.uid : null; });
  check(armed !== null, 'the host has a man who took up the gun');
  await wait(guest, uid => window.__op2.ctx.enemies.alive.find(e => e.uid === uid)?.char.props?.some(p => p.object.name === 'troopBelt' && p.object.visible), armed, 15000)
    .then(() => check(true, 'and the guest sees it in his hands'), () => check(false, 'and the guest sees it in his hands'));
  return out;
}
