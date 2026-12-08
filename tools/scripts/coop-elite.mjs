// Elite Troops on a co-op guest's screen (loopback): the host spawns all eleven and a team in Endless Humans, and the guest
// must build the same bodies (look, plates, shield), hear the minigun wind up, see their rounds, and log no errors.
//
//   node tools/shot.mjs --port <yours> --w 960 --h 600 --wait 500 --timeout 400 --script tools/scripts/coop-elite.mjs --out tools/out/<you>/coop.png
import { calm, inMatch, live, startParty } from './coop-kit.mjs';

export default async function (host, { sleep }) {
  const party = await startParty(host, { transport: 'loop', players: 2, mode: 'outpost', sleep, out: { errors: [], checks: [], screenshots: [] } });
  const guest = party.guest;
  const errors = [];
  for (const [name, page] of [['host', host], ['guest', guest]]) {
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
  }
  await inMatch(party.pages, party.mode.contract);
  await live(party, { enemies: 4 });
  await calm(host);
  for (const page of party.pages) await page.evaluate(() => window.__op2.ctx.enemies.preloadElite());
  await sleep(2000);
  await guest.evaluate(() => {
    window.__elite = { minigun: 0, spawned: {} };
    const { ctx } = window.__op2;
    ctx.events.on('elite:minigun', m => { if (m.phase === 'spinup') window.__elite.minigun++; });
  });
  const uids = await host.evaluate(() => {
    const { ctx } = window.__op2;
    ctx.waves.running = false;
    const o = ctx.enemies.outpost;
    const V = ctx.player.position.constructor;
    const p = ctx.player.position, f = ctx.player.forward;
    const ids = ['elite_trooper', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_brute', 'elite_rocketeer', 'elite_sniper', 'elite_riot', 'elite_warden', 'elite_flamer', 'elite_advisor'];
    const out = {};
    ids.forEach((id, i) => {
      const at = new V(p.x + f.x * 12 + (i % 6) * 1.6 - 4, p.y, p.z + f.z * 12 + Math.floor(i / 6) * 2);
      ctx.world.nav.nearest(at, 8, at);
      const e = ctx.enemies.spawn(id, at);
      if (e) out[id] = e.uid;
    });
    for (const player of [ctx.player]) player.modifiers.invulnerable = true;
    return out;
  });
  await guest.evaluate(() => { window.__op2.ctx.player.modifiers.invulnerable = true; });
  await sleep(14000);
  const read = page => page.evaluate(() => {
    const { ctx } = window.__op2;
    const out = {};
    for (const e of ctx.enemies.alive) {
      if (!e.id.startsWith('elite_')) continue;
      out[e.id] = { look: e.char.archetype, plates: e.plates.length, shield: e.shield, hp: Math.round(e.maxHealth), body: !!e.eliteBody };
    }
    return out;
  });
  const hostSees = await read(host);
  const guestSees = await read(guest);
  const extra = await guest.evaluate(() => ({ minigunSpinups: window.__elite.minigun, attacksPlayed: window.__op2.ctx.coop?.world?.attacks?.seen ?? null }));
  await guest.screenshot({ path: 'tools/out/elite-foundation/coop-guest.png' });
  return { spawned: Object.keys(uids).length, hostSees, guestSees, extra, errors };
}
